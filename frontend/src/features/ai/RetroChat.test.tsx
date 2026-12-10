import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraftProvider } from "../../lib/drafts";
import { createQueryClient } from "../../lib/query-client";
import { Answers } from "../answers/Answers";
import agents from "./agents.json";
import { minimalBoardContext } from "./api";
import { RetroChat } from "./RetroChat";

const auth = vi.hoisted(() => {
  vi.stubEnv("VITE_NHOST_SUBDOMAIN", "local");
  vi.stubEnv("VITE_NHOST_REGION", "local");
  vi.stubEnv("VITE_NHOST_GRAPHQL_URL", "");
  vi.stubEnv("VITE_RETRO_AI_URL", "");
  return { token: "unit-token" };
});
vi.mock("../../lib/auth", () => {
  const data = new AbortController();
  const snapshot = {
    generation: 1,
    canQuery: true,
    session: {
      get accessToken() {
        return auth.token;
      },
      user: { id: "alice", roles: ["user", "facilitator"] },
    },
  };
  const store = { getSnapshot: () => snapshot, getDataSignal: () => data.signal };
  return { useAuth: () => ({ ...snapshot, store }) };
});

const graphqlUrl = "https://local.graphql.local.nhost.run/v1";
const chatId = "aafe0010-b5ab-4bfc-a24c-45bc4a7fe955";
const question = "What helped the team?";
const mutationText =
  "mutation AddTheme($name: String!) { insertRetroTopics(objects: [{name: $name}]) { affected_rows } }";
const nativeCalls = [
  {
    id: "read",
    name: "graphql_query",
    requires_approval: false,
    arguments: JSON.stringify({ query: "query { retroQuestions { id } }" }),
  },
  {
    id: "create-theme",
    name: "graphql_mutation",
    requires_approval: true,
    arguments: JSON.stringify({ query: mutationText, variables: { name: "Pairing and reviews" } }),
  },
  {
    id: "another-write",
    name: "graphql_mutation",
    requires_approval: true,
    arguments: JSON.stringify({
      query: 'mutation { updateRetroTopics(where: {}, _set: {name: "Other"}) { affected_rows } }',
    }),
  },
];
const reply = (events: string) =>
  new Response(events, { headers: { "content-type": "text/event-stream" } });
const sentReply =
  "event: content_delta\ndata: Pairing helped \n\nevent: content_delta\ndata: me unblock reviews.\n\n";
const done = "event: done\ndata:\n\n";

function setup(
  role: "user" | "facilitator",
  settings: {
    complete?: boolean;
    board?: boolean;
    waitForReply?: Promise<void>;
    native?: "read" | "review" | "restore";
    calls?: typeof nativeCalls;
  } = {},
) {
  const requests: {
    url: string;
    query?: string;
    variables?: object;
    message?: string;
    decisions?: { tool_call_id: string; approved: boolean }[];
    role: string | null;
    authorization: string | null;
  }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options: RequestInit) => {
      const body = JSON.parse(String(options.body));
      const headers = new Headers(options.headers);
      requests.push({
        ...body,
        url,
        role: headers.get("x-hasura-role"),
        authorization: headers.get("authorization"),
      });
      if (url === `http://localhost:8090/v1/agents/sessions/${chatId}/messages`) {
        expect(options.redirect).toBe("error");
        expect(options.credentials).toBe("omit");
        await settings.waitForReply;
        if (settings.native === "review") {
          return reply(
            `event: tool_approval_required\ndata: ${JSON.stringify({ tool_calls: settings.calls ?? nativeCalls })}\n\n`,
          );
        }
        const read =
          settings.native === "read"
            ? 'event: tool_result\ndata: {"tool_call_id":"read","tool_name":"graphql_query","content":"private native result"}\n\n'
            : "";
        return reply(read + sentReply + (settings.complete === false ? "" : done));
      }
      if (url === `http://localhost:8090/v1/agents/sessions/${chatId}/approve-tools`) {
        expect(options.redirect).toBe("error");
        expect(options.credentials).toBe("omit");
        return reply(`event: content_delta\ndata: Reviewed changes.\n\n${done}`);
      }
      expect(url).toBe(graphqlUrl);
      if (body.query.includes("query MyAnswers"))
        return Response.json({ data: { retroAnswers: [] } });
      if (body.query.includes("RetroCoachQuestion"))
        return Response.json({ data: { retroQuestions: [{ text: question }] } });
      if (body.query.includes("RetroFacilitationContext"))
        return Response.json({
          data: {
            retroQuestions:
              settings.board === false
                ? []
                : [
                    {
                      text: question,
                      topics: [{ id: "internal-id", name: "Pairing" }],
                      answers: [
                        {
                          text: "Pair more often",
                          assignment: { topicId: "internal-id" },
                          author: { email: "hidden@example.test" },
                        },
                      ],
                      followUps: [
                        { action: "Try a weekly pairing hour", ticketUrl: "https://private.test" },
                      ],
                    },
                  ],
          },
        });
      if (body.query.includes("mutation insertAgentSession"))
        return Response.json({ data: { insertAiAgentSession: { id: chatId } } });
      if (body.query.includes("query getAgentSession")) {
        return Response.json({
          data: {
            aiAgentSession: {
              id: chatId,
              agentID: agents[role],
              userID: "alice",
              agentMessages: [
                {
                  id: "old-turn",
                  role: "user",
                  content: JSON.stringify({
                    retroChat: 1,
                    message: "Earlier reflection",
                    context: "Do not render this snapshot",
                  }),
                },
                ...(settings.native === "restore"
                  ? [
                      {
                        id: "pending-batch",
                        role: "assistant",
                        content: "",
                        toolCalls: settings.calls ?? nativeCalls,
                      },
                    ]
                  : []),
              ],
            },
          },
        });
      }
      if (body.query.includes("mutation DeleteRetroChat"))
        return Response.json({ data: { deleteAiAgentSession: { id: chatId } } });
      return Response.json({ errors: [{ message: "private upstream details" }] });
    }),
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <DraftProvider>
        {role === "user" ? (
          <Answers
            sessionId="retro"
            questionId="question"
            number={1}
            ended={false}
            readOnly={false}
          />
        ) : (
          <RetroChat appRole="facilitator" sessionId="retro" questionId="question" />
        )}
      </DraftProvider>
    </QueryClientProvider>,
  );
  return requests;
}

async function send() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Open assistant chat" }));
  await user.type(screen.getByLabelText("Message the assistant"), "Help me reflect");
  await user.click(screen.getByRole("button", { name: "Send message" }));
  return user;
}

beforeEach(() => {
  sessionStorage.clear();
  auth.token = "unit-token";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("retro AI chat", () => {
  it("opens from the bubble, resizes, and keeps unsent text when minimized", async () => {
    const requests = setup("user");
    const user = userEvent.setup();
    const launcher = await screen.findByRole("button", { name: "Open assistant chat" });
    const chat = () => screen.getByRole("dialog", { name: "Reflection assistant" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(launcher);
    expect(within(chat()).getByRole("heading", { name: "Reflection assistant" })).toHaveFocus();
    expect(chat()).toHaveAttribute("data-expanded", "false");
    await user.click(within(chat()).getByRole("button", { name: "Expand chat" }));
    expect(chat()).toHaveAttribute("data-expanded", "true");
    const composer = within(chat()).getByRole("textbox", { name: "Message the assistant" });
    await user.type(composer, "Unsaved{Shift>}{Enter}{/Shift}thought");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(launcher).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(within(chat()).getByRole("textbox", { name: "Message the assistant" })).toHaveValue(
      "Unsaved\nthought",
    );
    await user.click(within(chat()).getByRole("button", { name: "Restore chat size" }));
    expect(chat()).toHaveAttribute("data-expanded", "false");
    await user.click(within(chat()).getByRole("button", { name: "Minimize chat" }));
    expect(launcher).toHaveFocus();
    expect(requests.some(({ message }) => message)).toBe(false);
  });

  it("keeps a pending reply when minimized and shows it on reopening", async () => {
    let finishReply = () => {};
    const waitForReply = new Promise<void>((resolve) => {
      finishReply = resolve;
    });
    const requests = setup("facilitator", { waitForReply });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Open assistant chat" }));
    await user.type(screen.getByRole("textbox", { name: "Message the assistant" }), "Help{Enter}");
    await waitFor(() => expect(requests.filter(({ message }) => message)).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: "Minimize chat" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    finishReply();
    await user.click(screen.getByRole("button", { name: "Open assistant chat" }));
    expect(await screen.findByText("Pairing helped me unblock reviews.")).toBeVisible();
    expect(requests.filter(({ message }) => message)).toHaveLength(1);
    expect(requests.some(({ query }) => query?.includes("query getAgentSession"))).toBe(false);
  });

  it("streams participant guidance and copies it into an unsaved card", async () => {
    const requests = setup("user");
    const user = await send();
    const draft = await screen.findByRole("button", { name: "Use as card draft" });
    await user.click(draft);
    const card = screen.getByLabelText("New card for question 1");
    expect(card).toHaveValue("Pairing helped me unblock reviews.");
    expect(card).toHaveFocus();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const call = requests.find(({ message }) => message);
    expect(call?.url).toBe(`http://localhost:8090/v1/agents/sessions/${chatId}/messages`);
    expect(call?.role).toBe("user");
    expect(JSON.parse(call?.message ?? "")).toEqual({
      retroChat: 1,
      message: "Help me reflect",
      sessionId: "retro",
      questionId: "question",
      context: { question },
    });
    expect(
      requests.find(({ query }) => query?.includes("mutation insertAgentSession")),
    ).toMatchObject({
      url: graphqlUrl,
      variables: { object: { agentID: agents.user } },
    });
    await user.clear(card);
    await user.click(screen.getByRole("button", { name: "Open assistant chat" }));
    await user.click(screen.getByRole("button", { name: "Use as card draft" }));
    const copiedAgain = screen.getByLabelText("New card for question 1");
    expect(copiedAgain).toHaveValue("Pairing helped me unblock reviews.");
    expect(copiedAgain).toHaveFocus();
    expect(requests.some(({ query }) => query?.includes("mutation AddAnswer"))).toBe(false);
  });

  it("shares only the displayed question’s bounded text snapshot in facilitator mode", async () => {
    const requests = setup("facilitator");
    await send();
    await screen.findByText("Pairing helped me unblock reviews.");
    const call = requests.find(({ message }) => message);
    expect(call?.role).toBe("facilitator");
    expect(JSON.parse(call?.message ?? "")).toMatchObject({
      context: {
        question,
        cards: [{ ref: "Card 1", text: "Pair more often", theme: "Pairing" }],
        themes: ["Pairing"],
        followUps: ["Try a weekly pairing hour"],
      },
    });
    expect(call?.message).not.toMatch(/hidden@example|internal-id|private\.test/);
    expect(
      requests.find(({ query }) => query?.includes("mutation insertAgentSession"))?.variables,
    ).toEqual({ object: { agentID: agents.facilitator } });
    expect(screen.queryByRole("button", { name: "Use as card draft" })).not.toBeInTheDocument();
  });

  it("does not contact the agent after losing access to the board", async () => {
    const requests = setup("facilitator", { board: false });
    await send();
    await screen.findByRole("alert");
    expect(requests.some(({ message }) => message)).toBe(false);
    expect(screen.getByLabelText("Message the assistant")).toHaveValue("Help me reflect");
  });

  it("resumes the saved conversation without rendering its context, and can delete it", async () => {
    const key = "retro-ai:alice:user:retro:question";
    sessionStorage.setItem(key, chatId);
    const requests = setup("user");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Open assistant chat" }));
    await screen.findByText("Earlier reflection");
    expect(screen.queryByText(/Do not render this snapshot/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete chat" }));
    await user.click(
      within(screen.getByRole("dialog", { name: "Delete this chat?" })).getByRole("button", {
        name: "Delete chat",
      }),
    );
    await waitFor(() => expect(sessionStorage.getItem(key)).toBeNull());
    expect(screen.queryByText("Earlier reflection")).not.toBeInTheDocument();
    expect(
      requests.find(({ query }) => query?.includes("mutation DeleteRetroChat"))?.variables,
    ).toEqual({ id: chatId });
  });

  it("continues after native read tools without an approval request", async () => {
    const requests = setup("facilitator", { native: "read" });
    await send();
    await screen.findByText("Pairing helped me unblock reviews.");
    expect(screen.queryByText("private native result")).not.toBeInTheDocument();
    expect(screen.queryByText("Review proposed GraphQL changes")).not.toBeInTheDocument();
    expect(requests.some(({ decisions }) => decisions)).toBe(false);
  });

  it("shows native mutation inputs and approves only checked mutations in a mixed batch", async () => {
    const requests = setup("facilitator", { native: "review" });
    const user = await send();
    await screen.findByText("Review proposed GraphQL changes");
    expect(screen.getByText(mutationText)).toBeVisible();
    expect(screen.getByText(/Pairing and reviews/)).toBeVisible();
    const submit = screen.getByRole("button", { name: "Run selected mutations" });
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "Approve mutation 1" }));
    expect(requests.some(({ decisions }) => decisions)).toBe(false);
    await user.click(submit);
    await screen.findByText("Reviewed changes.");
    expect(requests.find(({ decisions }) => decisions)).toMatchObject({
      role: "facilitator",
      url: `http://localhost:8090/v1/agents/sessions/${chatId}/approve-tools`,
      decisions: [
        { tool_call_id: "read", approved: true },
        { tool_call_id: "create-theme", approved: true },
        { tool_call_id: "another-write", approved: false },
      ],
    });
  });

  it("uses fresh credentials and a separate deadline after a live review", async () => {
    const deadlines: AbortController[] = [];
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      if (ms !== 300_000) return timeout(ms);
      const deadline = new AbortController();
      deadlines.push(deadline);
      return deadline.signal;
    });
    const requests = setup("facilitator", { native: "review" });
    const user = await send();
    const approval = await screen.findByRole("checkbox", { name: "Approve mutation 1" });
    expect(deadlines).toHaveLength(1);
    deadlines[0]?.abort();
    auth.token = "refreshed-token";
    await user.click(approval);
    await user.click(screen.getByRole("button", { name: "Run selected mutations" }));
    await screen.findByText("Reviewed changes.");
    expect(deadlines).toHaveLength(2);
    expect(requests.find(({ message }) => message)?.authorization).toBe("Bearer unit-token");
    expect(requests.find(({ decisions }) => decisions)?.authorization).toBe(
      "Bearer refreshed-token",
    );
  });

  it.each(["review", "restore"] as const)(
    "denies unsupported mutation inputs in %s",
    async (native) => {
      const calls = [
        {
          ...nativeCalls[1],
          id: "invalid",
          name: "graphql_mutation",
          requires_approval: true,
          arguments: JSON.stringify({ query: mutationText, unexpected: true }),
        },
      ];
      if (native === "restore")
        sessionStorage.setItem("retro-ai:alice:facilitator:retro:question", chatId);
      const requests = setup("facilitator", { native, calls });
      if (native === "review") await send();
      else
        await userEvent
          .setup()
          .click(await screen.findByRole("button", { name: "Open assistant chat" }));
      await screen.findByText("Reviewed changes.");
      expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
      expect(requests.find(({ decisions }) => decisions)?.decisions).toEqual([
        { tool_call_id: "invalid", approved: false },
      ]);
    },
  );

  it("restores an unanswered native approval and can deny the writes without sending a new message", async () => {
    sessionStorage.setItem("retro-ai:alice:facilitator:retro:question", chatId);
    const requests = setup("facilitator", { native: "restore" });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Open assistant chat" }));
    await user.click(await screen.findByRole("button", { name: "Deny mutations" }));
    await screen.findByText("Reviewed changes.");
    expect(requests.some(({ message }) => message)).toBe(false);
    expect(requests.find(({ decisions }) => decisions)?.decisions).toEqual([
      { tool_call_id: "read", approved: true },
      { tool_call_id: "create-theme", approved: false },
      { tool_call_id: "another-write", approved: false },
    ]);
  });

  it("enforces the actual byte budget for large facilitator snapshots", () => {
    const name = "😊".repeat(125);
    const snapshot = minimalBoardContext({
      text: question,
      topics: Array.from({ length: 60 }, (_, index) => ({ id: String(index), name })),
      answers: Array.from({ length: 60 }, () => ({
        text: name.repeat(3),
        assignment: { topicId: "0" },
      })),
      followUps: Array.from({ length: 60 }, () => ({ action: name.repeat(3) })),
    });
    expect(snapshot.partial).toBe(true);
    expect(snapshot.cards.length).toBeGreaterThan(0);
    expect(new TextEncoder().encode(JSON.stringify(snapshot)).length).toBeLessThanOrEqual(24_000);
  });

  it("never offers an interrupted reply as a card draft", async () => {
    setup("user", { complete: false });
    await send();
    await screen.findByRole("alert");
    await waitFor(() => expect(screen.getByRole("button", { name: "Delete chat" })).toBeEnabled());
    expect(screen.queryByRole("button", { name: "Use as card draft" })).not.toBeInTheDocument();
  });
});
