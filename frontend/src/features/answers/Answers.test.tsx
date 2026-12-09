import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../lib/query-client";
import { Answers } from "./Answers";
import type { SharedAnswer } from "./api";

vi.mock("../../lib/auth", () => ({
  useAuth: () => ({
    generation: 1,
    session: { user: { id: "alice", displayName: "Alice Doe", email: "alice@acme.local" } },
    canQuery: true,
    store: {
      getSnapshot: () => ({
        generation: 1,
        canQuery: true,
        session: { accessToken: "unit-only", user: { id: "alice", roles: ["user"] } },
      }),
    },
  }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const card = (id: string, text: string, author = "alice", name = "Alice Doe"): SharedAnswer => ({
  id,
  text,
  questionId: "question",
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  author: { id: author, displayName: name, email: `${author}@acme.local` },
});
function setup(initial: SharedAnswer[]) {
  let cards = initial;
  const requests: { query: string; variables: Record<string, string>; role: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, options: RequestInit) => {
      const body = JSON.parse(options.body as string);
      requests.push({
        ...body,
        role: (options.headers as Record<string, string>)["x-hasura-role"],
      });
      if (!body.query.includes("mutation")) return Response.json({ data: { retroAnswers: cards } });
      if (body.query.includes("AddVote") || body.query.includes("RemoveVote")) {
        const add = body.query.includes("AddVote");
        cards = cards.map((c) =>
          c.id === body.variables.answerId
            ? {
                ...c,
                votes: add
                  ? [
                      ...(c.votes ?? []),
                      {
                        userId: "alice",
                        voter: c.author && {
                          id: "alice",
                          displayName: "Alice Doe",
                          email: "alice@acme.local",
                        },
                      },
                    ]
                  : (c.votes ?? []).filter((v) => v.userId !== "alice"),
              }
            : c,
        );
        const field = add ? "insertRetroAnswerVotes" : "deleteRetroAnswerVotes";
        return Response.json({ data: { [field]: { affected_rows: 1 } } });
      }
      const field = body.query.includes("AddAnswer")
        ? "insertRetroAnswers"
        : body.query.includes("EditAnswer")
          ? "updateRetroAnswers"
          : "deleteRetroAnswers";
      if (field === "insertRetroAnswers")
        cards = [...cards, card(`a${cards.length + 1}`, body.variables.text)];
      if (field === "updateRetroAnswers")
        cards = cards.map((c) =>
          c.id === body.variables.id ? { ...c, text: body.variables.text } : c,
        );
      if (field === "deleteRetroAnswers") cards = cards.filter((c) => c.id !== body.variables.id);
      return Response.json({ data: { [field]: { affected_rows: 1 } } });
    }),
  );
  const queries = createQueryClient();
  queries.setDefaultOptions({ queries: { retry: false } });
  const view = (ended: boolean) => (
    <QueryClientProvider client={queries}>
      <Answers questionId="question" number={1} ended={ended} readOnly={false} />
    </QueryClientProvider>
  );
  const rendered = render(view(false));
  const mutations = () => requests.filter((r) => r.query.includes("mutation"));
  return { requests, queries, mutations, close: () => rendered.rerender(view(true)) };
}

describe("shared answer board", () => {
  it("shows a card per person, with yours first and everyone else read-only", async () => {
    const app = setup([
      card("b1", "Faster builds", "bob", "Bob Ray"),
      card("b2", "Better docs", "bob", "Bob Ray"),
      card("c1", "Pairing helped", "cy", "Cy Lin"),
    ]);
    const bob = await screen.findByRole("article", { name: "Bob Ray’s card" });
    expect(within(bob).getByText("Faster builds")).toBeVisible();
    expect(within(bob).getByText("Better docs")).toBeVisible();
    expect(within(bob).queryByRole("textbox")).not.toBeInTheDocument();
    const articles = screen.getAllByRole("article");
    expect(articles[0]).toHaveAccessibleName("Your card");
    expect(articles).toHaveLength(3);
    expect(app.requests[0]?.variables).toEqual({ questionId: "question" });
    expect(app.requests.every((r) => r.role === "user")).toBe(true);
    app.queries.clear();
  });

  it("creates your answer once while you type, then edits it, and empty removes it", async () => {
    const app = setup([]),
      user = userEvent.setup();
    const input = await screen.findByRole("textbox", { name: "Your answer" });
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "  First");
    await waitFor(() => expect(app.mutations()).toHaveLength(1), { timeout: 2000 });
    expect(app.mutations()[0]?.variables).toEqual({ questionId: "question", text: "First" });
    await user.type(input, " thought");
    await waitFor(() => expect(app.mutations()).toHaveLength(2), { timeout: 3000 });
    expect(app.mutations()[1]?.query).toContain("EditAnswer");
    expect(app.mutations()[1]?.variables).toEqual({ id: "a1", text: "First thought" });
    expect(screen.getByRole("textbox", { name: "Your answer" })).toHaveFocus();
    await user.clear(screen.getByRole("textbox", { name: "Your answer" }));
    await user.tab();
    await waitFor(() => expect(app.mutations()).toHaveLength(3));
    expect(app.mutations()[2]?.query).toContain("DeleteAnswer");
    expect(app.mutations().filter((m) => m.query.includes("AddAnswer"))).toHaveLength(1);
    app.queries.clear();
  });

  it("saves nothing for whitespace and locks every card once the session ends", async () => {
    const app = setup([card("b1", "Faster builds", "bob", "Bob Ray")]),
      user = userEvent.setup();
    const input = await screen.findByRole("textbox", { name: "Your answer" });
    await user.type(input, "   ");
    await user.tab();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 1000)));
    expect(app.mutations()).toHaveLength(0);
    app.close();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("article", { name: "Your card" })).getByText("No answer."),
    ).toBeVisible();
    app.queries.clear();
  });

  it("votes on other people's cards, shows who voted, and never on your own", async () => {
    const bobCard = {
      ...card("b1", "Faster builds", "bob", "Bob Ray"),
      votes: [{ userId: "cy", voter: { id: "cy", displayName: "Cy Lin", email: "cy@acme.local" } }],
    };
    const app = setup([card("a1", "Mine"), bobCard]),
      user = userEvent.setup();
    const bob = await screen.findByRole("article", { name: "Bob Ray’s card" });
    const vote = within(bob).getByRole("button", { name: "Vote. Voted by Cy Lin" });
    expect(vote).toHaveAttribute("aria-pressed", "false");
    expect(vote).toHaveTextContent("1");
    await user.click(vote);
    const voted = await within(bob).findByRole("button", {
      name: "Remove your vote. Voted by Cy Lin, Alice Doe",
    });
    expect(voted).toHaveAttribute("aria-pressed", "true");
    expect(app.mutations().map((m) => m.variables)).toEqual([{ answerId: "b1" }]);
    await user.click(voted);
    await within(bob).findByRole("button", { name: "Vote. Voted by Cy Lin" });
    expect(app.mutations()[1]?.variables).toEqual({ answerId: "b1", userId: "alice" });
    const mine = screen.getByRole("article", { name: "Your card" });
    expect(within(mine).queryByRole("button", { name: /Vote/ })).toBeNull();
    app.queries.clear();
  });
});
