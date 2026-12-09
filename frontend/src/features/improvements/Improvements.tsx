import { Link } from "@tanstack/react-router";
import { HeaderMenu } from "../../components/HeaderMenu";
import { useRetroQuery } from "../../lib/retro-api";
import { useSessions } from "../sessions/api";
import { useChange } from "../sessions/controls";
import { bringOver, type Improvement, type PreviousResult, previousQuery } from "./api";

// Pieces the wall's improvements tab uses: where a moved item went, the last
// retro's unfinished items, and moving one to another open retro.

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
