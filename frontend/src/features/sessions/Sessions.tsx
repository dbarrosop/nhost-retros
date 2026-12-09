import { Link } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ParticipantAvatar } from "../../components/ParticipantAvatar";
import { useDrafts } from "../../lib/drafts";
import { type AppRole, changeFailed, readFailed, useRetroApi } from "../../lib/retro-api";
import { addQuestion } from "../questions/api";
import { type SessionOverview, useSessionsOverview } from "./api";
import { TextForm, useChange } from "./controls";
import { createSession, templateQuestions } from "./facilitator-api";

export function Sessions({ role }: { role: AppRole }) {
  const sessions = useSessionsOverview(role);
  const change = useChange(role);
  const api = useRetroApi(role);
  const drafts = useDrafts();
  const [creating, setCreating] = useState(() => drafts?.has("Session name") ?? false);
  const createButton = useRef<HTMLButtonElement>(null);
  const editorId = useId();
  const active = sessions.data?.retroSessions.filter((session) => !session.ended) ?? [];
  const ended = sessions.data?.retroSessions.filter((session) => session.ended) ?? [];
  const finishCreate = () => {
    // Show the New retrospective button again before focusing it.
    flushSync(() => setCreating(false));
    createButton.current?.focus();
  };
  return (
    <>
      <div className="workspace-heading">
        <h1>Retrospectives</h1>
        {role === "facilitator" && (
          <button
            ref={createButton}
            className="primary-link"
            type="button"
            aria-expanded={creating}
            aria-controls={editorId}
            hidden={creating}
            onClick={() => setCreating(true)}
          >
            <span aria-hidden="true">+</span> New retrospective
          </button>
        )}
      </div>
      {role === "facilitator" && (
        <div id={editorId}>
          {creating && (
            <section className="new-session" aria-label="New retrospective">
              <TextForm
                label="Retrospective name"
                draftKey="Session name"
                maximum={120}
                submit="Create"
                focusOnMount
                inline
                onCancel={finishCreate}
                onSave={async (name) => {
                  const created = await api.request<{
                    insertRetroSessions: { affected_rows: number; returning: { id: string }[] };
                  }>(createSession, { name });
                  const sessionId = created.insertRetroSessions.returning[0]?.id;
                  if (!sessionId) throw new Error(changeFailed);
                  // One at a time, so they keep the template's order.
                  for (const text of templateQuestions)
                    await change.mutateAsync({
                      query: addQuestion,
                      variables: { sessionId, text },
                      field: "insertRetroQuestions",
                    });
                  finishCreate();
                }}
              />
            </section>
          )}
        </div>
      )}
      {sessions.isPending && <p role="status">Loading retrospectives…</p>}
      {sessions.isError ? (
        <p role="alert">{readFailed}</p>
      ) : (
        sessions.data && (
          <>
            <section className="sessions-section" aria-labelledby="active-sessions-title">
              <div className="section-heading">
                <h2 id="active-sessions-title">Active</h2>
                <span className="small-label">{active.length} active</span>
              </div>
              {active.length === 0 ? (
                <div className="empty-state">
                  <h3>No active retrospectives</h3>
                  <p>
                    {role === "facilitator"
                      ? "Start a new retrospective when your team is ready."
                      : "Ask a facilitator to add you to a retrospective."}
                  </p>
                </div>
              ) : (
                <SessionList sessions={active} role={role} label="Active retrospectives" />
              )}
            </section>
            {ended.length > 0 && (
              <section className="sessions-section" aria-labelledby="past-sessions-title">
                <div className="section-heading">
                  <h2 id="past-sessions-title">Past</h2>
                  <span className="small-label">{ended.length} ended</span>
                </div>
                <SessionList sessions={ended} role={role} label="Ended retrospectives" />
              </section>
            )}
          </>
        )
      )}
    </>
  );
}

function SessionList({
  sessions,
  role,
  label,
}: {
  sessions: SessionOverview[];
  role: AppRole;
  label: string;
}) {
  return (
    <ul className="session-list" aria-label={label}>
      {sessions.map((session) => (
        <li key={session.id}>
          <SessionCard session={session} role={role} />
        </li>
      ))}
    </ul>
  );
}

const personName = (author: SessionOverview["questions"][number]["answers"][number]["author"]) =>
  author?.displayName || author?.email || "Someone";

/** One retro as a wide card: who took part, how much was said, and what it led to. */
function SessionCard({ session, role }: { session: SessionOverview; role: AppRole }) {
  const answers = (session.questions ?? []).flatMap((question) => question.answers ?? []);
  const answered = (session.questions ?? []).filter((q) => (q.answers ?? []).length > 0).length;
  const likes = answers.reduce((sum, answer) => sum + (answer.votes ?? []).length, 0);
  const people = new Map<string, string>();
  for (const answer of answers)
    if (answer.author) people.set(answer.author.id, personName(answer.author));
  const improvements = session.improvements ?? [];
  const done = improvements.filter((item) => item.done).length;
  const top = answers.reduce<(typeof answers)[number] | undefined>(
    (best, answer) =>
      (answer.votes ?? []).length > ((best?.votes ?? []).length || 0) ? answer : best,
    undefined,
  );
  const date = new Date(session.createdAt);
  return (
    <Link
      className="session-link"
      to={role === "facilitator" ? "/facilitate/$sessionId" : "/sessions/$sessionId"}
      params={{ sessionId: session.id }}
    >
      <div className="session-card-top">
        <span className={`session-status ${session.ended ? "ended" : ""}`}>
          {session.ended ? "Ended" : "Active"}
        </span>
        <span className="small-label">
          {date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}
        </span>
        <span className="session-arrow" aria-hidden="true">
          ↗
        </span>
      </div>
      <h3>{session.name}</h3>
      <dl className="session-stats">
        <div>
          <dt>People</dt>
          <dd>
            {people.size}
            {people.size > 0 && (
              <span className="session-people" aria-hidden="true">
                {[...people.values()].slice(0, 6).map((name) => (
                  <ParticipantAvatar key={name} name={name} />
                ))}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Answers</dt>
          <dd>
            {answers.length}
            <span className="session-stat-note">
              {answered} of {(session.questions ?? []).length} questions
            </span>
          </dd>
        </div>
        <div>
          <dt>Likes</dt>
          <dd>{likes}</dd>
        </div>
        <div>
          <dt>Improvements</dt>
          <dd>
            {improvements.length}
            {improvements.length > 0 && <span className="session-stat-note">{done} done</span>}
          </dd>
        </div>
      </dl>
      {(top && (top.votes ?? []).length > 0) || improvements.length > 0 ? (
        <div className="session-details">
          {top && (top.votes ?? []).length > 0 && (
            <figure className="session-highlight">
              <figcaption className="small-label">Most liked</figcaption>
              <blockquote>{top.text}</blockquote>
              <p className="session-highlight-author">
                <ParticipantAvatar name={personName(top.author)} />
                {personName(top.author)}
                <span>
                  · {(top.votes ?? []).length} {(top.votes ?? []).length === 1 ? "like" : "likes"}
                </span>
              </p>
            </figure>
          )}
          {improvements.length > 0 && (
            <div className="session-conclusions">
              <p className="small-label">Improvements</p>
              <ul>
                {improvements.slice(0, 4).map((item) => (
                  <li
                    key={item.id}
                    className={item.done ? "done" : item.movedToSessionId ? "moved" : ""}
                  >
                    <span className="session-conclusion-mark" aria-hidden="true">
                      {item.done ? "✓" : item.movedToSessionId ? "→" : ""}
                    </span>
                    <span>
                      {item.text}
                      {item.done && <span className="sr-only"> (done)</span>}
                      {item.movedToSessionId && <span className="sr-only"> (moved)</span>}
                    </span>
                  </li>
                ))}
              </ul>
              {improvements.length > 4 && (
                <p className="session-stat-note">+{improvements.length - 4} more</p>
              )}
            </div>
          )}
        </div>
      ) : null}
    </Link>
  );
}
