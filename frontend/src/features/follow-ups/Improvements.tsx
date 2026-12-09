import { useId, useState } from "react";
import { useAuth } from "../../lib/auth";
import { readFailed, useRetroQuery } from "../../lib/retro-api";
import type { Question } from "../sessions/api";
import { useChange } from "../sessions/controls";
import { type ParticipantsResult, participantsQuery } from "../sessions/participants-api";
import { addFollowUp, type FollowUpSummaryResult, followUpSummaryQuery } from "./api";
import { FollowUpDetails } from "./FollowUpDetails";
import { FollowUpForm } from "./FollowUpForm";

/** The board's third group: things to do, written only by facilitators. */
export function Improvements({
  sessionId,
  questions,
  readOnly,
}: {
  sessionId: string;
  questions: Question[];
  readOnly: boolean;
}) {
  const { session } = useAuth();
  const canWrite = !!session?.user?.roles.includes("facilitator") && questions.length > 0;
  const heading = useId();
  const query = useRetroQuery<FollowUpSummaryResult>(
    "user",
    ["improvements", sessionId],
    followUpSummaryQuery,
    { sessionId },
  );
  const tasks = query.data?.retroSessions[0]?.questions?.flatMap((question) => question.followUps);
  return (
    <section className="board-section improvements" aria-labelledby={heading}>
      <header className="board-section-header">
        <p className="board-section-number">Improvements</p>
        <h2 id={heading}>What can we do to improve?</h2>
      </header>
      {query.isError && <p role="alert">{readFailed}</p>}
      <div className="shared-board">
        {tasks?.map((task) => (
          <article key={task.id} className="board-card shared-card task-card" aria-label="Task">
            <FollowUpDetails followUp={task} />
          </article>
        ))}
      </div>
      {tasks?.length === 0 && !canWrite && (
        <p className="field-hint">The facilitator’s tasks show up here.</p>
      )}
      {canWrite && <AddTask sessionId={sessionId} questions={questions} blocked={readOnly} />}
    </section>
  );
}

function AddTask({
  sessionId,
  questions,
  blocked,
}: {
  sessionId: string;
  questions: Question[];
  blocked: boolean;
}) {
  const [open, setOpen] = useState(false);
  // Tasks belong to a question on the server; most come out of "What went wrong?".
  const [questionId, setQuestionId] = useState(
    () => (questions.find((q) => /wrong/i.test(q.text)) ?? questions[questions.length - 1])?.id,
  );
  const fromId = useId();
  const people = useRetroQuery<ParticipantsResult>(
    "facilitator",
    ["participants", sessionId],
    participantsQuery,
    { sessionId },
  );
  const accounts =
    people.data?.retroSessions[0]?.participants?.flatMap((p) => (p.account ? [p.account] : [])) ??
    [];
  const change = useChange("facilitator");
  if (!open)
    return (
      <button type="button" className="secondary-button add-task" onClick={() => setOpen(true)}>
        + Add task
      </button>
    );
  return (
    <div className="add-task-form">
      <label htmlFor={fromId}>From</label>
      <select
        id={fromId}
        value={questionId}
        onChange={(event) => setQuestionId(event.target.value)}
      >
        {questions.map((question) => (
          <option key={question.id} value={question.id}>
            {question.text}
          </option>
        ))}
      </select>
      <FollowUpForm
        label="New task"
        draftKey={`new-task:${sessionId}`}
        accounts={accounts}
        blocked={blocked || people.isPending || change.isPending}
        onCancel={() => setOpen(false)}
        onSave={async (input) => {
          await change.mutateAsync({
            query: addFollowUp,
            variables: { questionId, ...input },
            field: "insertRetroFollowUps",
          });
          setOpen(false);
        }}
      />
    </div>
  );
}
