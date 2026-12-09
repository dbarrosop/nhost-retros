import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../lib/auth";
import { readFailed, useRetroQuery } from "../../lib/retro-api";
import { personTone } from "../board/AnswerCard";
import { CardAuthor } from "../board/CardAuthor";
import { useChange } from "../sessions/controls";
import {
  type AnswersResult,
  addAnswer,
  answersQuery,
  deleteAnswer,
  editAnswer,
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
            userId={me.id}
            name={people.get(me.id)?.name ?? "You"}
            answers={people.get(me.id)?.answers ?? []}
            locked={locked}
          />
        )}
        {others.map(([id, person], index) => (
          <article
            key={id}
            className={`board-card shared-card ${personTone(id === "unknown" ? undefined : id)}`}
            aria-label={`${person.name}’s card`}
          >
            <div className="card-byline">
              <CardAuthor number={index + 2} name={person.name} email={person.email} />
              <span className="card-author-name" aria-hidden="true">
                {firstName(person.name)}
              </span>
            </div>
            {person.answers.map((answer) => (
              <p key={answer.id} className="answer-text">
                {answer.text}
              </p>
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
  userId,
  name,
  answers,
  locked,
}: {
  questionId: string;
  userId: string;
  name: string;
  answers: SharedAnswer[];
  locked: boolean;
}) {
  return (
    <article className={`board-card shared-card mine ${personTone(userId)}`} aria-label="Your card">
      <div className="card-byline">
        <CardAuthor number={1} name={name} />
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
          <CardText
            key={index === 0 ? "first" : answer?.id}
            questionId={questionId}
            answer={answer}
            locked={locked}
          />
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
