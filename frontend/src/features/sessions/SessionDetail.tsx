import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { ActionIcon } from "../../components/IconButton";
import { useAuth } from "../../lib/auth";
import { useDrafts } from "../../lib/drafts";
import { type AppRole, changeFailed, readFailed } from "../../lib/retro-api";
import { addQuestion, deleteQuestion, editQuestion } from "../questions/api";
import { Questions } from "../questions/Questions";
import { type Question, useSession } from "./api";
import { ConfirmAction, Confirmation, useChange } from "./controls";
import { deleteSession, endSession, renameSession } from "./facilitator-api";
import { Participants } from "./Participants";
import { NameInput, QuestionTiles, SetupPage, SetupSection } from "./SetupParts";

export function SessionDetail({ id, role }: { id: string; role: AppRole }) {
  const query = useSession(role, id);
  const facilitator = !!useAuth().session?.user?.roles.includes("facilitator");
  const session = query.data?.retroSessions[0];
  if (role === "facilitator" && session)
    return <EditRetro id={id} session={session} readOnly={query.isError} />;
  return (
    <div className={role === "user" ? "participant-session" : "setup-page"}>
      <Link
        className="quiet-link setup-back"
        to={role === "facilitator" ? "/facilitate" : "/workspace"}
      >
        ← All retrospectives
      </Link>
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
        <Questions
          questions={session.questions}
          sessionId={id}
          name={session.name}
          createdAt={session.createdAt}
          ended={session.ended}
          readOnly={query.isError}
          role={role}
        />
      )}
    </div>
  );
}

/** A saved retro's setup: the same three sections as a new one, saving as you go. */
function EditRetro({
  id,
  session,
  readOnly,
}: {
  id: string;
  session: { name: string; ended: boolean; questions: Question[] };
  readOnly: boolean;
}) {
  const change = useChange("facilitator");
  const navigate = useNavigate();
  const [renameFailed, setRenameFailed] = useState(false);
  const locked = session.ended || readOnly;
  // Questions save on Save/Add; text typed but not sent yet lives in drafts.
  const drafts = useDrafts();
  const prefix = `question:${id}:`;
  const unsavedKeys = () =>
    [...(drafts?.entries() ?? [])]
      .filter(([key, text]) => {
        if (!key.startsWith(prefix)) return false;
        const target = key.slice(prefix.length);
        if (target === "new") return text.trim() !== "";
        const question = session.questions.find((q) => q.id === target);
        return !!question && text.trim() !== question.text;
      })
      .map(([key]) => key);
  const check = useRef(unsavedKeys);
  check.current = unsavedKeys;
  const blocker = useBlocker({
    shouldBlockFn: () => check.current().length > 0,
    enableBeforeUnload: () => check.current().length > 0,
    withResolver: true,
  });
  return (
    <SetupPage
      crumb={session.name}
      title={session.ended ? "Ended retrospective" : "Edit retrospective"}
      actions={
        <span className="setup-header-actions">
          <Link
            className="secondary-button setup-open-board"
            to="/sessions/$sessionId"
            params={{ sessionId: id }}
          >
            <ActionIcon name="board" />
            Open board
          </Link>
          {!readOnly && (
            <fieldset className="title-actions" aria-label="Session actions">
              {!session.ended && (
                <ConfirmAction
                  label="End session"
                  icon="end"
                  title="End this retrospective?"
                  description="Ending is permanent. The session name, questions, answer cards and votes will be frozen, including changes from other open tabs. Participants will also see the themes. You can still tick improvements. You cannot reopen it."
                  disabled={change.isPending}
                  onConfirm={() =>
                    change.mutateAsync({
                      query: endSession,
                      variables: { id },
                      field: "updateRetroSessions",
                    })
                  }
                  afterConfirm={() => document.getElementById("session-title")?.focus()}
                />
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
        </span>
      }
      footer={
        // Everything here saves as you go; this is the way on to the board.
        <button
          type="button"
          className="primary-link"
          aria-label={session.ended ? undefined : "Save and open board"}
          onClick={() => void navigate({ to: "/sessions/$sessionId", params: { sessionId: id } })}
        >
          {session.ended ? "Open board" : "Save"}
        </button>
      }
    >
      {readOnly && <p role="alert">{readFailed} Your draft is kept below.</p>}
      {session.ended && (
        <p className="session-description">
          Ended and permanently read-only. Participants can now see all cards.
        </p>
      )}
      <SetupSection title="Name">
        {(headingId) => (
          <NameInput
            key={session.name}
            labelledBy={headingId}
            value={session.name}
            disabled={locked}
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
        )}
      </SetupSection>
      <SetupSection title="Questions" count={session.questions.length}>
        {() => (
          <QuestionTiles
            draftPrefix={`question:${id}`}
            items={session.questions.map((question) => ({ key: question.id, text: question.text }))}
            locked={locked}
            confirmDelete
            onAdd={(text) =>
              change.mutateAsync({
                query: addQuestion,
                variables: { sessionId: id, text },
                field: "insertRetroQuestions",
              })
            }
            onEdit={(key, text) =>
              change.mutateAsync({
                query: editQuestion,
                variables: { id: key, text },
                field: "updateRetroQuestions",
              })
            }
            onDelete={(key) =>
              change.mutateAsync({
                query: deleteQuestion,
                variables: { id: key },
                field: "deleteRetroQuestions",
              })
            }
          />
        )}
      </SetupSection>
      <Participants sessionId={id} ended={session.ended} />
      {blocker.status === "blocked" && (
        <Confirmation
          title="Leave without saving?"
          description="You have a question you haven't saved yet. If you leave now, it's lost."
          label="Leave"
          danger
          onConfirm={async () => {
            for (const key of unsavedKeys()) drafts?.delete(key);
            blocker.proceed();
          }}
          onClose={(confirmed) => {
            if (!confirmed) blocker.reset();
          }}
        />
      )}
    </SetupPage>
  );
}
