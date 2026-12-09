import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../lib/query-client";
import { changeFailed } from "../../lib/retro-api";
import { Participants } from "./Participants";

vi.mock("../../lib/auth", () => ({
  useAuth: () => ({
    generation: 1,
    session: { user: { id: "manager" } },
    canQuery: true,
    store: {
      getSnapshot: () => ({
        generation: 1,
        canQuery: true,
        session: {
          accessToken: "unit-only",
          user: { id: "manager", roles: ["user", "facilitator"] },
        },
      }),
    },
  }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function setup(ended = false) {
  const accounts = [
    { id: "alice", displayName: "Alice Morgan", email: "alice@example.com" },
    { id: "bob", displayName: "Bob Lee", email: "bob@example.com" },
  ];
  const enrolled = new Set<string>();
  let fail = false,
    revoked = false;
  let gate: Promise<void> | undefined;
  const requests: { query: string; variables: Record<string, unknown>; role: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, options: RequestInit) => {
      const body = JSON.parse(options.body as string);
      // Avatar colors read the team once; not part of what these tests count.
      if (body.query.includes("query Team"))
        return Response.json({ data: { retroTeam: [{ id: "test" }, { id: "bob" }] } });
      requests.push({
        ...body,
        role: (options.headers as Record<string, string>)["x-hasura-role"],
      });
      if (body.query.includes("mutation")) {
        await gate;
        if (fail) return Response.json({ errors: [{ message: "private database detail" }] });
        const adding = body.query.includes("mutation AddParticipant");
        const objects: { userId: string }[] = body.variables.objects ?? [body.variables];
        for (const { userId } of objects) {
          if (adding) enrolled.add(userId);
          else enrolled.delete(userId);
        }
        return Response.json({
          data: {
            [adding ? "insertRetroSessionParticipants" : "deleteRetroSessionParticipants"]: {
              affected_rows: 1,
            },
          },
        });
      }
      return Response.json({
        data: {
          retroSessions: revoked
            ? []
            : [
                {
                  id: "session",
                  participants: accounts
                    .filter((a) => enrolled.has(a.id))
                    .map((account) => ({ userId: account.id, account })),
                },
              ],
          retroParticipantAccounts: revoked ? [] : accounts,
        },
      });
    }),
  );
  const queries = createQueryClient();
  queries.setDefaultOptions({ queries: { retry: false } });
  render(
    <QueryClientProvider client={queries}>
      <Participants sessionId="session" ended={ended} />
    </QueryClientProvider>,
  );
  return {
    queries,
    requests,
    fail: () => {
      fail = true;
    },
    revoke: () => {
      revoked = true;
    },
    hold: () => {
      let release = () => {};
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
}

describe("facilitator participant controls", () => {
  it("shows everyone as tiles and selects all with one click", async () => {
    const app = setup(),
      user = userEvent.setup();
    const people = await screen.findByRole("list", { name: "People" });
    const heading = screen.getByRole("heading", { name: /^Participants/ });
    expect(heading).toHaveTextContent("0");
    expect(within(people).getByRole("button", { name: /Alice Morgan/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await user.click(screen.getByRole("button", { name: "Select all" }));
    await waitFor(() => expect(heading).toHaveTextContent("2"));
    for (const name of [/Alice Morgan/, /Bob Lee/])
      expect(within(people).getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Select all" })).not.toBeInTheDocument();
    const mutations = app.requests.filter((r) => r.query.includes("mutation"));
    expect(mutations.map((r) => r.variables)).toEqual([
      {
        objects: [
          { sessionId: "session", userId: "alice" },
          { sessionId: "session", userId: "bob" },
        ],
      },
    ]);
    app.queries.clear();
  });

  it.each([false, true])("adds with a click and removes after asking (ended=%s)", async (ended) => {
    const app = setup(ended),
      user = userEvent.setup();
    const alice = await screen.findByRole("button", { name: /Alice Morgan/ });
    expect(within(alice).getByText("AM")).toHaveAttribute("aria-hidden", "true");
    await user.click(alice);
    await waitFor(() => expect(alice).toHaveAttribute("aria-pressed", "true"));
    await user.click(alice);
    expect(screen.getByRole("dialog")).toHaveTextContent(
      ended
        ? "They will lose access to this session and their cards. Their saved responses will remain visible to facilitators and enrolled participants."
        : "They will lose access to this session and their cards. Their saved responses will remain visible to facilitators.",
    );
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(alice).toHaveAttribute("aria-pressed", "true");
    expect(alice).toHaveFocus();
    await user.click(alice);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(alice).toHaveAttribute("aria-pressed", "false"));
    expect(app.requests.every((r) => r.role === "facilitator")).toBe(true);
    const mutations = app.requests.filter((r) => r.query.includes("mutation"));
    expect(mutations.map((r) => r.variables)).toEqual([
      { sessionId: "session", userId: "alice" },
      { sessionId: "session", userId: "alice" },
    ]);
    expect(mutations.some((r) => /RetroAnswers/.test(r.query))).toBe(false);
    app.queries.clear();
  });

  it("sanitizes a failed removal and clears a revoked roster", async () => {
    const app = setup(),
      user = userEvent.setup();
    const alice = await screen.findByRole("button", { name: /Alice Morgan/ });
    await user.click(alice);
    await waitFor(() => expect(alice).toHaveAttribute("aria-pressed", "true"));
    app.fail();
    await user.click(alice);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent(
      changeFailed,
    );
    expect(screen.queryByText("private database detail")).not.toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    app.revoke();
    await act(async () => {
      await app.queries.invalidateQueries();
    });
    expect(await screen.findByText("Session unavailable.")).toBeVisible();
    expect(screen.queryByRole("list", { name: "People" })).not.toBeInTheDocument();
    app.queries.clear();
  });
});
