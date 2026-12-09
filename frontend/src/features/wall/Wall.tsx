import { Link } from "@tanstack/react-router";
import { useLayoutEffect, useRef, useState } from "react";
import { IconButton } from "../../components/IconButton";
import { ParticipantAvatar } from "../../components/ParticipantAvatar";
import { useAuth } from "../../lib/auth";
import { readFailed, useRetroQuery } from "../../lib/retro-api";
import { homePath } from "../../lib/view";
import { Votes } from "../answers/Answers";
import {
  type AnswersResult,
  addAnswer,
  answersQuery,
  deleteAnswer,
  editAnswer,
  type SharedAnswer,
} from "../answers/api";
import { Improvements } from "../improvements/Improvements";
import type { Question } from "../sessions/api";
import { useChange } from "../sessions/controls";
import { BoardSwitch } from "./BoardSwitch";

const maximum = 4000;
const improvementsTab = "improvements";

/** The retro as a wall: a tab per question, everyone's cards grouped by person,
 * and one input at the bottom to add yours. */
export function Wall({
  sessionId,
  name,
  createdAt,
  questions,
  ended,
  readOnly,
}: {
  sessionId: string;
  name: string;
  createdAt: string;
  questions: Question[];
  ended: boolean;
  readOnly: boolean;
}) {
  const facilitator = !!useAuth().session?.user?.roles.includes("facilitator");
  const [tab, setTab] = useState(questions[0]?.id ?? improvementsTab);
  const active = questions.find((question) => question.id === tab);
  const [top, setTop] = useState(0);

  // Full screen below the app header; the wall scrolls, not the page.
  useLayoutEffect(() => {
    const measure = () =>
      setTop(document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0);
    measure();
    window.addEventListener("resize", measure);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("resize", measure);
      document.body.style.overflow = overflow;
    };
  }, []);

  return (
    <div className="wall" style={{ top }}>
      <header className="wall-top">
        <div className="wall-title">
          <Link className="canvas-back" to={homePath(facilitator)} aria-label="All retrospectives">
            ←
          </Link>
          <h1 id="session-title" tabIndex={-1}>
            {name}
          </h1>
          <span className={`session-status ${ended ? "ended" : ""}`}>
            {ended ? "Ended" : "Active"}
          </span>
          <span className="wall-title-end">
            {facilitator && (
              <Link className="canvas-edit" to="/facilitate/$sessionId" params={{ sessionId }}>
                Edit questions
              </Link>
            )}
            <BoardSwitch />
          </span>
        </div>
        <div className="wall-tabs" role="tablist" aria-label="Questions">
          {questions.map((question, index) => (
            <QuestionTab
              key={question.id}
              question={question}
              number={index + 1}
              selected={tab === question.id}
              onSelect={() => setTab(question.id)}
            />
          ))}
          {questions.length > 0 && (
            <button
              type="button"
              role="tab"
              id={`tab-${improvementsTab}`}
              aria-selected={tab === improvementsTab}
              aria-controls="wall-panel"
              className="wall-tab"
              onClick={() => setTab(improvementsTab)}
            >
              What can we do to improve?
            </button>
          )}
        </div>
      </header>
      {questions.length === 0 ? (
        <div className="wall-empty">
          <h2>No questions yet</h2>
          <p className="field-hint">
            {ended
              ? "No questions were added to this session."
              : "Your facilitator hasn’t added any questions yet."}
          </p>
        </div>
      ) : active ? (
        <QuestionWall
          key={active.id}
          sessionId={sessionId}
          question={active}
          ended={ended}
          readOnly={readOnly}
        />
      ) : (
        <div className="wall-scroll" id="wall-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          <div className="wall-improvements">
            <Improvements
              sessionId={sessionId}
              createdAt={createdAt}
              ended={ended}
              readOnly={readOnly}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function useAnswers(questionId: string) {
  return useRetroQuery<AnswersResult>("user", ["answers", questionId], answersQuery, {
    questionId,
  });
}

function QuestionTab({
  question,
  number,
  selected,
  onSelect,
}: {
  question: Question;
  number: number;
  selected: boolean;
  onSelect: () => void;
}) {
  // Same cache as the wall, so the count follows the cards as they arrive.
  const count = useAnswers(question.id).data?.retroAnswers.length;
  return (
    <button
      type="button"
      role="tab"
      id={`tab-${question.id}`}
      aria-selected={selected}
      aria-controls="wall-panel"
      className="wall-tab"
      title={question.text}
      onClick={onSelect}
    >
      <span className="sr-only">Question {number}: </span>
      <span className="wall-tab-text">{question.text}</span>
      {count !== undefined && <span className="count-badge">{count}</span>}
    </button>
  );
}

type Group = { id: string; name: string; email?: string; answers: SharedAnswer[] };

function QuestionWall({
  sessionId,
  question,
  ended,
  readOnly,
}: {
  sessionId: string;
  question: Question;
  ended: boolean;
  readOnly: boolean;
}) {
  const me = useAuth().session?.user;
  const query = useAnswers(question.id);
  const locked = ended || readOnly || query.isError || query.isPending;
  // One group per person, in the order they first wrote; yours always first.
  const groups = new Map<string, Group>();
  for (const answer of query.data?.retroAnswers ?? []) {
    const id = answer.author?.id ?? "unknown";
    const group = groups.get(id) ?? {
      id,
      name: answer.author?.displayName || answer.author?.email || "Someone",
      email: answer.author?.email,
      answers: [],
    };
    group.answers.push(answer);
    groups.set(id, group);
  }
  const list = [...groups.values()].sort(
    (a, b) => Number(b.id === me?.id) - Number(a.id === me?.id),
  );
  return (
    <>
      <div
        className="wall-scroll"
        id="wall-panel"
        role="tabpanel"
        aria-labelledby={`tab-${question.id}`}
      >
        <h2 className="wall-question">{question.text}</h2>
        {ended && (
          <Link
            className="quiet-link wall-themes"
            to="/sessions/$sessionId/questions/$questionId"
            params={{ sessionId, questionId: question.id }}
          >
            Themes →
          </Link>
        )}
        {query.isPending && <p role="status">Loading cards…</p>}
        {query.isError && <p role="alert">{readFailed}</p>}
        {query.isSuccess && list.length === 0 && (
          <p className="field-hint wall-hint">
            {locked
              ? "No cards for this question."
              : "No cards yet. Cards show up here as people write."}
          </p>
        )}
        <div className="wall-groups">
          {list.map((group) => (
            <PersonGroup key={group.id} group={group} mine={group.id === me?.id} locked={locked} />
          ))}
        </div>
      </div>
      {!locked && <Composer questionId={question.id} />}
    </>
  );
}

function PersonGroup({ group, mine, locked }: { group: Group; mine: boolean; locked: boolean }) {
  const me = useAuth().session?.user?.id;
  return (
    <section
      className={`wall-group ${mine ? "mine" : ""}`}
      aria-label={mine ? "Your cards" : `${group.name}’s cards`}
    >
      <header className="wall-group-head" title={group.email}>
        <ParticipantAvatar name={group.name} />
        <span className="wall-group-name">{mine ? "You" : group.name}</span>
        <span className="wall-group-count">{group.answers.length}</span>
      </header>
      {group.answers.map((answer) => (
        <WallCard key={answer.id} answer={answer} mine={mine} me={me} locked={locked} />
      ))}
    </section>
  );
}

function WallCard({
  answer,
  mine,
  me,
  locked,
}: {
  answer: SharedAnswer;
  mine: boolean;
  me?: string;
  locked: boolean;
}) {
  const change = useChange("user");
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <article className="wall-card" aria-label={mine ? "Your card" : undefined}>
      {editing ? (
        <CardInput
          label="Edit your card"
          initial={answer.text}
          submit="Save"
          autoFocus
          onCancel={() => setEditing(false)}
          onSend={async (text) => {
            await change.mutateAsync({
              query: editAnswer,
              variables: { id: answer.id, text },
              field: "updateRetroAnswers",
            });
            setEditing(false);
          }}
        />
      ) : (
        <p className="answer-text">{answer.text}</p>
      )}
      {!editing && (
        <div className="wall-card-foot">
          <Votes answer={answer} me={me} canVote={!locked} />
          {mine && !locked && (
            <span className="wall-card-actions">
              <IconButton label="Edit card" icon="edit" onClick={() => setEditing(true)} />
              <IconButton
                label="Delete card"
                icon="delete"
                danger
                disabled={change.isPending}
                onClick={() =>
                  void change
                    .mutateAsync({
                      query: deleteAnswer,
                      variables: { id: answer.id },
                      field: "deleteRetroAnswers",
                    })
                    .catch(() => setFailed(true))
                }
              />
            </span>
          )}
        </div>
      )}
      {failed && (
        <p role="alert" className="form-error">
          Couldn’t delete. Try again.
        </p>
      )}
    </article>
  );
}

/** The chat-style input at the bottom: type, press Enter, your card appears. */
function Composer({ questionId }: { questionId: string }) {
  const change = useChange("user");
  return (
    <div className="wall-composer">
      <CardInput
        label="Your answer"
        placeholder="Write an answer and press Enter…"
        submit="Add card"
        autoFocus
        big
        onSend={(text) =>
          change.mutateAsync({
            query: addAnswer,
            variables: { questionId, text },
            field: "insertRetroAnswers",
          })
        }
      />
    </div>
  );
}

/** Enter sends, Shift+Enter starts a new line, Escape cancels an edit. */
function CardInput({
  label,
  initial = "",
  placeholder,
  submit,
  autoFocus = false,
  big = false,
  onSend,
  onCancel,
}: {
  label: string;
  initial?: string;
  placeholder?: string;
  submit: string;
  autoFocus?: boolean;
  big?: boolean;
  onSend: (text: string) => Promise<unknown>;
  onCancel?: () => void;
}) {
  const [text, setText] = useState(initial);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 200)}px`;
  });
  const send = async () => {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setFailed(false);
    try {
      await onSend(value);
      setText("");
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
      field.current?.focus();
    }
  };
  return (
    <form
      className={`card-input ${big ? "big" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <textarea
        ref={field}
        rows={1}
        aria-label={label}
        placeholder={placeholder}
        value={text}
        maxLength={maximum}
        // biome-ignore lint/a11y/noAutofocus: the input is the point of this screen.
        autoFocus={autoFocus}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send();
          }
          if (event.key === "Escape") onCancel?.();
        }}
      />
      <button
        type="submit"
        className={big ? "card-input-send" : "secondary-button"}
        aria-label={submit}
        title={big ? submit : undefined}
        disabled={sending || !text.trim()}
      >
        {big ? <SendIcon /> : submit}
      </button>
      {failed && (
        <p role="alert" className="form-error">
          Couldn’t save. Try again.
        </p>
      )}
    </form>
  );
}

function SendIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 16V4M5 9l5-5 5 5" />
    </svg>
  );
}
