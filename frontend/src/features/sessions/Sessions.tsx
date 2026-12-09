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

/** One retro as a wide card: its name first, then who took part and what it led to. */
function SessionCard({ session, role }: { session: SessionOverview; role: AppRole }) {
  const people = new Map<string, string>();
  for (const question of session.questions ?? [])
    for (const answer of question.answers ?? [])
      if (answer.author) people.set(answer.author.id, personName(answer.author));
  const improvements = session.improvements ?? [];
  const done = improvements.filter((item) => item.done).length;
  return (
    <Link
      className="session-link"
      to={role === "facilitator" ? "/facilitate/$sessionId" : "/sessions/$sessionId"}
      params={{ sessionId: session.id }}
    >
      <div className="session-card-title">
        <h3>{session.name}</h3>
        <p className="session-meta">
          {new Date(session.createdAt).toLocaleDateString(undefined, {
            month: "long",
            day: "numeric",
            year: "numeric",
          })}
          <span className={`session-state ${session.ended ? "ended" : ""}`}>
            {session.ended ? "Ended" : "Active"}
          </span>
        </p>
      </div>
      <dl className="session-stats">
        <div>
          <dt>People</dt>
          <dd>
            {people.size > 0 && (
              <span className="session-people" aria-hidden="true">
                {[...people.values()].slice(0, 5).map((name) => (
                  <ParticipantAvatar key={name} name={name} />
                ))}
              </span>
            )}
            {people.size}
          </dd>
        </div>
        <div>
          <dt>Improvements</dt>
          <dd>
            {improvements.length}
            {improvements.length > 0 && (
              <span className="session-stat-note">
                {done} done · {improvements.length - done} to do
              </span>
            )}
          </dd>
        </div>
      </dl>
    </Link>
  );
}
