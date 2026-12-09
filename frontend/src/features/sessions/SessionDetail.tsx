import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { IconButton } from "../../components/IconButton";
import { useDrafts } from "../../lib/drafts";
import { type AppRole, readFailed } from "../../lib/retro-api";
import { Questions } from "../questions/Questions";
import { useSession } from "./api";
import { ConfirmAction, TextForm, useChange } from "./controls";
import { deleteSession, endSession, renameSession } from "./facilitator-api";
import { Participants } from "./Participants";

export function SessionDetail({ id, role }: { id: string; role: AppRole }) {
  const query = useSession(role, id);
  const change = useChange(role);
  const navigate = useNavigate();
  const drafts = useDrafts();
  const [renaming, setRenaming] = useState(() => drafts?.has("Rename session") ?? false);
  const session = query.data?.retroSessions[0];
  const finishRename = () => {
    setRenaming(false);
    document.getElementById("session-title")?.focus();
  };
  return (
    <div className={role === "user" ? "participant-session" : undefined}>
      <Link className="quiet-link" to={role === "facilitator" ? "/facilitate" : "/workspace"}>
        ← All retrospectives
      </Link>
      {query.isPending ? (
        <p role="status">Loading the conversation…</p>
      ) : query.isError && !session ? (
        <p role="alert">{readFailed}</p>
      ) : !session ? (
        <div className="empty-state">
          <h1>Session unavailable</h1>
          <p>It may have been deleted, or your access has changed.</p>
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
              <div className="session-intro">
                <div className="title-row session-title-row">
                  <div className="session-title-group">
                    <h1 id="session-title" tabIndex={-1}>
                      {session.name}
                    </h1>
                    <span className={`session-status ${session.ended ? "ended" : ""}`}>
                      {session.ended ? "Ended" : "Active"}
                    </span>
                  </div>
                  {role === "facilitator" && (
                    <div className="title-actions">
                      <Link
                        className="secondary-button"
                        to="/sessions/$sessionId"
                        params={{ sessionId: id }}
                      >
                        Open board
                      </Link>
                      {!session.ended && !query.isError && (
                        <fieldset className="title-actions" aria-label="Session actions">
                          {!renaming && (
                            <IconButton
                              label="Rename session"
                              icon="edit"
                              disabled={change.isPending}
                              onClick={() => setRenaming(true)}
                            />
                          )}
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
                          {session.questions.length === 0 && (
                            <ConfirmAction
                              label="Delete session"
                              icon="delete"
                              title="Delete this empty session?"
                              description="Only an active session with no questions can be deleted. This cannot be undone."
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
                          )}
                        </fieldset>
                      )}
                    </div>
                  )}
                </div>
                {session.ended && (
                  <p className="session-description">
                    Ended and permanently read-only. Participants can now see all cards.
                  </p>
                )}
              </div>
              {renaming && (
                <div className="rename-session">
                  <TextForm
                    label="Rename session"
                    maximum={120}
                    initial={session.name}
                    submit="Save"
                    focusOnMount
                    inline
                    disabled={session.ended || query.isError}
                    onCancel={finishRename}
                    onSave={async (name) => {
                      await change.mutateAsync({
                        query: renameSession,
                        variables: { id, name },
                        field: "updateRetroSessions",
                      });
                      finishRename();
                    }}
                  />
                </div>
              )}
              <div className={role === "facilitator" ? "session-layout" : undefined}>
                <div className="session-main">
                  <Questions
                    questions={session.questions}
                    sessionId={id}
                    ended={session.ended}
                    readOnly={query.isError}
                    role={role}
                  />
                  {/* Questions save as you go; this is the way on to the board. */}
                  <div className="session-save">
                    <button
                      type="button"
                      className="primary-link"
                      aria-label="Save and open board"
                      onClick={() =>
                        void navigate({ to: "/sessions/$sessionId", params: { sessionId: id } })
                      }
                    >
                      Save
                    </button>
                  </div>
                </div>
                {role === "facilitator" && (
                  <aside className="session-aside">
                    <Participants sessionId={id} ended={session.ended} />
                  </aside>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
