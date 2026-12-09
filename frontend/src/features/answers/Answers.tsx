import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAuth } from "../../lib/auth";
import { readFailed, useRetroQuery } from "../../lib/retro-api";
import { CardAuthor } from "../board/CardAuthor";
import { useChange } from "../sessions/controls";
import {
  type AnswersResult,
  addAnswer,
  addVote,
  answersQuery,
  deleteAnswer,
  editAnswer,
  removeVote,
  type SharedAnswer,
} from "./api";

const maximum = 4000;
const firstName = (name: string) => name.split(/[\s@]/)[0];

/** One shared board per question: a card per person, everyone sees everyone. */
export function Answers({
  questionId,
  number,
  ended,
  readOnly,
}: {
  questionId: string;
  number: number;
  ended: boolean;
  readOnly: boolean;
}) {
  const { session } = useAuth();
  const me = session?.user;
  const query = useRetroQuery<AnswersResult>("user", ["answers", questionId], answersQuery, {
    questionId,
  });
  const people = new Map<string, { name: string; email?: string; answers: SharedAnswer[] }>();
  if (me) people.set(me.id, { name: me.displayName || me.email || "You", answers: [] });
  for (const answer of query.data?.retroAnswers ?? []) {
    const id = answer.author?.id ?? "unknown";
    const person = people.get(id) ?? {
      name: answer.author?.displayName || answer.author?.email || "Someone",
      email: answer.author?.email,
      answers: [],
    };
    person.answers.push(answer);
    people.set(id, person);
  }
  const locked = ended || readOnly || query.isError || query.isPending;
  const others = [...people].filter(([id]) => id !== me?.id);
  return (
    <section className="answers-section" aria-label={`Everyone’s cards for question ${number}`}>
      {query.isPending && <p role="status">Loading cards…</p>}
      {query.isError && <p role="alert">{readFailed}</p>}
      <div className="shared-board">
        {me && (
          <MyCard
            key={me.id}
            questionId={questionId}
            name={people.get(me.id)?.name ?? "You"}
            answers={people.get(me.id)?.answers ?? []}
            locked={locked}
          />
        )}
        {others.map(([id, person]) => (
          <article key={id} className="board-card shared-card" aria-label={`${person.name}’s card`}>
            <div className="card-byline">
              <CardAuthor name={person.name} email={person.email} />
              <span className="card-author-name" aria-hidden="true">
                {firstName(person.name)}
              </span>
            </div>
            {person.answers.map((answer) => (
              <div key={answer.id} className="sticky-answer">
                <p className="answer-text">{answer.text}</p>
                <Votes answer={answer} me={me?.id} canVote={!locked} />
              </div>
            ))}
          </article>
        ))}
      </div>
      {!query.isPending && others.length === 0 && (
        <p className="field-hint">Other people’s cards show up here as they write.</p>
      )}
    </section>
  );
}

function MyCard({
  questionId,
  name,
  answers,
  locked,
}: {
  questionId: string;
  name: string;
  answers: SharedAnswer[];
  locked: boolean;
}) {
  return (
    <article className="board-card shared-card mine" aria-label="Your card">
      <div className="card-byline">
        <CardAuthor name={name} />
        <span className="card-author-name" aria-hidden="true">
          You
        </span>
      </div>
      {/* The first slot keeps its key when its card is created, so typing never loses focus. */}
      {(answers.length ? answers : [undefined]).map((answer, index) =>
        locked && !answer ? (
          <p key="first" className="field-hint">
            No answer.
          </p>
        ) : (
          <div key={index === 0 ? "first" : answer?.id} className="sticky-answer">
            <CardText questionId={questionId} answer={answer} locked={locked} />
            {answer && <Votes answer={answer} />}
          </div>
        ),
      )}
    </article>
  );
}

/** Type and it saves by itself: a short pause, or leaving the field. Empty removes it. */
function CardText({
  questionId,
  answer,
  locked,
}: {
  questionId: string;
  answer?: SharedAnswer;
  locked: boolean;
}) {
  const change = useChange("user");
  const [text, setText] = useState(answer?.text ?? "");
  const saved = useRef(answer?.text ?? "");
  const editing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  // The card grows with the text instead of scrolling inside.
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  });

  const created = useRef(false);
  const latest = useRef(text);

  // Follow the server while not typing (another tab may have changed it).
  // biome-ignore lint/correctness/useExhaustiveDependencies: save reads refs; only a new server copy should rerun this.
  useEffect(() => {
    if (!answer) return;
    if (created.current) {
      // Our new card just arrived: save anything typed while it was being created.
      created.current = false;
      saved.current = answer.text;
      if (latest.current.trim() !== answer.text) void save(latest.current, answer);
      return;
    }
    if (!editing.current && answer.text !== saved.current) {
      saved.current = answer.text;
      setText(answer.text);
    }
  }, [answer]);
  // Leaving the question mid-pause still saves what was typed.
  const flush = useRef(() => {});
  flush.current = () => {
    if (timer.current) void save(latest.current);
  };
  useEffect(() => () => flush.current(), []);

  async function save(value: string, current = answer) {
    clearTimeout(timer.current);
    timer.current = undefined;
    const next = value.trim();
    if (next === saved.current.trim() || (!current && !next)) return;
    // While a new card is being created, wait for it instead of creating a second one.
    if (!current && created.current) return;
    setStatus("saving");
    try {
      if (!current) {
        created.current = true;
        await change.mutateAsync({
          query: addAnswer,
          variables: { questionId, text: next },
          field: "insertRetroAnswers",
        });
      } else if (!next)
        await change.mutateAsync({
          query: deleteAnswer,
          variables: { id: current.id },
          field: "deleteRetroAnswers",
        });
      else
        await change.mutateAsync({
          query: editAnswer,
          variables: { id: current.id, text: next },
          field: "updateRetroAnswers",
        });
      saved.current = next;
      setStatus("saved");
    } catch {
      created.current = false;
      setStatus("failed");
    }
  }

  if (locked) return <p className="answer-text">{answer?.text}</p>;
  return (
    <>
      <textarea
        ref={field}
        rows={3}
        className="shared-card-input"
        aria-label="Your answer"
        placeholder="Type your answer…"
        value={text}
        maxLength={maximum}
        onFocus={() => {
          editing.current = true;
        }}
        onChange={(event) => {
          const value = event.target.value;
          setText(value);
          latest.current = value;
          setStatus("idle");
          clearTimeout(timer.current);
          timer.current = setTimeout(() => void save(value), 900);
        }}
        onBlur={() => {
          editing.current = false;
          void save(text);
        }}
      />
      <p className="shared-card-status" role="status">
        {status === "saving"
          ? "Saving…"
          : status === "saved"
            ? "Saved"
            : status === "failed"
              ? "Couldn’t save. Try again."
              : ""}
      </p>
    </>
  );
}

/** Thumbs-up with the count; the names show on hover and to screen readers. */
function Votes({
  answer,
  me,
  canVote = false,
}: {
  answer: SharedAnswer;
  me?: string;
  canVote?: boolean;
}) {
  const change = useChange("user");
  const [pop, setPop] = useState(0);
  const votes = answer.votes ?? [];
  const mine = !!me && votes.some((vote) => vote.userId === me);
  const names = votes.map((vote) => vote.voter?.displayName || vote.voter?.email || "Someone");
  const who = names.length ? `Voted by ${names.join(", ")}` : "No votes yet";
  if (!canVote && votes.length === 0) return null;
  return (
    <div className="card-votes">
      {canVote && me ? (
        <button
          type="button"
          className="vote-button"
          aria-pressed={mine}
          aria-label={`${mine ? "Remove your vote" : "Vote"}. ${who}`}
          title={who}
          disabled={change.isPending}
          onClick={() => {
            if (!mine) setPop((value) => value + 1);
            void change
              .mutateAsync(
                mine
                  ? {
                      query: removeVote,
                      variables: { answerId: answer.id, userId: me },
                      field: "deleteRetroAnswerVotes",
                    }
                  : {
                      query: addVote,
                      variables: { answerId: answer.id },
                      field: "insertRetroAnswerVotes",
                    },
              )
              .catch(() => {});
          }}
        >
          <ThumbsUp key={pop} popping={pop > 0} />
          <span aria-hidden="true">{votes.length}</span>
        </button>
      ) : (
        <span className="vote-count" title={who}>
          <ThumbsUp />
          <span aria-hidden="true">{votes.length}</span>
          <span className="sr-only">{who}</span>
        </span>
      )}
      <span className="voter-avatars" aria-hidden="true">
        {names.slice(0, 5).map((name, index) => (
          <span key={votes[index]?.userId} className="voter-avatar" title={name}>
            {initials(name)}
          </span>
        ))}
        {names.length > 5 && <span className="voter-avatar more">+{names.length - 5}</span>}
      </span>
    </div>
  );
}
const initials = (name: string) =>
  name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

function ThumbsUp({ popping = false }: { popping?: boolean }) {
  return (
    <svg
      className={`thumbs-up ${popping ? "pop" : ""}`}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M7 10v12" />
      <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
    </svg>
  );
}
