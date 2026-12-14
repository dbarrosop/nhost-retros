import type { AgentSession } from "@nhost/nhost-js/ai";
import { onlineManager } from "@tanstack/react-query";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ActionIcon, IconButton } from "../../components/IconButton";
import { useAuth } from "../../lib/auth";
import { isUuid } from "../../lib/ids";
import { type AppRole, useRetroApi } from "../../lib/retro-api";
import { plainText } from "../../lib/text";
import { ConfirmAction } from "../sessions/controls";
import agents from "./agents.json";
import {
  chatOptions,
  createRetroAi,
  type FacilitationBoard,
  facilitationContext,
  minimalBoardContext,
  questionContext,
} from "./api";
import { ChatMarkdown } from "./ChatMarkdown";
import { FollowUps } from "./FollowUps";
import { setGrouping } from "./grouping";
import {
  mutationPreviews,
  pendingToolCalls,
  ToolApproval,
  type ToolCall,
  toolDecisions,
} from "./ToolApproval";
import {
  historyToolKey,
  recordTool,
  restoreTranscript,
  settleTools,
  type TranscriptEntry,
  toolPreview,
} from "./transcript";

type Approval = {
  mutations: ReturnType<typeof mutationPreviews>;
  decide: (ids: string[]) => void;
};

type Props = {
  appRole: AppRole;
  sessionId: string;
  questionId: string;
  disabled?: boolean;
  onDraft?: (text: string) => void;
  draftBlocked?: boolean;
};

type Prompt = {
  label: string;
  /** Sent instead of the label. One-click jobs say exactly what to do and save. */
  message?: string;
  /** Shown while it runs. Its saves need no extra approval: the click is it. */
  working?: string;
  /** Replaces the AI's own (long) reply once something was saved. */
  done?: string;
  /** What the assistant is doing, shown one after another while it works. */
  steps?: string[];
  /** Shown once it starts saving. */
  saving?: string;
};
const thinking = ["Reading the board…", "Thinking…"];
// Follow-ups are only suggested; the facilitator picks which to add (Rui, 2026-12-14).
const followUpLabel = "Follow-up topics";
const followUpMessage =
  "Suggest 3 to 5 follow-up improvements for this question's main themes. Do not save anything and do not call any mutation. Skip any that are already in the retro's improvements. Reply with only a bulleted list, one improvement per line, each a short concrete action in plain words, under 12 words. No intro and no explanation.";
const stepEvery = 2500;
const prompts: Record<AppRole, Prompt[]> = {
  user: [{ label: "Help me get started" }, { label: "Help me turn my thoughts into a card" }],
  facilitator: [
    {
      label: "Group topics",
      working: "Grouping topics…",
      done: "Done. The topics are on the board.",
      steps: [
        "Reading the cards…",
        "Looking for common themes…",
        "Naming the topics…",
        "Putting each card in a topic…",
      ],
      saving: "Saving the topics…",
      message:
        "Group this question's cards into themes and save them now. Read the current cards and existing themes. Reuse a fitting existing theme; otherwise create a short theme name of 2 to 4 plain words. Put every card that has no theme yet into exactly one theme. Do not ask questions, explain, or wait for confirmation: I approve these saves. When everything is saved, reply with one short line listing the theme names, nothing else.",
    },
    {
      label: followUpLabel,
      working: "Thinking of follow-ups…",
      steps: ["Reading the topics…", "Thinking of follow-ups…", "Writing them down…"],
      message: followUpMessage,
    },
  ],
};

// One-click jobs only save new themes and card moves. Anything else
// (improvements, deletes, edits) still goes to the approval list.
const quickSaves = /^insertRetro(Topics?|AnswerTopics?)$/;
function quickSaveOnly(query: string) {
  if (/\b(delete|update)Retro/.test(query)) return false;
  const fields = query.match(/\binsert\w+/g) ?? [];
  return fields.length > 0 && fields.every((field) => quickSaves.test(field));
}
/** The items of a bulleted or numbered list, without Markdown marks. */
function bulletLines(text: string) {
  return text
    .split("\n")
    .map((line) => /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/.exec(line)?.[1] ?? "")
    .map((item) => item.replace(/[*_`]/g, "").trim())
    .filter(Boolean);
}
const maxMessage = 4000;
const replyTimeout = 300_000;

export function RetroChat({
  appRole: role,
  sessionId,
  questionId,
  disabled,
  onDraft,
  draftBlocked,
}: Props) {
  const client = useMemo(createRetroAi, []);
  const api = useRetroApi(role);
  const { store, generation, session } = useAuth();
  const userId = session?.user?.id;
  const storageKey = `retro-ai:${userId}:${role}:${sessionId}:${questionId}`;
  const mounted = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const handle = useRef<AgentSession | null>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const transcript = useRef<HTMLElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const nextFocus = useRef<"launcher" | "heading" | null>(null);
  const followLatest = useRef(true);
  const [lines, setLines] = useState<TranscriptEntry[]>([]);
  const [input, setInput] = useState("");
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  // The one-click job running now, if any.
  const quick = useRef<Prompt | null>(null);
  const saved = useRef(0);
  const [working, setWorking] = useState("");
  // The live "what it's doing" line: which job, which step, and whether saving.
  const [job, setJob] = useState<Prompt | null>(null);
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  // Whatever way a job ends (done, failed, closed), the board stops waiting.
  useEffect(() => {
    if (!busy) setGrouping(questionId, false);
    return () => setGrouping(questionId, false);
  }, [busy, questionId]);
  // Move through the job's steps while it works; stay on the last one.
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setStep((current) => current + 1), stepEvery);
    return () => clearInterval(timer);
  }, [busy]);
  const [approval, setApproval] = useState<Approval | null>(null);
  const [hasChat, setHasChat] = useState(() => isUuid(sessionStorage.getItem(storageKey) ?? ""));
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const id = useId();
  const title = role === "user" ? "Reflection assistant" : "Facilitation assistant";

  useLayoutEffect(() => {
    if (nextFocus.current === "heading" && open) heading.current?.focus({ preventScroll: true });
    if (nextFocus.current === "launcher" && !open) launcher.current?.focus({ preventScroll: true });
    nextFocus.current = null;
  }, [open]);

  // Keep the latest message in view without pulling someone away from older messages.
  useLayoutEffect(() => {
    const area = transcript.current;
    if (open && area && followLatest.current) {
      area.scrollTop = lines.length ? area.scrollHeight : 0;
    }
  });

  useEffect(() => {
    const viewport = window.visualViewport;
    const windowElement = panel.current;
    if (!open || !viewport || !windowElement) return;
    // Mobile keyboards often shrink only the visual viewport, not the fixed layout.
    const fitVisibleViewport = () => {
      if (viewport.scale !== 1) {
        windowElement.style.removeProperty("--chat-visible-height");
        windowElement.style.removeProperty("--chat-keyboard-offset");
        return;
      }
      const keyboardOffset = Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height);
      windowElement.style.setProperty("--chat-visible-height", `${viewport.height}px`);
      windowElement.style.setProperty("--chat-keyboard-offset", `${keyboardOffset}px`);
    };
    fitVisibleViewport();
    viewport.addEventListener("resize", fitVisibleViewport);
    viewport.addEventListener("scroll", fitVisibleViewport);
    return () => {
      viewport.removeEventListener("resize", fitVisibleViewport);
      viewport.removeEventListener("scroll", fitVisibleViewport);
    };
  }, [open]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current?.abort();
      pending.current = null;
    };
  }, []);

  function accessToken() {
    const snapshot = store.getSnapshot();
    if (
      disabled ||
      !userId ||
      !onlineManager.isOnline() ||
      !snapshot.canQuery ||
      snapshot.generation !== generation ||
      !snapshot.session ||
      snapshot.session.user?.id !== userId ||
      (role === "facilitator" && !snapshot.session.user?.roles.includes(role))
    )
      throw new Error("Chat unavailable");
    return snapshot.session.accessToken;
  }

  function options(operation: AbortController, timeout: number) {
    return chatOptions(
      accessToken(),
      role,
      AbortSignal.any([operation.signal, store.getDataSignal(), AbortSignal.timeout(timeout)]),
    );
  }

  function run(work: (operation: AbortController) => Promise<unknown>, failure: string) {
    if (pending.current) return;
    const operation = new AbortController();
    pending.current = operation;
    setBusy(true);
    setError("");
    setNotice("");
    void work(operation)
      .catch(() => {
        // Refresh persisted history on the next attempt; a tool batch may have
        // been stored by the service before the stream disconnected.
        handle.current = null;
        if (mounted.current && !operation.signal.aborted) {
          setLines(settleTools);
          setError(failure);
        }
      })
      .finally(() => {
        if (pending.current === operation && mounted.current) {
          pending.current = null;
          setBusy(false);
        }
      });
  }

  async function restore(operation: AbortController) {
    if (handle.current) return handle.current;
    const saved = sessionStorage.getItem(storageKey);
    if (!saved || !isUuid(saved)) return null;
    const existing = await client.resumeSession({ sessionID: saved }, options(operation, 12_000));
    if (existing.agentID !== agents[role] || existing.userID !== userId)
      throw new Error("Wrong conversation");
    operation.signal.throwIfAborted();
    handle.current = existing;
    setHasChat(true);
    setLines(restoreTranscript(existing.history));
    return existing;
  }

  async function reviewTools(calls: readonly ToolCall[], signal: AbortSignal) {
    if (
      !calls.length ||
      new Set(calls.map(({ id }) => id)).size !== calls.length ||
      calls.some(({ id }) => !id)
    ) {
      throw new Error("Invalid pending tool batch");
    }
    const mutations = mutationPreviews(calls);
    let selected: string[] = [];
    if (
      quick.current &&
      mutations.length &&
      mutations.every((mutation) => quickSaveOnly(mutation.query))
    ) {
      selected = mutations.map(({ id }) => id);
      setSaving(true);
    } else if (mutations.length) {
      selected = await new Promise<string[]>((resolve, reject) => {
        signal.throwIfAborted();
        const abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
        setApproval({
          mutations,
          decide: (ids) => {
            signal.removeEventListener("abort", abort);
            resolve(ids);
          },
        });
      }).finally(() => {
        if (mounted.current) setApproval(null);
      });
    }
    signal.throwIfAborted();
    return toolDecisions(calls, mutations, selected);
  }

  async function consumeReply(
    conversation: AgentSession,
    operation: AbortController,
    first: { message: string } | { calls: readonly ToolCall[]; historyId?: string },
  ) {
    const assistantId = crypto.randomUUID();
    const activityIds = new Map<string, string>();
    if ("calls" in first && first.historyId) {
      for (const { id } of first.calls) activityIds.set(id, historyToolKey(first.historyId, id));
    }
    function activityId(callId: string) {
      const existing = activityIds.get(callId);
      if (existing) return existing;
      const id = `tool:${crypto.randomUUID()}`;
      activityIds.set(callId, id);
      return id;
    }
    let answer = "";
    let stopped = false;
    let done = false;
    let reviewed = false;
    let next = first;
    while (!done) {
      const start = async () => {
        if ("message" in next) {
          const request = options(operation, replyTimeout);
          return {
            stream: conversation.sendMessage(next.message, request),
            signal: request.signal,
          };
        }
        reviewed = true;
        accessToken();
        const calls = next.calls.map((call) => ({
          call,
          id: activityId(call.id),
          preview: toolPreview(call),
        }));
        setLines((prior) =>
          calls.reduce(
            (entries, { call, id, preview }) =>
              recordTool(entries, {
                id,
                name: call.name,
                status: call.name === "graphql_mutation" ? "review" : "running",
                preview,
              }),
            prior,
          ),
        );
        const decisions = await reviewTools(
          next.calls,
          AbortSignal.any([operation.signal, store.getDataSignal()]),
        );
        // Recheck the account and role and give the continuation a new network
        // deadline. The time spent reviewing doesn't consume either request's budget.
        const request = options(operation, replyTimeout);
        setLines((prior) =>
          calls.reduce((entries, { call, id }) => {
            const approved = decisions.find(({ toolCallID }) => toolCallID === call.id)?.approved;
            return recordTool(entries, {
              id,
              name: call.name,
              status: !approved
                ? "denied"
                : call.name === "graphql_mutation"
                  ? "approved"
                  : "running",
            });
          }, prior),
        );
        return {
          stream: conversation.resumeToolDecisions(decisions, request),
          signal: request.signal,
        };
      };
      const { stream, signal } = await start();
      let pendingCalls: readonly ToolCall[] | undefined;
      for await (const event of stream) {
        signal.throwIfAborted();
        if (event.type === "error") throw new Error("Chat failed");
        if (event.type === "approval_required") {
          pendingCalls = event.toolCalls;
          // Let this response end so the service releases its session lock.
          // Start a separate request after review to use a fresh token and deadline.
          continue;
        }
        if (event.type === "tool_call") {
          const id = `tool:${crypto.randomUUID()}`;
          activityIds.set(event.toolCallID, id);
          const preview = toolPreview({ ...event, id });
          if (event.name === "graphql_mutation") setSaving(true);
          setLines((prior) =>
            recordTool(prior, {
              id,
              name: event.name,
              status: event.name === "graphql_mutation" ? "review" : "running",
              preview,
            }),
          );
        }
        if (event.type === "tool_result" || event.type === "tool_denied") {
          const id = activityId(event.toolCallID);
          setLines((prior) =>
            recordTool(prior, {
              id,
              name: event.toolName,
              status: event.type === "tool_denied" ? "denied" : "returned",
              response: event.content,
            }),
          );
          if (event.type === "tool_result" && event.toolName === "graphql_mutation") {
            saved.current += 1;
            void api.invalidate();
          }
        }
        if (event.type === "done") done = true;
        if (event.type === "stop_reason") {
          stopped = true;
          setNotice(
            event.reason === "max_tokens"
              ? "The reply was cut short."
              : "The assistant declined to answer.",
          );
        }
        if (event.type === "content_delta") {
          const firstDelta = !answer;
          answer += event.content;
          if (!answer) continue;
          const line: TranscriptEntry = { id: assistantId, role: "assistant", text: answer };
          setLines((prior) =>
            firstDelta
              ? [...prior, line]
              : prior.map((item) => (item.id === assistantId ? line : item)),
          );
        }
      }
      signal.throwIfAborted();
      if (pendingCalls) {
        done = false;
        next = { calls: pendingCalls };
      } else if (!done || (!answer && !stopped && !reviewed)) {
        throw new Error("Incomplete reply");
      }
    }
    setLines(settleTools);
    if (!stopped) {
      setNotice("The assistant replied.");
      if (answer.trim() && !reviewed) {
        setLines((prior) =>
          prior.map((line) =>
            line.role === "assistant" && line.id === assistantId
              ? { ...line, draftable: true }
              : line,
          ),
        );
      }
    }
  }

  async function resumePending(conversation: AgentSession, operation: AbortController) {
    const calls = pendingToolCalls(conversation.history);
    if (!calls.length) return false;
    await consumeReply(conversation, operation, {
      calls,
      historyId: conversation.history.at(-1)?.id,
    });
    return true;
  }

  function show() {
    nextFocus.current = "heading";
    setOpen(true);
    if (hasChat && !handle.current) {
      run(async (operation) => {
        const conversation = await restore(operation);
        if (conversation) await resumePending(conversation, operation);
      }, "We couldn’t restore this chat. Check your connection or delete the chat to start over.");
    }
  }

  function minimize() {
    nextFocus.current = "launcher";
    setOpen(false);
  }

  function send(action?: Prompt) {
    const prompt = action?.label ?? input;
    if (disabled || busy || !prompt.trim()) return;
    quick.current = action?.message ? action : null;
    const grouping = action?.label === "Group topics";
    if (grouping) setGrouping(questionId, true);
    setWorking(action?.working ?? "");
    setJob(action ?? null);
    setStep(0);
    setSaving(false);
    followLatest.current = true;
    composer.current?.focus({ preventScroll: true });
    run(async (operation) => {
      const message = plainText(prompt, maxMessage);
      const request = plainText(action?.message ?? prompt, maxMessage);
      const variables = { questionId, sessionId };
      let context: object;
      if (role === "facilitator") {
        const board = (
          await api.request<{ retroQuestions: FacilitationBoard[] }>(
            facilitationContext,
            variables,
            operation.signal,
          )
        ).retroQuestions[0];
        if (!board) throw new Error("Board unavailable");
        context = minimalBoardContext(board);
      } else {
        const question = (
          await api.request<{ retroQuestions: { text: string }[] }>(
            questionContext,
            variables,
            operation.signal,
          )
        ).retroQuestions[0];
        if (!question) throw new Error("Question unavailable");
        context = { question: question.text };
      }
      const wasLoaded = Boolean(handle.current);
      const existing = await restore(operation);
      if (!wasLoaded && existing && (await resumePending(existing, operation))) return;
      const conversation =
        existing ??
        (await client.newAgentSession({ agentID: agents[role] }, options(operation, 12_000)));
      operation.signal.throwIfAborted();
      handle.current = conversation;
      setHasChat(true);
      sessionStorage.setItem(storageKey, conversation.id);
      const askedId = crypto.randomUUID();
      setLines((prior) => [...prior, { id: askedId, role: "user", text: message }]);
      if (!action) setInput("");
      saved.current = 0;
      try {
        await consumeReply(conversation, operation, {
          message: JSON.stringify({
            retroChat: 1,
            message: request,
            sessionId,
            questionId,
            context,
          }),
        });
        // A one-click job answers in one short line, not the AI's long report.
        if (action?.done && saved.current > 0) {
          const done = action.done;
          setLines((prior) => {
            const asked = prior.findIndex((line) => line.id === askedId) + 1;
            return [
              ...prior.slice(0, asked),
              ...prior
                .slice(asked)
                .filter((line) => line.role !== "assistant")
                .concat({ id: crypto.randomUUID(), role: "assistant", text: done }),
            ];
          });
        }
      } finally {
        if (grouping) setGrouping(questionId, false);
        quick.current = null;
        setWorking("");
        setJob(null);
        setSaving(false);
      }
    }, "The assistant couldn’t finish. Check your connection and reopen the chat to review any pending changes.");
  }

  const empty = lines.length === 0 && !hasChat;
  // While a one-click job runs, everything the AI says after your click stays
  // hidden: the working line says what's happening (Rui, 2026-12-14).
  const lastAsked = lines.findLastIndex((line) => line.role === "user");
  return (
    <>
      <button
        ref={launcher}
        type="button"
        className="retro-chat-launcher"
        aria-label="Open assistant chat"
        title={title}
        aria-controls={`${id}-window`}
        aria-expanded={open}
        hidden={open}
        disabled={disabled}
        onClick={show}
      >
        <ActionIcon name="chat" />
      </button>
      <div
        ref={panel}
        id={`${id}-window`}
        className="retro-chat-window"
        role="dialog"
        aria-labelledby={`${id}-heading`}
        data-expanded={expanded}
        hidden={!open}
        onKeyDown={(event) => {
          if (
            event.key === "Escape" &&
            !event.defaultPrevented &&
            !event.nativeEvent.isComposing &&
            !(event.target instanceof Element && event.target.closest("dialog"))
          ) {
            event.stopPropagation();
            minimize();
          }
        }}
      >
        <header className="retro-chat-header">
          <span className="retro-chat-avatar">
            <ActionIcon name="chat" />
          </span>
          <h2 ref={heading} id={`${id}-heading`} tabIndex={-1}>
            {title}
          </h2>
          <div className="retro-chat-actions">
            {hasChat && (
              <ConfirmAction
                icon="delete"
                label="Delete chat"
                title="Delete this chat?"
                description="Its saved messages will be removed from this project."
                disabled={busy || disabled}
                onConfirm={async () => {
                  const saved = handle.current?.id ?? sessionStorage.getItem(storageKey);
                  if (saved && isUuid(saved))
                    await client.deleteSession(saved, options(new AbortController(), 12_000));
                  sessionStorage.removeItem(storageKey);
                  handle.current = null;
                  setLines([]);
                  setHasChat(false);
                  setError("");
                  setNotice("Chat deleted.");
                  followLatest.current = true;
                }}
                afterConfirm={() => heading.current?.focus({ preventScroll: true })}
              />
            )}
            <IconButton
              label={expanded ? "Restore chat size" : "Expand chat"}
              icon={expanded ? "restore" : "expand"}
              onClick={() => setExpanded(!expanded)}
            />
            <IconButton label="Minimize chat" icon="minimize" onClick={minimize} />
          </div>
        </header>
        <section
          ref={transcript}
          className="retro-chat-transcript"
          aria-label="Chat transcript"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the transcript independently.
          tabIndex={0}
          onScroll={(event) => {
            const area = event.currentTarget;
            followLatest.current = area.scrollHeight - area.scrollTop - area.clientHeight <= 48;
          }}
        >
          {empty && (
            <div className="retro-chat-empty">
              <h3>How can I help?</h3>
              <p>
                {role === "user"
                  ? "Explore an idea or draft a reflection card."
                  : "Find themes, group cards or draft follow-up actions."}
              </p>
              <fieldset className="retro-chat-prompts" aria-label="Suggested prompts">
                {prompts[role].map((prompt) => (
                  <button
                    key={prompt.label}
                    type="button"
                    className="secondary-button"
                    disabled={busy || disabled}
                    onClick={() => send(prompt)}
                  >
                    {prompt.label}
                  </button>
                ))}
              </fieldset>
            </div>
          )}
          {lines.length > 0 && (
            <ol className="retro-chat-messages" aria-label="Chat messages">
              {lines.map((line, index) =>
                // Data lookups and saves run quietly; only the conversation shows.
                // While a one-click job runs, its long reply stays hidden.
                line.role === "tool" ||
                (working && line.role === "assistant" && index > lastAsked) ? null : (
                  <li key={line.id} className={`retro-chat-line retro-chat-${line.role}`}>
                    <strong className="retro-chat-speaker">
                      {line.role === "user" ? "You" : "Assistant"}
                    </strong>
                    {line.role === "assistant" ? (
                      (() => {
                        // The click it answers, past the hidden data lookups.
                        const asked = lines
                          .slice(0, index)
                          .reverse()
                          .find((prior) => prior.role !== "tool");
                        const ideas =
                          role === "facilitator" &&
                          asked?.role === "user" &&
                          (asked.text === followUpLabel || asked.text === followUpMessage)
                            ? bulletLines(line.text)
                            : [];
                        return ideas.length > 0 ? (
                          <FollowUps sessionId={sessionId} ideas={ideas} />
                        ) : (
                          <ChatMarkdown>{line.text}</ChatMarkdown>
                        );
                      })()
                    ) : (
                      <p>{line.text}</p>
                    )}
                    {onDraft &&
                      line.draftable &&
                      Array.from(line.text.trim()).length <= maxMessage && (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={busy || disabled || draftBlocked}
                          onClick={() => {
                            onDraft(line.text.trim());
                            // The card editor takes focus; don't send it back to the launcher.
                            setOpen(false);
                          }}
                        >
                          Use as card draft
                        </button>
                      )}
                  </li>
                ),
              )}
            </ol>
          )}
          {busy &&
            !approval &&
            (job?.message || lines.at(-1)?.role !== "assistant") &&
            (() => {
              const steps = job?.steps ?? thinking;
              const text =
                saving && job?.saving
                  ? job.saving
                  : (steps[Math.min(step, steps.length - 1)] ?? "Thinking…");
              return (
                <p className="retro-chat-thinking" aria-hidden="true">
                  <span className="retro-chat-thinking-dots">
                    <span />
                    <span />
                    <span />
                  </span>
                  <span key={text} className="retro-chat-thinking-text">
                    {text}
                  </span>
                </p>
              );
            })()}
          {approval && (
            <ToolApproval
              mutations={approval.mutations}
              disabled={disabled}
              onDecide={approval.decide}
            />
          )}
        </section>
        <footer className="retro-chat-footer">
          {draftBlocked &&
            onDraft &&
            lines.some((line) => line.role === "assistant" && line.draftable) && (
              <p className="field-hint">
                Save or clear your current card draft before copying a suggestion.
              </p>
            )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          {/* While it works, the animated line says it; this stays for screen readers. */}
          <p role="status" className={busy && !approval ? "sr-only" : "retro-chat-status"}>
            {disabled
              ? "Chat is unavailable right now."
              : approval
                ? "Waiting for your approval…"
                : busy
                  ? working || "Working on your chat…"
                  : notice}
          </p>
          {!empty && role === "facilitator" && (
            <fieldset
              className="retro-chat-prompts retro-chat-actions-row"
              aria-label="Quick actions"
            >
              {prompts[role].map((prompt) => (
                <button
                  key={prompt.label}
                  type="button"
                  className="secondary-button"
                  disabled={busy || disabled}
                  onClick={() => send(prompt)}
                >
                  {prompt.label}
                </button>
              ))}
            </fieldset>
          )}
          <form
            className="retro-chat-composer"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <label htmlFor={`${id}-prompt`} className="sr-only">
              Message the assistant
            </label>
            <textarea
              ref={composer}
              id={`${id}-prompt`}
              rows={2}
              placeholder="Message the assistant…"
              value={input}
              maxLength={maxMessage}
              disabled={disabled}
              readOnly={busy}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  send();
                }
              }}
            />
            <button
              className="retro-chat-send"
              type="submit"
              aria-label="Send message"
              title="Send message"
              disabled={busy || disabled || !input.trim()}
            >
              <ActionIcon name="send" />
            </button>
          </form>
        </footer>
      </div>
    </>
  );
}
