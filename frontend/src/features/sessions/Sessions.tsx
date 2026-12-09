import { Link } from "@tanstack/react-router";
import { ActionIcon } from "../../components/IconButton";
import { ParticipantAvatar } from "../../components/ParticipantAvatar";
import { useAuth } from "../../lib/auth";
import { type AppRole, readFailed } from "../../lib/retro-api";
import { type SessionOverview, useSessionsOverview } from "./api";

/** "December retrospective", then "December retrospective 2" for a second one that month. */
export const monthlyName = (taken: string[], now = new Date()) => {
  const base = `${now.toLocaleDateString("en", { month: "long" })} retrospective`;
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
};

export function Sessions({ role }: { role: AppRole }) {
  const sessions = useSessionsOverview(role);
  const active = sessions.data?.retroSessions.filter((session) => !session.ended) ?? [];
  const ended = sessions.data?.retroSessions.filter((session) => session.ended) ?? [];
  return (
    <>
      <div className="workspace-heading">
        <h1>Retrospectives</h1>
        {role === "facilitator" && (
          // Opens an unsaved draft; nothing exists until its Save.
          <Link className="primary-link" to="/facilitate/$sessionId" params={{ sessionId: "new" }}>
            <span aria-hidden="true">+</span> New retrospective
          </Link>
        )}
      </div>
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
                <SessionList
                  sessions={active}
                  label="Active retrospectives"
                  facilitating={role === "facilitator"}
                />
              )}
            </section>
            {ended.length > 0 && (
              <section className="sessions-section" aria-labelledby="past-sessions-title">
                <div className="section-heading">
                  <h2 id="past-sessions-title">Past</h2>
                  <span className="small-label">{ended.length} ended</span>
                </div>
                <SessionList
                  sessions={ended}
                  label="Ended retrospectives"
                  facilitating={role === "facilitator"}
                />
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
  label,
  facilitating,
}: {
  sessions: SessionOverview[];
  label: string;
  facilitating: boolean;
}) {
  return (
    <ul className="session-list" aria-label={label}>
      {sessions.map((session) => (
        <li key={session.id}>
          <SessionCard session={session} facilitating={facilitating} />
        </li>
      ))}
    </ul>
  );
}

const personName = (author: SessionOverview["questions"][number]["answers"][number]["author"]) =>
  author?.displayName || author?.email || "Someone";

/** One retro as a wide card: its name first, then who took part and what it led to. */
function SessionCard({
  session,
  facilitating,
}: {
  session: SessionOverview;
  facilitating: boolean;
}) {
  const me = useAuth().session?.user?.id;
  // A facilitator who isn't in a retro has no board there yet: open its setup instead.
  const member = (session.participants ?? []).some((p) => p.userId === me);
  const opensSetup = facilitating && !member;
  const people = new Map<string, string>();
  for (const question of session.questions ?? [])
    for (const answer of question.answers ?? [])
      if (answer.author) people.set(answer.author.id, personName(answer.author));
  const improvements = session.improvements ?? [];
  const done = improvements.filter((item) => item.done).length;
  return (
    <div className="session-link">
      <div className="session-card-title">
        <h3>
          {/* The whole card opens the board; this link stretches over it. */}
          <Link
            className="session-card-link"
            to={opensSetup ? "/facilitate/$sessionId" : "/sessions/$sessionId"}
            params={{ sessionId: session.id }}
          >
            {session.name}
          </Link>
        </h3>
        <p className="session-meta">
          {new Date(session.createdAt).toLocaleDateString(undefined, {
            month: "long",
            day: "numeric",
            year: "numeric",
          })}
          <span className={`session-state ${session.ended ? "ended" : ""}`}>
            {session.ended ? "Ended" : "Active"}
          </span>
          {opensSetup && <span>You're not in this one</span>}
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
      {facilitating && (
        <Link
          className="icon-button session-edit"
          to="/facilitate/$sessionId"
          params={{ sessionId: session.id }}
          aria-label={`Edit ${session.name}`}
          title="Edit"
        >
          <ActionIcon name="edit" />
        </Link>
      )}
    </div>
  );
}
