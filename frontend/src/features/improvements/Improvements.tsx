import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { HeaderMenu } from "../../components/HeaderMenu";
import { IconButton } from "../../components/IconButton";
import { useAuth } from "../../lib/auth";
import { readFailed, useRetroQuery } from "../../lib/retro-api";
import { useSessions } from "../sessions/api";
import { TextForm, useChange } from "../sessions/controls";
import {
  addImprovement,
  bringOver,
  deleteImprovement,
  type Improvement,
  type ImprovementsResult,
  improvementsQuery,
  type PreviousResult,
  previousQuery,
  setDone,
} from "./api";

/** The board's last group: a to-do list only facilitators write and tick. */
export function Improvements({
  sessionId,
  createdAt,
  ended,
  readOnly,
}: {
  sessionId: string;
  createdAt: string;
  ended: boolean;
  readOnly: boolean;
}) {
  const { session } = useAuth();
  const facilitator = !!session?.user?.roles.includes("facilitator");
  const heading = useId();
  const query = useRetroQuery<ImprovementsResult>(
    "user",
    ["improvements", sessionId],
    improvementsQuery,
    { sessionId },
  );
  const change = useChange("facilitator");
  const items = query.data?.retroSessions[0]?.improvements ?? [];
  const locked = !facilitator || readOnly || query.isError;
  return (
    <section className="board-section improvements" aria-labelledby={heading}>
      <header className="board-section-header">
        <p className="board-section-number">Improvements</p>
        <h2 id={heading}>What can we do to improve?</h2>
      </header>
      {query.isError && <p role="alert">{readFailed}</p>}
      {items.length > 0 && (
        <ul className="todo-list" aria-label="Improvements">
          {items.map((item) => (
            <TodoItem
              key={item.id}
              item={item}
              locked={locked}
              canMove={facilitator && !readOnly}
              sessionId={sessionId}
            />
          ))}
        </ul>
      )}
      {query.isSuccess && items.length === 0 && (
        <p className="field-hint">
          {facilitator ? "Nothing yet." : "The facilitator adds improvements here."}
        </p>
      )}
      {facilitator && !readOnly && (
        <TextForm
          draftKey={`new-improvement:${sessionId}`}
          label="Add an improvement"
          inline
          maximum={500}
          submit="Add"
          disabled={query.isError}
          onSave={(text) =>
            change.mutateAsync({
              query: addImprovement,
              variables: { sessionId, text },
              field: "insertRetroImprovements",
            })
          }
        />
      )}
      {facilitator && !ended && !readOnly && (
        <FromLastRetro sessionId={sessionId} createdAt={createdAt} />
      )}
    </section>
  );
}

function TodoItem({
  item,
  locked,
  canMove,
  sessionId,
}: {
  item: Improvement;
  locked: boolean;
  canMove: boolean;
  sessionId: string;
}) {
  const change = useChange("facilitator");
  const id = useId();
  // A moved item lives on in the other retro; here it is only a pointer to it.
  if (item.movedToSessionId)
    return (
      <li className="todo-item moved">
        <span className="todo-moved-mark" aria-hidden="true">
          →
        </span>
        <span className="todo-text">{item.text}</span>
        <MovedTo sessionId={item.movedToSessionId} facilitator={canMove} />
        {!locked && (
          <IconButton
            label={`Delete improvement: ${item.text}`}
            icon="delete"
            disabled={change.isPending}
            onClick={() =>
              void change
                .mutateAsync({
                  query: deleteImprovement,
                  variables: { id: item.id },
                  field: "deleteRetroImprovements",
                })
                .catch(() => {})
            }
          />
        )}
      </li>
    );
  return (
    <li className={`todo-item ${item.done ? "done" : ""}`}>
      <input
        id={id}
        type="checkbox"
        checked={item.done}
        disabled={locked || change.isPending}
        onChange={(event) =>
          void change
            .mutateAsync({
              query: setDone,
              variables: { id: item.id, done: event.target.checked },
              field: "updateRetroImprovements",
            })
            .catch(() => {})
        }
      />
      <label htmlFor={id}>{item.text}</label>
      {canMove && !item.done && <MoveTo item={item} sessionId={sessionId} />}
      {!locked && (
        <IconButton
          label={`Delete improvement: ${item.text}`}
          icon="delete"
          disabled={change.isPending}
          onClick={() =>
            void change
              .mutateAsync({
                query: deleteImprovement,
                variables: { id: item.id },
                field: "deleteRetroImprovements",
              })
              .catch(() => {})
          }
        />
      )}
    </li>
  );
}

/** "Moved to <retro>", linking there when you can open it. */
export function MovedTo({ sessionId, facilitator }: { sessionId: string; facilitator: boolean }) {
  const sessions = useSessions(facilitator ? "facilitator" : "user");
  const target = sessions.data?.retroSessions.find((retro) => retro.id === sessionId);
  return (
    <span className="todo-tag">
      Moved to{" "}
      {target ? (
        <Link to="/sessions/$sessionId" params={{ sessionId }}>
          {target.name}
        </Link>
      ) : (
        "another retro"
      )}
    </span>
  );
}

/** Unfinished items from the previous retro, one click to bring each here. */
export function FromLastRetro({ sessionId, createdAt }: { sessionId: string; createdAt: string }) {
  const query = useRetroQuery<PreviousResult>(
    "facilitator",
    ["previous-improvements", sessionId],
    previousQuery,
    { sessionId, before: createdAt },
  );
  const change = useChange("facilitator");
  const previous = query.data?.retroSessions[0];
  if (!previous?.improvements?.length) return null;
  return (
    <div className="from-last-retro">
      <p className="small-label">Not done in {previous.name}</p>
      <ul className="todo-list">
        {previous.improvements.map((item) => (
          <li key={item.id} className="todo-item carried">
            <span className="todo-text">{item.text}</span>
            <button
              type="button"
              className="secondary-button"
              disabled={change.isPending}
              onClick={() =>
                void change
                  .mutateAsync({
                    query: bringOver,
                    variables: { id: item.id, sessionId, text: item.text },
                    field: "insertRetroImprovements",
                  })
                  .catch(() => {})
              }
            >
              Bring over
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Send an unfinished item to another open retro: it is copied there, marked Moved here. */
export function MoveTo({ item, sessionId }: { item: Improvement; sessionId: string }) {
  const sessions = useSessions("facilitator");
  const change = useChange("facilitator");
  const targets =
    sessions.data?.retroSessions.filter((retro) => !retro.ended && retro.id !== sessionId) ?? [];
  return (
    <HeaderMenu
      className="move-improvement"
      summary="Move to…"
      summaryProps={{ "aria-label": `Move to another retro: ${item.text}` }}
    >
      {(close) => (
        <div className="popup-panel move-improvement-panel">
          <p className="small-label popup-label">Move to</p>
          {targets.length === 0 ? (
            <p className="field-hint popup-label">No open retro. Create one first.</p>
          ) : (
            <ul className="move-improvement-options" aria-label="Open retros">
              {targets.map((retro) => (
                <li key={retro.id}>
                  <button
                    type="button"
                    className="popup-item"
                    disabled={change.isPending}
                    onClick={() => {
                      close();
                      void change
                        .mutateAsync({
                          query: bringOver,
                          variables: { id: item.id, sessionId: retro.id, text: item.text },
                          field: "insertRetroImprovements",
                        })
                        .catch(() => {});
                    }}
                  >
                    {retro.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </HeaderMenu>
  );
}
