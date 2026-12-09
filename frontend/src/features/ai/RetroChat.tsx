import { onlineManager } from "@tanstack/react-query";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ActionIcon, IconButton } from "../../components/IconButton";
import { useAuth } from "../../lib/auth";
import { isUuid } from "../../lib/ids";
import { type AppRole, useRetroApi } from "../../lib/retro-api";
import { plainText } from "../../lib/text";
import type { AgentSession } from "../../vendor/nhost-ai/ai/session";
import { ConfirmAction } from "../sessions/controls";
import agents from "./agents.json";
import {
  chatOptions,
  createRetroAi,
  type FacilitationBoard,
  facilitationContext,
  minimalBoardContext,
  questionContext,
  shownMessage,
} from "./api";

type Line = { id: string; role: "user" | "assistant"; text: string; draftable?: boolean };
type Props = {
  appRole: AppRole;
  sessionId: string;
  questionId: string;
  disabled?: boolean;
  onDraft?: (text: string) => void;
  draftBlocked?: boolean;
};

const prompts = {
  user: ["Help me get started", "Help me turn my thoughts into a card"],
  facilitator: ["Suggest themes and groups", "Draft follow-up actions"],
};
const maxMessage = 4000;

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
  const [lines, setLines] = useState<Line[]>([]);
  const [input, setInput] = useState("");
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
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

  function options(operation: AbortController, timeout: number) {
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
    return chatOptions(
      snapshot.session.accessToken,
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
        if (mounted.current && !operation.signal.aborted) setError(failure);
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
    setLines(
      existing.history.flatMap((item) =>
        item.type === "user" || item.type === "assistant"
          ? [
              {
                id: item.id,
                role: item.type,
                text: item.type === "user" ? shownMessage(item.content) : item.content,
                draftable: item.type === "assistant",
              },
            ]
          : [],
      ),
    );
    return existing;
  }

  function show() {
    nextFocus.current = "heading";
    setOpen(true);
    if (hasChat && !handle.current) {
      run(
        restore,
        "We couldn’t restore this chat. Check your connection or delete the chat to start over.",
      );
    }
  }

  function minimize() {
    nextFocus.current = "launcher";
    setOpen(false);
  }

  function send() {
    if (disabled || busy || !input.trim()) return;
    const prompt = input;
    followLatest.current = true;
    composer.current?.focus({ preventScroll: true });
    run(async (operation) => {
      const message = plainText(prompt, maxMessage);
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
      const conversation =
        (await restore(operation)) ??
        (await client.newAgentSession({ agentID: agents[role] }, options(operation, 12_000)));
      operation.signal.throwIfAborted();
      handle.current = conversation;
      setHasChat(true);
      sessionStorage.setItem(storageKey, conversation.id);
      const assistantId = crypto.randomUUID();
      setLines((prior) => [...prior, { id: crypto.randomUUID(), role: "user", text: message }]);
      setInput("");
      let answer = "";
      let stopped = false;
      let done = false;
      const request = options(operation, 155_000);
      for await (const event of conversation.sendMessage(
        JSON.stringify({ retroChat: 1, message, context }),
        request,
      )) {
        request.signal?.throwIfAborted();
        if (event.type === "error" || event.type === "approval_required")
          throw new Error("Chat failed");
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
          const first = !answer;
          answer += event.content;
          if (!answer) continue;
          const line: Line = { id: assistantId, role: "assistant", text: answer };
          setLines((prior) =>
            first ? [...prior, line] : prior.map((item) => (item.id === assistantId ? line : item)),
          );
        }
      }
      request.signal?.throwIfAborted();
      if (!done || (!answer && !stopped)) throw new Error("Incomplete reply");
      if (answer.trim() && !stopped) {
        setNotice("The assistant replied.");
        setLines((prior) =>
          prior.map((line) => (line.id === assistantId ? { ...line, draftable: true } : line)),
        );
      }
    }, "The assistant couldn’t finish this message. Check the connection and your access, then try again.");
  }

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
          <p className="retro-chat-privacy" id={`${id}-privacy`}>
            {role === "user"
              ? "Sending shares this question and what you type with the AI gateway, not other participants."
              : "Sending shares excerpts from this question’s cards, theme names and follow-up actions with the AI gateway."}{" "}
            Chats are stored by this project. The assistant never changes retro content.
          </p>
          {lines.length === 0 && !hasChat && (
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
                    key={prompt}
                    type="button"
                    className="secondary-button"
                    disabled={busy || disabled}
                    onClick={() => {
                      setInput(prompt);
                      composer.current?.focus();
                    }}
                  >
                    {prompt}
                  </button>
                ))}
              </fieldset>
            </div>
          )}
          {lines.length > 0 && (
            <ol className="retro-chat-messages" aria-label="Chat messages">
              {lines.map((line) => (
                <li key={line.id} className={`retro-chat-line retro-chat-${line.role}`}>
                  <strong>{line.role === "user" ? "You" : "Assistant"}</strong>
                  <p>{line.text}</p>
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
              ))}
            </ol>
          )}
        </section>
        <footer className="retro-chat-footer">
          {draftBlocked && onDraft && lines.some((line) => line.draftable) && (
            <p className="field-hint">
              Save or clear your current card draft before copying a suggestion.
            </p>
          )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <p role="status" className="retro-chat-status">
            {disabled ? "Chat is unavailable right now." : busy ? "Working on your chat…" : notice}
          </p>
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
              aria-describedby={`${id}-privacy`}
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
