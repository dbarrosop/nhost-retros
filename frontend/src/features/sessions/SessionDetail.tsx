import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth } from "../../lib/auth";
import { type AppRole, changeFailed, readFailed } from "../../lib/retro-api";
import { Questions } from "../questions/Questions";
import { useSession } from "./api";
import { ConfirmAction, useChange } from "./controls";
import { deleteSession, endSession, renameSession } from "./facilitator-api";
import { Participants } from "./Participants";
import { NameField, SetupBreadcrumb } from "./SetupParts";

export function SessionDetail({ id, role }: { id: string; role: AppRole }) {
  const query = useSession(role, id);
  const facilitator = !!useAuth().session?.user?.roles.includes("facilitator");
  const change = useChange(role);
  const navigate = useNavigate();
  const [renameFailed, setRenameFailed] = useState(false);
  const session = query.data?.retroSessions[0];
  return (
    <div className={role === "user" ? "participant-session" : "setup-page"}>
      {role === "facilitator" ? (
        <SetupBreadcrumb name={session?.name ?? "Retro"} />
      ) : (
        <Link className="quiet-link setup-back" to="/workspace">
          ← All retrospectives
        </Link>
      )}
      {query.isPending ? (
        <p role="status">Loading the conversation…</p>
      ) : query.isError && !session ? (
        <p role="alert">{readFailed}</p>
      ) : !session ? (
        <div className="empty-state">
          <h1>You're not in this retrospective</h1>
          {facilitator ? (
            <p>
              Add yourself as a participant to open its board.{" "}
              <Link to="/facilitate/$sessionId" params={{ sessionId: id }}>
                Go to its setup
              </Link>
            </p>
          ) : (
            <p>Ask a facilitator to add you, or it may have been deleted.</p>
          )}
        </div>
      ) : (
        <>
          {role === "user" ? (
            <Questions
              questions={session.questions}
              sessionId={id}
              name={session.name}
              createdAt={session.createdAt}
              ended={session.ended}
              readOnly={query.isError}
              role={role}
            />
          ) : (
            <>
              {query.isError && <p role="alert">{readFailed} Your draft is kept below.</p>}
              <header className="setup-header">
                <div className="setup-title">
                  <h1 id="session-title" className="sr-only" tabIndex={-1}>
                    {session.name}
                  </h1>
                  <NameField
                    key={session.name}
                    value={session.name}
                    disabled={session.ended || query.isError}
                    error={renameFailed ? changeFailed : undefined}
                    onCommit={(name) => {
                      setRenameFailed(false);
                      change
                        .mutateAsync({
                          query: renameSession,
                          variables: { id, name },
                          field: "updateRetroSessions",
                        })
                        .catch(() => setRenameFailed(true));
                    }}
                  />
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
                {!query.isError && (
                  <fieldset className="title-actions" aria-label="Session actions">
                    {!session.ended && (
                      <>
                        <ConfirmAction
                          label="End session"
                          icon="end"
                          title="End this retrospective?"
                          description="Ending is permanent. The session name, questions, answer cards and votes will be frozen, including changes from other open tabs. Participants will also see the themes. You can still tick improvements. You cannot reopen it."
                          disabled={change.isPending}
                          onConfirm={async () => {
                            await change.mutateAsync({
                              query: endSession,
                              variables: { id },
                              field: "updateRetroSessions",
                            });
                          }}
                          afterConfirm={() => document.getElementById("session-title")?.focus()}
                        />
                      </>
                    )}
                    <ConfirmAction
                      label="Delete retrospective"
                      icon="delete"
                      title="Delete this retrospective?"
                      description="Its questions, cards, likes, participants and improvements are deleted for everyone. This cannot be undone."
                      disabled={change.isPending}
                      onConfirm={async () => {
                        await change.mutateAsync({
                          query: deleteSession,
                          variables: { id },
                          field: "deleteRetroSessions",
                        });
                        await navigate({ to: "/facilitate" });
                      }}
                    />
                  </fieldset>
                )}
              </header>
              {session.ended && (
                <p className="session-description">
                  Ended and permanently read-only. Participants can now see all cards.
                </p>
              )}
              <div className="session-layout">
                <Questions
                  questions={session.questions}
                  sessionId={id}
                  ended={session.ended}
                  readOnly={query.isError}
                  role={role}
                />
                <Participants sessionId={id} ended={session.ended} />
              </div>
              {/* Questions save as you go; this is the way on to the board. */}
              <footer className="setup-footer">
                <button
                  type="button"
                  className="primary-link"
                  aria-label={session.ended ? undefined : "Save and open board"}
                  onClick={() =>
                    void navigate({ to: "/sessions/$sessionId", params: { sessionId: id } })
                  }
                >
                  {session.ended ? "Open board" : "Save"}
                </button>
              </footer>
            </>
          )}
        </>
      )}
    </div>
  );
}
