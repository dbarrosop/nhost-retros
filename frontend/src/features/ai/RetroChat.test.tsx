import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraftProvider } from "../../lib/drafts";
import { createQueryClient } from "../../lib/query-client";
import { WallInput } from "../wall/Wall";
import agents from "./agents.json";
import { minimalBoardContext } from "./api";
import { RetroChat } from "./RetroChat";
import { getAgentSessionQuery, insertAgentSessionMutation } from "./sdk-session-queries.fixture";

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
const readQuery = "query { retroQuestions { id } }";
const mutationText =
  "mutation AddTheme($name: String!) { insertRetroTopics(objects: [{name: $name}]) { affected_rows } }";
const readCall = {
  id: "read",
  name: "graphql_query",
  requires_approval: false,
  arguments: JSON.stringify({ query: readQuery }),
};
const nativeCalls = [
  readCall,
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
const jsonEvent = (type: string, value: unknown) =>
  `event: ${type}\ndata: ${JSON.stringify(value)}\n\n`;
const textEvent = (text: string) =>
  `event: content_delta\n${text
    .split("\n")
    .map((line) => `data: ${line}`)
    .join("\n")}\n\n`;
const schemaCall = {
  id: "schema",
  name: "graphql_get_schema",
  requires_approval: false,
  arguments: "{}",
};
const readResponse = '{"note":"<b>Pairing notes</b>"}';
function resultEvent(call: (typeof nativeCalls)[number], approved = true) {
  return jsonEvent(approved ? "tool_result" : "tool_denied", {
    tool_call_id: call.id,
    tool_name: call.name,
    content: !approved
      ? "Tool call denied by user"
      : call.id === readCall.id
        ? readResponse
        : call.id === schemaCall.id
          ? ""
          : JSON.stringify({ result: call.id }),
  });
}

function setup(
  role: "user" | "facilitator",
  settings: {
    complete?: boolean;
    board?: boolean;
    waitForReply?: Promise<void>;
    waitForTool?: Promise<void>;
    waitForReviewStreamEnd?: Promise<void>;
    markdown?: string;
    history?: object[];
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
          const calls = settings.calls ?? nativeCalls;
          const events =
            calls.map((call) => jsonEvent("tool_call", call)).join("") +
            jsonEvent("tool_approval_required", { tool_calls: calls });
          if (!settings.waitForReviewStreamEnd) return reply(events);
          return new Response(
            new ReadableStream({
              async start(controller) {
                controller.enqueue(new TextEncoder().encode(events));
                await settings.waitForReviewStreamEnd;
                controller.close();
              },
            }),
            { headers: { "content-type": "text/event-stream" } },
          );
        }
        const finish =
          (settings.markdown ? textEvent(settings.markdown) : sentReply) +
          (settings.complete === false ? "" : done);
        if (settings.native === "read") {
          const encoder = new TextEncoder();
          return new Response(
            new ReadableStream({
              async start(controller) {
                controller.enqueue(encoder.encode(jsonEvent("tool_call", readCall)));
                await settings.waitForTool;
                controller.enqueue(
                  encoder.encode(
                    resultEvent(readCall) +
                      jsonEvent("tool_call", schemaCall) +
                      resultEvent(schemaCall) +
                      finish,
                  ),
                );
                controller.close();
              },
            }),
            { headers: { "content-type": "text/event-stream" } },
          );
        }
        return reply(finish);
      }
      if (url === `http://localhost:8090/v1/agents/sessions/${chatId}/approve-tools`) {
        expect(options.redirect).toBe("error");
        expect(options.credentials).toBe("omit");
        const decisions = body.decisions as { tool_call_id: string; approved: boolean }[];
        const results = decisions
          .map(({ tool_call_id: id, approved }) => {
            const call = (settings.calls ?? nativeCalls).find((item) => item.id === id);
            return call ? resultEvent(call, approved) : "";
          })
          .join("");
        return reply(results + textEvent("Reviewed changes.") + done);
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
                ...(settings.history ?? []),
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
          <WallInput
            question={{ id: "question", sessionId: "retro", text: question }}
            locked={false}
            ended={false}
            facilitating={false}
            failed={false}
          />
        ) : (
          <RetroChat appRole="facilitator" sessionId="retro" questionId="question" />
        )}
      </DraftProvider>
    </QueryClientProvider>,
  );
  return requests;
}

function normalizedQuery(query: string | undefined) {
  return query?.replace(/\s+/g, " ").trim();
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
    const card = screen.getByLabelText("Your answer");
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
    const copiedAgain = screen.getByLabelText("Your answer");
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
    const insert = requests.find(({ query }) => query?.includes("mutation insertAgentSession"));
    expect(normalizedQuery(insert?.query)).toBe(normalizedQuery(insertAgentSessionMutation));
    expect(insert?.variables).toEqual({ object: { agentID: agents.facilitator } });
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
    const resume = requests.find(({ query }) => query?.includes("query getAgentSession"));
    expect(normalizedQuery(resume?.query)).toBe(normalizedQuery(getAgentSessionQuery));
    expect(resume?.variables).toEqual({ sessionID: chatId });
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

  it("renders Markdown without loading images, raw HTML, or non-web links", async () => {
    setup("facilitator", {
      markdown: [
        "## Suggested next steps",
        "",
        "- **Pair up**",
        "- Use `review`",
        "",
        "| Theme | Action |",
        "| --- | --- |",
        "| Feedback | Pair |",
        "",
        "```text",
        "Sample note",
        "```",
        "",
        "[Handbook](https://example.test/handbook)",
        "[Local file](file:///tmp/handbook.md)",
        "![External image](https://example.test/tracker.png)",
        '<img src="https://example.test/raw.png" alt="Raw image">',
      ].join("\n"),
    });
    await send();
    expect(await screen.findByRole("heading", { name: "Suggested next steps" })).toBeVisible();
    expect(screen.getByText("Pair up").tagName).toBe("STRONG");
    expect(screen.getByText("review").tagName).toBe("CODE");
    expect(screen.getByRole("table")).toBeVisible();
    expect(screen.getByText("Sample note").tagName).toBe("CODE");
    expect(screen.getByRole("link", { name: "Handbook" })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
    expect(screen.getByText("Local file")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Local file" })).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("shows running and finished read tools collapsed without an approval request", async () => {
    let releaseTool = () => {};
    const waitForTool = new Promise<void>((resolve) => {
      releaseTool = resolve;
    });
    const requests = setup("facilitator", { native: "read", waitForTool });
    const user = await send();
    const querySummary = await screen.findByText("GraphQL query");
    try {
      expect(within(querySummary).getByText("Running")).toBeVisible();
      expect(querySummary.closest("details")).not.toHaveAttribute("open");
      expect(screen.getByText(readQuery)).not.toBeVisible();
      await user.click(querySummary);
      expect(screen.getByText(readQuery)).toBeVisible();
      expect(screen.queryByRole("region", { name: "Tool response" })).not.toBeInTheDocument();
    } finally {
      releaseTool();
    }
    await screen.findByText("Pairing helped me unblock reviews.");
    expect(within(querySummary).getByText("Result received")).toBeVisible();
    const schemaSummary = screen.getByText("GraphQL schema");
    expect(schemaSummary.closest("details")).not.toHaveAttribute("open");
    const response = await screen.findByRole("region", { name: "Tool response" });
    expect(response).toHaveTextContent(readResponse);
    expect(response.querySelector("b")).not.toBeInTheDocument();
    await user.click(querySummary);
    await waitFor(() => expect(response).not.toBeInTheDocument());
    await user.click(schemaSummary);
    expect(await screen.findByRole("region", { name: "Tool response" })).toHaveTextContent(
      "Empty response",
    );
    expect(screen.queryByText("Review proposed GraphQL changes")).not.toBeInTheDocument();
    expect(requests.some(({ decisions }) => decisions)).toBe(false);
  });

  it("shows native mutation inputs and approves only checked mutations in a mixed batch", async () => {
    let finishReviewStream = () => {};
    const waitForReviewStreamEnd = new Promise<void>((resolve) => {
      finishReviewStream = resolve;
    });
    const requests = setup("facilitator", { native: "review", waitForReviewStreamEnd });
    const user = await send();
    try {
      await screen.findByText("GraphQL query");
      expect(screen.queryByText("Review proposed GraphQL changes")).not.toBeInTheDocument();
    } finally {
      finishReviewStream();
    }
    await screen.findByText("Review proposed GraphQL changes");
    expect(screen.getByText(mutationText)).toBeVisible();
    expect(screen.queryByText("GraphQL mutation")).not.toBeInTheDocument();
    expect(screen.getByText(/Pairing and reviews/)).toBeVisible();
    const submit = screen.getByRole("button", { name: "Run selected mutations" });
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "Approve mutation 1" }));
    expect(requests.some(({ decisions }) => decisions)).toBe(false);
    await user.click(submit);
    await screen.findByText("Reviewed changes.");
    expect(screen.queryByText("Review proposed GraphQL changes")).not.toBeInTheDocument();
    const mutations = screen.getAllByText("GraphQL mutation");
    expect(mutations).toHaveLength(2);
    for (const summary of mutations) expect(summary.closest("details")).not.toHaveAttribute("open");
    const approved = screen.getByText("Approved · result received").closest("summary");
    expect(approved).not.toBeNull();
    expect(screen.getByText("Denied").closest("summary")).toBe(mutations[1]);
    expect(screen.getByText(mutationText)).not.toBeVisible();
    if (!approved) throw new Error("Missing approved tool summary");
    expect(screen.queryByRole("region", { name: "Tool response" })).not.toBeInTheDocument();
    await user.click(approved);
    expect(screen.getByText(mutationText)).toBeVisible();
    expect(await screen.findByRole("region", { name: "Tool response" })).toHaveTextContent(
      '{"result":"create-theme"}',
    );
    const denied = screen.getByText("Denied").closest("summary");
    if (!denied) throw new Error("Missing denied tool summary");
    await user.click(approved);
    await user.click(denied);
    expect(await screen.findByRole("region", { name: "Tool response" })).toHaveTextContent(
      "Tool call denied by user",
    );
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

  it.each([
    ["review", JSON.stringify({ query: mutationText, unexpected: true })],
    ["restore", JSON.stringify({ query: mutationText, unexpected: true })],
    ["review", `{"query":${JSON.stringify(mutationText)},"variables":{"name":"one","name":"two"}}`],
    [
      "restore",
      `{"query":${JSON.stringify(mutationText)},"variables":{"name":"one","name":"two"}}`,
    ],
  ] as const)("denies unsupported or ambiguous mutation inputs in %s", async (native, args) => {
    const calls = [
      {
        ...nativeCalls[1],
        id: "invalid",
        name: "graphql_mutation",
        requires_approval: true,
        arguments: args,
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
  });

  it("restores an unanswered native approval and can deny the writes without sending a new message", async () => {
    sessionStorage.setItem("retro-ai:alice:facilitator:retro:question", chatId);
    const requests = setup("facilitator", { native: "restore" });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Open assistant chat" }));
    await user.click(await screen.findByRole("button", { name: "Deny mutations" }));
    await screen.findByText("Reviewed changes.");
    expect(screen.getAllByText("GraphQL mutation")).toHaveLength(2);
    for (const summary of screen.getAllByText("GraphQL mutation")) {
      expect(summary.closest("details")).not.toHaveAttribute("open");
      expect(within(summary).getByText("Denied")).toBeVisible();
    }
    expect(requests.some(({ message }) => message)).toBe(false);
    expect(requests.find(({ decisions }) => decisions)?.decisions).toEqual([
      { tool_call_id: "read", approved: true },
      { tool_call_id: "create-theme", approved: false },
      { tool_call_id: "another-write", approved: false },
    ]);
  });

  it("restores completed tool activity and Markdown without rereading or rerunning the tools", async () => {
    sessionStorage.setItem("retro-ai:alice:facilitator:retro:question", chatId);
    const requests = setup("facilitator", {
      history: [
        { id: "past-batch", role: "assistant", content: "", toolCalls: nativeCalls.slice(0, 2) },
        {
          id: "past-read",
          role: "tool",
          toolCallID: "read",
          toolName: "graphql_query",
          content: "private result",
        },
        {
          id: "past-denial",
          role: "tool",
          toolCallID: "create-theme",
          toolName: "graphql_mutation",
          content: "Tool call denied by user",
        },
        { id: "past-message", role: "assistant", content: "## Past suggestion" },
      ],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Open assistant chat" }));
    expect(await screen.findByRole("heading", { name: "Past suggestion" })).toBeVisible();
    const querySummary = screen.getByText("GraphQL query");
    expect(querySummary.closest("details")).not.toHaveAttribute("open");
    expect(within(querySummary).getByText("Result received")).toBeVisible();
    const mutationSummary = screen.getByText("GraphQL mutation");
    expect(mutationSummary.closest("details")).not.toHaveAttribute("open");
    expect(within(mutationSummary).getByText("Denied")).toBeVisible();
    await user.click(mutationSummary);
    expect(screen.getByText(mutationText)).toBeVisible();
    expect(await screen.findByRole("region", { name: "Tool response" })).toHaveTextContent(
      "Tool call denied by user",
    );
    expect(screen.queryByText("private result")).not.toBeInTheDocument();
    await user.click(mutationSummary);
    await user.click(querySummary);
    expect(await screen.findByRole("region", { name: "Tool response" })).toHaveTextContent(
      "private result",
    );
    expect(requests.some(({ message, decisions }) => message || decisions)).toBe(false);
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
