import { createNhostClient } from "@nhost/nhost-js";
import type { Session } from "@nhost/nhost-js/auth";
import { MemoryStorage } from "@nhost/nhost-js/session";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../../lib/auth";
import { AuthStore } from "../../lib/auth-store";
import { createQueryClient } from "../../lib/query-client";
import { createAppRouter } from "../../router";
import type { SharedAnswer } from "../answers/api";
import type { Question } from "./api";
import { retroName } from "./SetupParts";

const sessionId = "11111111-1111-4111-8111-111111111111";
const questionId = "22222222-2222-4222-8222-222222222222";
const reflectionQuestions: [Question, Question, Question] = [
  { id: questionId, sessionId, text: "What helped?", createdAt: "2026-10-01T00:00:00Z" },
  {
    id: "33333333-3333-4333-8333-333333333333",
    sessionId,
    text: "What got in the way?",
    createdAt: "2026-10-02T00:00:00Z",
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    sessionId,
    text: "What should we try next?",
    createdAt: "2026-10-03T00:00:00Z",
  },
];
function setup(
  facilitator: boolean,
  path: string,
  withCard = false,
  withEndedSession = false,
  initialQuestions = reflectionQuestions.slice(0, 1),
  withFollowUp = false,
  initiallyEnded = false,
  rememberedView?: "facilitator" | "participant",
) {
  // Each test starts with only the view it asks for remembered.
  localStorage.removeItem("retro:view");
  if (rememberedView) localStorage.setItem("retro:view", rememberedView);
  const client = createNhostClient({ storage: new MemoryStorage(), configure: [] });
  const session: Session = {
    accessToken: `e30.${btoa(JSON.stringify({ sub: "test", exp: Date.now() / 1000 + 900 }))}.test`,
    refreshToken: "unit-test-only",
    refreshTokenId: "unit-test-only",
    accessTokenExpiresIn: 900,
    user: {
      id: "test",
      email: "test@nhost.io",
      emailVerified: true,
      isAnonymous: false,
      defaultRole: "user",
      roles: facilitator ? ["user", "me", "facilitator"] : ["user", "me"],
      displayName: "Test",
      locale: "en",
      avatarUrl: "",
      createdAt: "",
      phoneNumberVerified: false,
      metadata: {},
    },
  };
  client.sessionStorage.set(session);
  vi.spyOn(client.auth, "refreshToken").mockResolvedValue({
    body: session,
    status: 200,
    headers: new Headers(),
  });
  const queries = createQueryClient();
  queries.setDefaultOptions({ queries: { retry: false } });
  const store = new AuthStore(client, queries);
  let ended = initiallyEnded;
  let affected = 1;
  let failedRead = false;
  let failedSessionRead = false;
  let name = "October retrospective";
  let questions = initialQuestions;
  let mutationGate: Promise<void> | undefined;
  const answers = new Map<string, SharedAnswer[]>();
  if (withCard)
    answers.set(questionId, [
      {
        id: "answer",
        questionId,
        text: "A saved card",
        createdAt: "2026-10-01",
        updatedAt: "2026-10-01",
        author: { id: "test", displayName: "Test", email: "test@example.com" },
      },
    ]);
  const roles: string[] = [];
  const requests: { query: string; variables: Record<string, string> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, options: RequestInit) => {
      roles.push((options.headers as Record<string, string>)["x-hasura-role"] ?? "");
      const body = JSON.parse(options.body as string);
      requests.push(body);
      const record = {
        id: sessionId,
        name,
        ended,
        createdAt: "2026-10-01T00:00:00Z",
        participants: [{ userId: "test" }],
        improvements: withFollowUp
          ? [
              {
                id: "improvement",
                text: "Publish release notes",
                done: false,
                movedToSessionId: null,
              },
              {
                id: "moved",
                text: "Fix flaky deploys",
                done: false,
                movedToSessionId: "44444444-4444-4444-8444-444444444444",
              },
            ]
          : [],
        questions: questions.map((question) => ({
          ...question,
          followUps:
            withFollowUp && question.id === questionId
              ? [
                  {
                    id: "follow-up",
                    action: "Publish release notes",
                    ownerId: "alice",
                    owner: { id: "alice", displayName: "Alice", email: "alice@example.com" },
                    ticketUrl: "https://linear.app/acme/issue/ACME-42",
                  },
                ]
              : [],
        })),
      };
      if (body.query.includes("mutation")) {
        await mutationGate;
        if (body.query.includes("RenameSession") && affected) name = body.variables.name;
        if (body.query.includes("AddAnswer") && affected) {
          const saved = answers.get(body.variables.questionId) ?? [];
          answers.set(body.variables.questionId, [
            ...saved,
            {
              id: `answer-${saved.length + 1}`,
              questionId: body.variables.questionId,
              text: body.variables.text,
              createdAt: "2026-10-01",
              updatedAt: "2026-10-01",
              author: { id: "test", displayName: "Test", email: "test@example.com" },
            },
          ]);
        }
        if (body.query.includes("EditAnswer") && affected)
          for (const [key, list] of answers)
            answers.set(
              key,
              list.map((a) =>
                a.id === body.variables.id ? { ...a, text: body.variables.text } : a,
              ),
            );
        const field = body.query.includes("AddAnswer")
          ? "insertRetroAnswers"
          : body.query.includes("EditAnswer")
            ? "updateRetroAnswers"
            : body.query.includes("CreateSession")
              ? "insertRetroSessions"
              : body.query.includes("RenameSession")
                ? "updateRetroSessions"
                : body.query.includes("EditQuestion")
                  ? "updateRetroQuestions"
                  : body.query.includes("DeleteSession")
                    ? "deleteRetroSessions"
                    : "insertRetroQuestions";
        return Response.json({
          data: { [field]: { affected_rows: affected, returning: [{ id: "new-session" }] } },
        });
      }
      return failedRead || (failedSessionRead && body.query.includes("query Session("))
        ? Response.json({ errors: [{ message: "private engine details" }] })
        : Response.json({
            data: body.query.includes("query ParticipantAccounts")
              ? {
                  retroParticipantAccounts: [
                    { id: "bob", displayName: "Bob", email: "bob@example.com" },
                  ],
                }
              : body.query.includes("QuestionAnswers")
                ? {
                    retroAnswers: answers.get(body.variables.questionId) ?? [],
                  }
                : body.query.includes("query QuestionBoard(")
                  ? {
                      retroQuestions: [
                        {
                          id: questionId,
                          topics: [{ id: "keep", name: "Keep" }],
                          answers: (answers.get(questionId) ?? []).map((answer) => ({
                            ...answer,
                            author: {
                              id: "alice",
                              displayName: "Alice",
                              email: "alice@example.com",
                            },
                            assignment: { topicId: "keep" },
                          })),
                        },
                      ],
                    }
                  : /query (QuestionFollowUps|ParticipantFollowUps)\(/.test(body.query)
                    ? {
                        retroQuestions: [
                          {
                            id: questionId,
                            followUps: record.questions[0]?.followUps ?? [],
                            session: { participants: [] },
                          },
                        ],
                      }
                    : {
                        retroSessions: [
                          record,
                          ...(withEndedSession && body.query.includes("query Sessions")
                            ? [
                                {
                                  id: "33333333-3333-4333-8333-333333333333",
                                  name: "September retrospective",
                                  ended: true,
                                  createdAt: "2026-09-01T00:00:00Z",
                                },
                              ]
                            : []),
                          ...(withFollowUp && body.query.includes("query Sessions")
                            ? [
                                {
                                  id: "44444444-4444-4444-8444-444444444444",
                                  name: "November retrospective",
                                  ended: false,
                                  createdAt: "2026-11-01T00:00:00Z",
                                },
                              ]
                            : []),
                        ],
                      },
          });
    }),
  );
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queries}>
      <AuthProvider store={store}>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return {
    queries,
    store,
    client,
    session,
    router,
    roles,
    requests,
    setEnded: () => {
      ended = true;
    },
    setQuestions: (value: Question[]) => {
      questions = value;
    },
    holdMutations: () => {
      let release = () => {};
      mutationGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
    zeroRows: () => {
      affected = 0;
    },
    failRead: () => {
      failedRead = true;
    },
    setSessionReadError: (failed: boolean) => {
      failedSessionRead = failed;
    },
  };
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("authorized retrospective workspace", () => {
  it("keeps account details in a dismissible menu and preserves sign-out", async () => {
    const app = setup(true, "/facilitate");
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "Retrospectives", level: 1 });
    expect(screen.queryByText("VERIFIED ACCOUNT")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "The approach" })).not.toBeInTheDocument();
    expect(screen.queryByRole("contentinfo")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Facilitator" })).toHaveAttribute("aria-current");
    const signOutButton = screen.getByRole("button", { name: "Sign out" });
    expect(signOutButton).not.toBeVisible();
    expect(signOutButton).toHaveClass("popup-item");
    expect(signOutButton).not.toHaveClass("secondary-button");
    expect(signOutButton.closest(".popup-panel")).toHaveClass("header-menu-panel");
    const account = screen.getByText("Account", { exact: true }).closest("summary");
    if (!account) throw new Error("Account disclosure missing");
    expect(account.querySelector(".disclosure-chevron, svg")).toBeNull();
    await user.click(account);
    expect(screen.getByText("test@nhost.io")).toBeVisible();
    await user.tab();
    expect(screen.getByRole("button", { name: "Sign out" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(account).toHaveFocus();
    expect(screen.getByRole("button", { name: "Sign out" })).not.toBeVisible();
    await user.click(account);
    await user.click(screen.getByRole("heading", { name: "Retrospectives", level: 1 }));
    expect(screen.getByRole("button", { name: "Sign out" })).not.toBeVisible();
    await user.click(account);
    const signOut = vi.spyOn(app.store, "signOut").mockResolvedValue();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalledOnce();
    app.queries.clear();
  });

  it.each([
    ["/workspace", false],
    ["/facilitate", true],
    [`/facilitate/${sessionId}`, true],
    [`/facilitate/${sessionId}/questions/${questionId}`, true],
  ] as const)(
    "shows the current view and switches with one click from %s",
    async (path, facilitating) => {
      const app = setup(true, path);
      const user = userEvent.setup();
      const current = facilitating ? "Facilitator" : "Participant";
      const other = facilitating ? "Participant" : "Facilitator";
      const view = await screen.findByRole("navigation", { name: "View" });
      expect(within(view).getByRole("link", { name: current })).toHaveAttribute("aria-current");
      const target = within(view).getByRole("link", { name: other });
      expect(target).toBeVisible();
      expect(target).not.toHaveAttribute("aria-current");
      expect(target).toHaveAttribute("href", facilitating ? "/workspace" : "/facilitate");
      await user.click(target);
      await screen.findByRole("heading", { name: "Retrospectives", level: 1 });
      await waitFor(() =>
        expect(
          within(screen.getByRole("navigation", { name: "View" })).getByRole("link", {
            name: other,
          }),
        ).toHaveAttribute("aria-current"),
      );
      expect(app.router.state.location.pathname).toBe(facilitating ? "/workspace" : "/facilitate");
      expect(
        app.queries
          .getQueryCache()
          .getAll()
          .every((query) => query.queryKey[2] === (facilitating ? "user" : "facilitator")),
      ).toBe(true);
      app.queries.clear();
    },
  );

  it("offers no view switch to participant-only accounts", async () => {
    const app = setup(false, "/workspace");
    await screen.findByRole("heading", { name: "Retrospectives", level: 1 });
    expect(screen.queryByRole("navigation", { name: "View" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Facilitator" })).not.toBeInTheDocument();
    app.queries.clear();
  });

  it("lists active retrospectives first, then past ones, as summary cards", async () => {
    const app = setup(false, "/workspace", false, true);
    const active = await screen.findByRole("list", { name: "Active retrospectives" });
    const link = within(active).getByRole("link", { name: /October retrospective/ });
    expect(link).toBeVisible();
    const card = link.closest("li") as HTMLElement;
    // Only facilitators get an Edit button on the card.
    expect(within(card).queryByRole("link", { name: /^Edit/ })).toBeNull();
    for (const stat of ["People", "Improvements"])
      expect(within(card).getByText(stat)).toBeInTheDocument();
    const past = screen.getByRole("list", { name: "Ended retrospectives" });
    expect(within(past).getByRole("link", { name: /September retrospective/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: "New retrospective" })).not.toBeInTheDocument();
    app.queries.clear();
  });

  it("gives facilitators an Edit button on each card, while the card opens the board", async () => {
    const app = setup(true, "/facilitate", false, true);
    const active = await screen.findByRole("list", { name: "Active retrospectives" });
    expect(within(active).getByRole("link", { name: "October retrospective" })).toHaveAttribute(
      "href",
      `/sessions/${sessionId}`,
    );
    expect(
      within(active).getByRole("link", { name: "Edit October retrospective" }),
    ).toHaveAttribute("href", `/facilitate/${sessionId}`);
    // A retro you aren't in has no board for you yet, so its card opens setup.
    const past = screen.getByRole("list", { name: "Ended retrospectives" });
    expect(within(past).getByRole("link", { name: "September retrospective" })).toHaveAttribute(
      "href",
      "/facilitate/33333333-3333-4333-8333-333333333333",
    );
    expect(within(past).getByText("You're not in this one")).toBeVisible();
    app.queries.clear();
  });

  it("keeps the facilitator view on the board and links the logo to that list", async () => {
    const app = setup(
      true,
      `/sessions/${sessionId}`,
      false,
      false,
      undefined,
      false,
      false,
      "facilitator",
    );
    const view = await screen.findByRole("navigation", { name: "View" });
    // On the board the switcher changes the view in place.
    await waitFor(() =>
      expect(within(view).getByRole("button", { name: "Facilitator" })).toHaveAttribute(
        "aria-current",
      ),
    );
    // The logo and the board's way back both lead to the facilitator list.
    for (const link of screen.getAllByRole("link", {
      name: /^(All retrospectives|Retrospectives)$/,
    }))
      expect(link).toHaveAttribute("href", "/facilitate");
    app.queries.clear();
  });

  it("lets facilitators delete a retrospective that has questions", async () => {
    const app = setup(true, `/facilitate/${sessionId}`);
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "Edit retrospective", level: 1 });
    await user.click(screen.getByRole("button", { name: "Delete retrospective" }));
    const dialog = screen.getByRole("dialog", { name: "Delete this retrospective?" });
    expect(dialog).toHaveTextContent("cannot be undone");
    await user.click(within(dialog).getByRole("button", { name: "Delete retrospective" }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe("/facilitate"));
    expect(app.requests.find((r) => r.query.includes("mutation DeleteSession"))?.variables).toEqual(
      { id: sessionId },
    );
    app.queries.clear();
  });

  it("opens New retrospective as an unsaved draft; leaving creates nothing", async () => {
    const app = setup(true, "/facilitate");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: "New retrospective" }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe("/facilitate/new"));
    expect(await screen.findByRole("textbox", { name: "Name" })).toHaveValue(
      retroName(["October retrospective"]),
    );
    // Everyone is selected by default.
    expect(await screen.findByRole("button", { name: /Bob/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Deselect all" })).toBeVisible();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    await user.click(within(crumbs).getByRole("link", { name: "Retrospectives" }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe("/facilitate"));
    expect(app.requests.some((r) => r.query.includes("mutation"))).toBe(false);
    app.queries.clear();
  });

  it("opens the board from the edit page, asking first about an unsaved question", async () => {
    const app = setup(true, `/facilitate/${sessionId}`);
    const user = userEvent.setup();
    const open = await screen.findByRole("link", { name: "Open board" });
    expect(open).toHaveAttribute("href", `/sessions/${sessionId}`);
    await user.type(screen.getByRole("textbox", { name: "Add a question" }), "Half typed");
    await user.click(open);
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(app.router.state.location.pathname).toBe(`/facilitate/${sessionId}`);
    expect(screen.getByRole("textbox", { name: "Add a question" })).toHaveValue("Half typed");
    await user.click(screen.getByRole("link", { name: "Open board" }));
    await user.click(
      within(await screen.findByRole("dialog", { name: "Leave without saving?" })).getByRole(
        "button",
        { name: "Leave" },
      ),
    );
    await waitFor(() => expect(app.router.state.location.pathname).toBe(`/sessions/${sessionId}`));
    expect(app.requests.some((r) => r.query.includes("mutation AddQuestion"))).toBe(false);
    app.queries.clear();
  });

  it("opens the board straight away when nothing is unsaved", async () => {
    const app = setup(true, `/facilitate/${sessionId}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: "Open board" }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe(`/sessions/${sessionId}`));
    expect(screen.queryByRole("dialog")).toBeNull();
    app.queries.clear();
  });

  it("asks before leaving a draft with changes, and stays when you cancel", async () => {
    const app = setup(true, "/facilitate/new");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Delete question 2" }));
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    await user.click(within(crumbs).getByRole("link", { name: "Retrospectives" }));
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(app.router.state.location.pathname).toBe("/facilitate/new");
    await user.click(within(crumbs).getByRole("link", { name: "Retrospectives" }));
    await user.click(
      within(await screen.findByRole("dialog", { name: "Leave without saving?" })).getByRole(
        "button",
        { name: "Leave" },
      ),
    );
    await waitFor(() => expect(app.router.state.location.pathname).toBe("/facilitate"));
    expect(app.requests.some((r) => r.query.includes("mutation"))).toBe(false);
    app.queries.clear();
  });

  it("saves the draft's name, questions and people in one go, then opens the board", async () => {
    const app = setup(true, "/facilitate/new");
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1 });
    await user.click(screen.getByRole("button", { name: "Edit question 1" }));
    const field = screen.getByLabelText("Edit question 1", { exact: true });
    await user.clear(field);
    await user.type(field, "What made us proud?{Enter}");
    await user.click(screen.getByRole("button", { name: "Delete question 2" }));
    await user.type(screen.getByLabelText("Add a question", { exact: true }), "What next?{Enter}");
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Team retro{Enter}");
    // Bob is in by default; deselecting and selecting again keeps him.
    await user.click(await screen.findByRole("button", { name: "Deselect all" }));
    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(app.requests.some((r) => r.query.includes("mutation"))).toBe(false);
    await user.click(screen.getByRole("button", { name: "Save and open board" }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe("/sessions/new-session"));
    const mutations = app.requests.filter((r) => r.query.includes("mutation"));
    expect(mutations.map((r) => r.variables)).toEqual([
      { name: "Team retro" },
      { sessionId: "new-session", text: "What made us proud?" },
      { sessionId: "new-session", text: "What next?" },
      // You're added to the retro you create, with the people you picked.
      {
        objects: [
          { sessionId: "new-session", userId: "test" },
          { sessionId: "new-session", userId: "bob" },
        ],
      },
    ]);
    app.queries.clear();
  });

  it("names new retros after the month with a running number", () => {
    const december = new Date(2026, 11, 9);
    expect(retroName([], december)).toBe("December retro 1");
    expect(retroName(["December retro 1", "Old team chat"], new Date(2027, 0, 5))).toBe(
      "January retro 2",
    );
    expect(retroName(["December retro 1", "January retro 2"], new Date(2027, 1, 2))).toBe(
      "February retro 3",
    );
  });

  it("warns that ending shares cards and outcomes with enrolled participants", async () => {
    const app = setup(true, `/facilitate/${sessionId}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "End session" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Participants will also see the themes. You can still tick improvements.",
    );
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(app.requests.some((request) => request.query.includes("mutation EndSession"))).toBe(
      false,
    );
    app.queries.clear();
  });
  it("links participants from an ended board to each question's themes and follow-ups", async () => {
    const app = setup(false, `/sessions/${sessionId}`, true, false, undefined, true, true);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: "Themes →" }));
    expect(await screen.findByRole("region", { name: "Reflection board" })).toBeVisible();
    expect(await screen.findByRole("article", { name: "Card 1 by Alice" })).toHaveTextContent(
      "A saved card",
    );
    expect(
      screen.queryByRole("button", {
        name: /Drag card|Rename theme|Delete theme|Edit follow-up|Delete follow-up/,
      }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(app.roles.every((role) => role === "user")).toBe(true);
    expect(app.requests.some((request) => /mutation|QuestionFollowUps\(/.test(request.query))).toBe(
      false,
    );
    expect(screen.getByRole("link", { name: "← Back to session" })).toHaveAttribute(
      "href",
      `/sessions/${sessionId}`,
    );
    app.queries.clear();
  });
  it("rejects participant board deep links while a session is active", async () => {
    const app = setup(false, `/sessions/${sessionId}/questions/${questionId}`);
    expect(await screen.findByRole("heading", { name: "Question unavailable" })).toBeVisible();
    expect(app.requests.some((request) => /QuestionBoard\(|FollowUps\(/.test(request.query))).toBe(
      false,
    );
    expect(app.roles.every((role) => role === "user")).toBe(true);
    app.queries.clear();
  });
  it("loads an ended-session participant board directly", async () => {
    const app = setup(
      false,
      `/sessions/${sessionId}/questions/${questionId}`,
      true,
      false,
      undefined,
      true,
      true,
    );
    expect(await screen.findByRole("article", { name: "Card 1 by Alice" })).toBeVisible();
    expect(app.roles.every((role) => role === "user")).toBe(true);
    expect(
      screen.queryByRole("button", {
        name: /Drag card|Rename theme|Delete theme|Edit follow-up|Delete follow-up/,
      }),
    ).not.toBeInTheDocument();
    app.queries.clear();
  });
  it("shows a moved improvement as inactive with the retro it went to", async () => {
    const app = setup(true, `/sessions/${sessionId}`, false, false, undefined, true);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Improvements" }));
    const improvements = await screen.findByRole("region", { name: "Facilitator’s improvements" });
    const moved = within(improvements).getByText("Fix flaky deploys").closest("article");
    if (!moved) throw new Error("Missing moved item");
    expect(within(moved).queryByRole("checkbox")).toBeNull();
    expect(within(moved).queryByText("Move to…")).toBeNull();
    expect(within(moved).queryByRole("button", { name: "Edit improvement" })).toBeNull();
    expect(
      await within(moved).findByRole("link", { name: "November retrospective" }),
    ).toHaveAttribute("href", "/sessions/44444444-4444-4444-8444-444444444444");
    app.queries.clear();
  });
  it("moves an unfinished improvement to another open retro", async () => {
    const app = setup(
      true,
      `/sessions/${sessionId}`,
      false,
      false,
      undefined,
      true,
      false,
      "facilitator",
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Improvements" }));
    const improvements = await screen.findByRole("region", { name: "Facilitator’s improvements" });
    await user.click(
      await within(improvements).findByLabelText("Move to another retro: Publish release notes"),
    );
    await user.click(await screen.findByRole("button", { name: "November retrospective" }));
    await waitFor(() =>
      expect(
        app.requests.find((r) => r.query.includes("mutation BringOverImprovement"))?.variables,
      ).toEqual({
        id: "improvement",
        sessionId: "44444444-4444-4444-8444-444444444444",
        text: "Publish release notes",
      }),
    );
    app.queries.clear();
  });
  it("lets facilitators add, tick and bring over improvements on the board", async () => {
    const app = setup(
      true,
      `/sessions/${sessionId}`,
      false,
      false,
      undefined,
      true,
      false,
      "facilitator",
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Improvements" }));
    const improvements = await screen.findByRole("region", { name: "Facilitator’s improvements" });
    const notes = within(improvements).getByText("Publish release notes").closest("article");
    if (!notes) throw new Error("Missing improvement");
    await user.click(within(notes).getByRole("checkbox", { name: "Done" }));
    await user.type(
      screen.getByRole("textbox", { name: "Add an improvement" }),
      "Ship smaller PRs{Enter}",
    );
    await user.click(
      (await screen.findAllByRole("button", { name: "Bring over" }))[0] as HTMLElement,
    );
    await waitFor(() =>
      expect(app.requests.some((r) => r.query.includes("mutation BringOverImprovement"))).toBe(
        true,
      ),
    );
    const mutations = app.requests.filter((r) => r.query.includes("mutation"));
    expect(mutations.map((r) => r.variables)).toEqual([
      { id: "improvement", done: true },
      { sessionId, text: "Ship smaller PRs" },
      { id: "improvement", sessionId, text: "Publish release notes" },
    ]);
    app.queries.clear();
  });
  it.each([
    [false, "/sessions/not-a-uuid", "Session unavailable"],
    [true, "/facilitate/not-a-uuid", "Session unavailable"],
    [true, `/facilitate/not-a-uuid/questions/${questionId}`, "Session unavailable"],
    [true, `/facilitate/${sessionId}/questions/not-a-uuid`, "Question unavailable"],
  ] as const)(
    "does not query or poll malformed route %s %s",
    async (facilitator, path, heading) => {
      vi.useFakeTimers();
      const app = setup(facilitator, path);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByRole("heading", { name: heading })).toBeVisible();
      expect(app.requests).toHaveLength(0);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      expect(app.requests).toHaveLength(0);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      app.queries.clear();
    },
  );
  it.each([true])(
    "retains only unsaved same-account text across JWT expiry/recovery (board=%s)",
    async (board) => {
      const app = setup(
        board,
        board ? `/facilitate/${sessionId}/questions/${questionId}` : `/sessions/${sessionId}`,
        !board,
      );
      const user = userEvent.setup();
      const label = board ? "Theme name" : "New card for question 1";
      if (board) await user.click(await screen.findByRole("button", { name: "New theme" }));
      await screen.findByLabelText(label, { exact: true });
      await waitFor(() => expect(screen.getByLabelText(label, { exact: true })).toBeEnabled());
      await user.type(screen.getByLabelText(label, { exact: true }), "Keep this unsaved thought");
      if (board) {
        await user.click(screen.getByRole("button", { name: "Rename theme Keep" }));
        await user.clear(screen.getByLabelText("Rename theme Keep", { exact: true }));
        await user.type(
          screen.getByLabelText("Rename theme Keep", { exact: true }),
          "Retain my rename",
        );
      } else {
        await user.click(screen.getByRole("button", { name: "Edit card 1 for question 1" }));
        await user.clear(screen.getByLabelText("Edit card 1 for question 1", { exact: true }));
        await user.type(
          screen.getByLabelText("Edit card 1 for question 1", { exact: true }),
          "Retain my edited answer",
        );
      }
      const refresh = vi
        .mocked(app.client.auth.refreshToken)
        .mockRejectedValue(new TypeError("Offline"));
      const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1_000_000);
      await act(async () => {
        await app.store.refresh();
      });
      expect(screen.getByText(/Workspace data is paused/)).toBeVisible();
      expect(screen.getByRole("status", { name: "Workspace connection" })).toHaveTextContent(
        "Live updates are paused",
      );
      expect(app.queries.getQueryCache().getAll()).toHaveLength(0);
      expect(screen.queryByLabelText(label, { exact: true })).not.toBeInTheDocument();
      now.mockRestore();
      refresh.mockResolvedValue({ body: app.session, status: 200, headers: new Headers() });
      await act(async () => {
        await app.store.refresh();
      });
      expect(await screen.findByLabelText(label, { exact: true })).toHaveValue(
        "Keep this unsaved thought",
      );
      // Back online, the quiet state shows no connection line at all.
      expect(screen.queryByRole("status", { name: "Workspace connection" })).toBeNull();
      if (board)
        expect(screen.getByLabelText("Rename theme Keep", { exact: true })).toHaveValue(
          "Retain my rename",
        );
      else
        expect(
          await screen.findByLabelText("Edit card 1 for question 1", { exact: true }),
        ).toHaveValue("Retain my edited answer");
      app.queries.clear();
    },
  );
  it("clears private role caches on route switches and discards drafts on account/role changes", async () => {
    const app = setup(true, `/facilitate/${sessionId}/questions/${questionId}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "New theme" }));
    await user.type(await screen.findByLabelText("Theme name"), "Private facilitator draft");
    await act(async () => {
      await app.router.navigate({ to: "/workspace" });
    });
    await screen.findByRole("heading", { name: "Retrospectives" });
    expect(
      app.queries
        .getQueryCache()
        .getAll()
        .every((q) => q.queryKey[2] === "user"),
    ).toBe(true);
    await act(async () => {
      await app.router.navigate({
        to: "/facilitate/$sessionId/questions/$questionId",
        params: { sessionId, questionId },
      });
    });
    await user.click(await screen.findByRole("button", { name: "New theme" }));
    expect(await screen.findByLabelText("Theme name")).toHaveValue("");
    await user.type(screen.getByLabelText("Theme name"), "Never for the next account");
    const other = structuredClone(app.session);
    if (other.user) {
      other.user.id = "second";
      other.user.email = "second@nhost.io";
    }
    await act(async () => {
      app.client.sessionStorage.set(other);
    });
    await user.click(await screen.findByRole("button", { name: "New theme" }));
    expect(await screen.findByLabelText("Theme name")).toHaveValue("");
    expect(
      app.queries
        .getQueryCache()
        .getAll()
        .every((q) => q.queryKey[1] === "second"),
    ).toBe(true);
    if (other.user) other.user.roles = ["user", "me"];
    await act(async () => {
      app.client.sessionStorage.set(other);
    });
    await screen.findByRole("heading", { name: "Retrospectives" });
    expect(screen.queryByLabelText("Theme name")).not.toBeInTheDocument();
    expect(
      app.queries
        .getQueryCache()
        .getAll()
        .every((q) => q.queryKey[2] === "user"),
    ).toBe(true);
    app.queries.clear();
  });
  it("shows private-card participation without management controls and redirects facilitator guesses", async () => {
    const app = setup(false, `/facilitate/${sessionId}`);
    expect(await screen.findByRole("heading", { name: "Retrospectives", level: 1 })).toBeVisible();
    await userEvent.click(await screen.findByRole("link", { name: /October retrospective/ }));
    expect(await screen.findByRole("heading", { name: "What helped?" })).toBeVisible();
    expect(
      screen.queryByRole("button", {
        name: /Create session|End session|Edit question|Move/,
      }),
    ).not.toBeInTheDocument();
    expect(app.roles.every((role) => role === "user")).toBe(true);
    app.queries.clear();
  });
  it("redirects participant board deep links before issuing any board request", async () => {
    const app = setup(false, `/facilitate/${sessionId}/questions/${questionId}`);
    await screen.findByRole("heading", { name: "Retrospectives", level: 1 });
    expect(app.requests.some((request) => request.query.includes("query QuestionBoard"))).toBe(
      false,
    );
    expect(app.roles.every((role) => role === "user")).toBe(true);
    app.queries.clear();
  });
  it("keeps the mounted board, focused control and topic drafts through session refetch failure and recovery", async () => {
    const app = setup(true, `/facilitate/${sessionId}/questions/${questionId}`);
    const user = userEvent.setup();
    const board = await screen.findByRole("region", { name: "Reflection board" });
    await user.click(screen.getByRole("button", { name: "New theme" }));
    await user.type(screen.getByLabelText("Theme name"), "My new theme draft");
    await user.click(screen.getByRole("button", { name: "Rename theme Keep" }));
    const rename = screen.getByLabelText("Rename theme Keep", { exact: true });
    await user.clear(rename);
    await user.type(rename, "My rename draft");
    expect(rename).toHaveFocus();

    app.setSessionReadError(true);
    await act(async () => {
      await app.queries.invalidateQueries();
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn’t load this workspace");
    expect(screen.getByRole("region", { name: "Reflection board" })).toBe(board);
    expect(screen.getByLabelText("Theme name")).toHaveValue("My new theme draft");
    expect(rename).toHaveValue("My rename draft");
    expect(rename).toHaveFocus();
    expect(screen.queryByText("private engine details")).not.toBeInTheDocument();

    app.setSessionReadError(false);
    await act(async () => {
      await app.queries.invalidateQueries();
    });
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByRole("region", { name: "Reflection board" })).toBe(board);
    expect(screen.getByLabelText("Theme name")).toHaveValue("My new theme draft");
    expect(rename).toHaveValue("My rename draft");
    expect(rename).toHaveFocus();
    expect(app.roles.every((role) => role === "facilitator")).toBe(true);
    app.queries.clear();
  });
  it("places named icon actions beside titles and keeps editing and confirmation focus predictable", async () => {
    const app = setup(true, `/facilitate/${sessionId}`),
      user = userEvent.setup();
    const heading = await screen.findByRole("heading", { name: "Edit retrospective", level: 1 });
    const sessionActions = screen.getByRole("group", { name: "Session actions" });
    expect(sessionActions.closest(".setup-header")).toContainElement(heading);
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("October retrospective");
    expect(
      within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByText(
        "October retrospective",
      ),
    ).toHaveAttribute("aria-current", "page");
    for (const name of ["End session", "Delete retrospective"]) {
      const button = within(sessionActions).getByRole("button", { name });
      expect(button).toHaveAttribute("title", name);
      expect(within(button).getByText(name)).toHaveClass("sr-only");
    }
    const questionHeading = screen.getByRole("heading", { name: "What helped?" });
    const questionActions = screen.getByRole("group", { name: "Actions for question 1" });
    expect(questionActions.parentElement).toContainElement(questionHeading);
    expect(within(questionActions).queryByRole("link")).toBeNull();
    // Escape in the name puts the saved name back without saving.
    await user.type(screen.getByRole("textbox", { name: "Name" }), " draft{Escape}");
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("October retrospective");
    // Questions edit in place; Escape backs out like Cancel.
    await user.click(within(questionActions).getByRole("button", { name: "Edit question 1" }));
    expect(screen.getByLabelText("Edit question 1", { exact: true })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("heading", { name: "What helped?" })).toHaveFocus();
    const end = within(sessionActions).getByRole("button", { name: "End session" });
    await user.click(end);
    const dialog = screen.getByRole("dialog", { name: "End this retrospective?" });
    expect(dialog).toHaveTextContent("Ending is permanent");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(end).toHaveFocus();
    expect(app.requests.some((request) => request.query.includes("mutation"))).toBe(false);
    app.queries.clear();
  });

  it("sends explicit facilitator operations, validates text, and preserves dirty drafts across refetch/closure", async () => {
    const user = userEvent.setup();
    const app = setup(true, `/facilitate/${sessionId}`);
    await screen.findByRole("heading", { name: "Edit retrospective", level: 1 });
    const nameField = screen.getByRole("textbox", { name: "Name" });
    await user.clear(nameField);
    await user.type(nameField, "  New conversation  {Enter}");
    expect(
      app.requests.find((request) => request.query.includes("mutation RenameSession"))?.variables,
    ).toEqual({ id: sessionId, name: "New conversation" });
    await user.click(screen.getByRole("button", { name: "Edit question 1" }));
    const editor = screen.getByLabelText("Edit question 1", { exact: true });
    await user.clear(editor);
    await user.type(editor, "My unsaved question");
    await user.type(
      screen.getByLabelText("Add a question", { exact: true }),
      "New unsaved question",
    );
    await act(async () => {
      await app.queries.invalidateQueries();
    });
    expect(editor).toHaveValue("My unsaved question");
    app.zeroRows();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This change wasn’t saved");
    expect(editor).toHaveValue("My unsaved question");
    app.failRead();
    await act(async () => {
      await app.queries.invalidateQueries();
    });
    expect(editor).toHaveValue("My unsaved question");
    expect(screen.queryByText("private engine details")).not.toBeInTheDocument();
    expect(app.roles.every((role) => role === "facilitator")).toBe(true);
    app.queries.clear();
  });
  it("keeps existing and new question drafts read-only when closure arrives", async () => {
    const user = userEvent.setup();
    const app = setup(true, `/facilitate/${sessionId}`);
    await screen.findByRole("heading", { name: "What helped?" });
    await user.click(screen.getByRole("button", { name: "Edit question 1" }));
    await user.type(screen.getByLabelText("Edit question 1", { exact: true }), " unsaved");
    await user.type(screen.getByLabelText("Add a question", { exact: true }), "New draft");
    app.setEnded();
    await act(async () => {
      await app.queries.invalidateQueries();
    });
    await waitFor(() =>
      expect(screen.getByLabelText("Edit question 1", { exact: true })).toBeDisabled(),
    );
    expect(screen.getByLabelText("Edit question 1", { exact: true })).toHaveValue(
      "What helped? unsaved",
    );
    expect(screen.getByLabelText("Add a question", { exact: true })).toHaveValue("New draft");
    expect(screen.getByLabelText("Add a question", { exact: true })).toBeDisabled();
    expect(screen.getByText(/permanently read-only/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "End session" })).not.toBeInTheDocument();
    app.queries.clear();
  });
});

describe("participant board", () => {
  const yourCard = async () => (await screen.findAllByRole("article", { name: "Your card" }))[0];
  it("locks your cards when the retrospective ends", async () => {
    const app = setup(false, `/sessions/${sessionId}`, true, false, reflectionQuestions);
    await yourCard();
    app.setEnded();
    await act(async () => {
      await app.queries.invalidateQueries();
    });
    await waitFor(() =>
      expect(screen.queryByRole("textbox", { name: "Your answer" })).not.toBeInTheDocument(),
    );
    expect(screen.getByText("A saved card")).toBeVisible();
    expect(screen.getByText("Ended", { exact: true })).toBeVisible();
    app.queries.clear();
  });

  it("shows an empty board when there are no questions", async () => {
    const app = setup(false, `/sessions/${sessionId}`, false, false, []);
    expect(await screen.findByRole("heading", { name: "No questions yet" })).toBeVisible();
    app.queries.clear();
  });

  it("keeps the facilitator setup to questions, with Save leading to the board", async () => {
    const app = setup(true, `/facilitate/${sessionId}`, false, false, reflectionQuestions);
    for (const question of reflectionQuestions)
      expect(await screen.findByRole("heading", { name: question.text })).toBeVisible();
    expect(screen.queryAllByRole("link", { name: /Open board for question/ })).toHaveLength(0);
    // A saved retro's board is one click away from its setup.
    expect(screen.getByRole("link", { name: "Open board" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Save and open board" })).toBeVisible();
    expect(
      screen.queryByRole("navigation", { name: "Question navigation" }),
    ).not.toBeInTheDocument();
    expect(app.requests.some((r) => r.query.includes("query QuestionAnswers"))).toBe(false);
    app.queries.clear();
  });
});

describe("wall board", () => {
  it("shows a tab per question, groups cards by person, and adds cards from the bottom input", async () => {
    const app = setup(false, `/sessions/${sessionId}`, true, false, reflectionQuestions);
    const user = userEvent.setup();
    const tabs = await screen.findByRole("tablist", { name: "Questions" });
    expect(within(tabs).getAllByRole("tab")).toHaveLength(reflectionQuestions.length + 1);
    expect(within(tabs).getByRole("tab", { name: "Improvements" })).toBeVisible();
    const mine = await screen.findByRole("region", { name: "Your cards" });
    expect(within(mine).getByText("A saved card")).toBeVisible();
    const input = screen.getByRole("textbox", { name: "Your answer" });
    await user.type(input, "Second thought{Enter}");
    await waitFor(() => expect(within(mine).getByText("Second thought")).toBeVisible());
    expect(within(mine).getAllByRole("article", { name: "Your card" })).toHaveLength(2);
    expect(input).toHaveValue("");
    // Shift+Enter is a new line, not a send.
    await user.type(input, "line one{Shift>}{Enter}{/Shift}line two");
    expect(input).toHaveValue("line one\nline two");
    expect(
      app.requests.filter((r) => r.query.includes("mutation AddAnswer")).map((r) => r.variables),
    ).toEqual([{ questionId: reflectionQuestions[0]?.id, text: "Second thought" }]);
    // Another tab shows that question's wall.
    await user.click(
      within(tabs).getByRole("tab", { name: new RegExp(reflectionQuestions[1]?.text ?? "") }),
    );
    expect(
      await screen.findByRole("heading", { name: reflectionQuestions[1]?.text, level: 2 }),
    ).toBeVisible();
    app.queries.clear();
  });

  it("shows short tabs and an empty screen before anyone answers", async () => {
    const app = setup(false, `/sessions/${sessionId}`, false, false, reflectionQuestions);
    const tabs = await screen.findByRole("tablist", { name: "Questions" });
    const first = within(tabs).getAllByRole("tab")[0] as HTMLElement;
    expect(first).toHaveTextContent(/^Question 1/);
    expect(first).toHaveAttribute("title", reflectionQuestions[0]?.text);
    expect(await screen.findByText("No answers yet")).toBeVisible();
    expect(screen.getByText(/write below and press Enter/)).toBeVisible();
    app.queries.clear();
  });

  it("edits and deletes your own cards in place", async () => {
    const app = setup(false, `/sessions/${sessionId}`, true);
    const user = userEvent.setup();
    const card = await screen.findByRole("article", { name: "Your card" });
    expect(within(card).queryByRole("button", { name: /Vote/ })).toBeNull();
    await user.click(within(card).getByRole("button", { name: "Edit card" }));
    const edit = within(card).getByRole("textbox", { name: "Edit your card" });
    expect(edit).toHaveFocus();
    await user.clear(edit);
    await user.type(edit, "Edited card{Enter}");
    await waitFor(() => expect(within(card).getByText("Edited card")).toBeVisible());
    await user.click(within(card).getByRole("button", { name: "Delete card" }));
    // Deleting asks first; Cancel keeps the card.
    const ask = await screen.findByRole("dialog", { name: "Delete this card?" });
    await user.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(app.requests.filter((r) => r.query.includes("mutation DeleteAnswer"))).toHaveLength(0);
    await user.click(within(card).getByRole("button", { name: "Delete card" }));
    await user.click(
      within(await screen.findByRole("dialog", { name: "Delete this card?" })).getByRole("button", {
        name: "Delete card",
      }),
    );
    await waitFor(() =>
      expect(app.requests.some((r) => r.query.includes("mutation DeleteAnswer"))).toBe(true),
    );
    const mutations = app.requests.filter((r) => r.query.includes("mutation"));
    expect(mutations.map((r) => r.variables)).toEqual([
      { id: "answer", text: "Edited card" },
      { id: "answer" },
    ]);
    app.queries.clear();
  });

  it("lets everyone add improvements, grouped by person; only facilitators tick them", async () => {
    const app = setup(false, `/sessions/${sessionId}`, false, false, undefined, true);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Improvements" }));
    const group = await screen.findByRole("region", { name: "Facilitator’s improvements" });
    expect(within(group).getByText("Publish release notes")).toBeVisible();
    expect(within(group).getByText(/Moved to/)).toBeVisible();
    expect(within(group).queryByRole("checkbox")).toBeNull();
    expect(within(group).queryByRole("button", { name: /Delete improvement/ })).toBeNull();
    await user.type(
      screen.getByRole("textbox", { name: "Add an improvement" }),
      "Pair on reviews{Enter}",
    );
    await waitFor(() =>
      expect(
        app.requests.find((r) => r.query.includes("mutation AddImprovement"))?.variables,
      ).toEqual({ sessionId, text: "Pair on reviews" }),
    );
    app.queries.clear();
  });

  it("switches view in place on the board, without leaving it", async () => {
    const app = setup(
      true,
      `/sessions/${sessionId}`,
      false,
      false,
      undefined,
      false,
      false,
      "facilitator",
    );
    const user = userEvent.setup();
    expect(await screen.findByRole("link", { name: /Edit retro/ })).toBeVisible();
    const view = screen.getByRole("navigation", { name: "View" });
    await user.click(within(view).getByRole("button", { name: "Participant" }));
    expect(app.router.state.location.pathname).toBe(`/sessions/${sessionId}`);
    expect(within(view).getByRole("button", { name: "Participant" })).toHaveAttribute(
      "aria-current",
    );
    expect(screen.queryByRole("link", { name: /Edit retro/ })).toBeNull();
    await user.click(within(view).getByRole("button", { name: "Facilitator" }));
    expect(await screen.findByRole("link", { name: /Edit retro/ })).toBeVisible();
    expect(localStorage.getItem("retro:view")).toBe("facilitator");
    app.queries.clear();
  });

  it("hides facilitator controls on the board in the Participant view", async () => {
    const app = setup(
      true,
      `/sessions/${sessionId}`,
      false,
      false,
      undefined,
      true,
      false,
      "participant",
    );
    const user = userEvent.setup();
    await screen.findByRole("tablist", { name: "Questions" });
    expect(screen.queryByRole("link", { name: /Edit retro/ })).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Improvements" }));
    const group = await screen.findByRole("region", { name: "Facilitator’s improvements" });
    expect(within(group).queryByRole("checkbox")).toBeNull();
    expect(within(group).queryByText("Move to…")).toBeNull();
    expect(within(group).queryByRole("button", { name: /Delete improvement/ })).toBeNull();
    app.queries.clear();
  });

  it("gives facilitators the done tick and Move to on the improvements wall", async () => {
    const app = setup(
      true,
      `/sessions/${sessionId}`,
      false,
      false,
      undefined,
      true,
      false,
      "facilitator",
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Improvements" }));
    const group = await screen.findByRole("region", { name: "Facilitator’s improvements" });
    const tick = within(group).getByRole("checkbox", { name: "Done" });
    expect(
      within(group).getByLabelText("Move to another retro: Publish release notes"),
    ).toBeVisible();
    await user.click(tick);
    await waitFor(() =>
      expect(
        app.requests.find((r) => r.query.includes("mutation SetImprovementDone"))?.variables,
      ).toEqual({ id: "improvement", done: true }),
    );
    app.queries.clear();
  });
});
