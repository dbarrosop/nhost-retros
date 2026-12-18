import { useId, useState } from "react";
import { IconButton } from "../../components/IconButton";
import { useAuth } from "../../lib/auth";
import { readFailed } from "../../lib/retro-api";
import { useFacilitating } from "../../lib/view";
import {
  addImprovement,
  deleteImprovement,
  editImprovement,
  type Improvement,
  setDone,
} from "../improvements/api";
import { MovedTo, useImprovements } from "../improvements/Improvements";
import { ConfirmAction, useChange } from "../sessions/controls";
import { CardInput } from "./CardInput";
import { WallBar } from "./WallBar";

/** The retro's improvements as a plain to-do list. The facilitator writes them
 * after reading the groups and ticks them off; everyone else sees the list.
 * Unfinished ones from earlier retros arrive here when the retro is created. */
export function ImprovementsWall({
  sessionId,
  readOnly,
}: {
  sessionId: string;
  readOnly: boolean;
}) {
  const me = useAuth().session?.user;
  const facilitator = useFacilitating(me?.roles);
  const query = useImprovements(sessionId);
  const add = useChange("facilitator");
  const items = query.data?.retroSessions[0]?.improvements ?? [];
  const from = new Map(
    (query.data?.carried ?? []).map((item) => [item.text, item.session?.name ?? ""]),
  );
  // Open first, then done, then the ones a newer retro took over; newest on top.
  const rank = (item: Improvement) => (item.movedToSessionId ? 2 : item.done ? 1 : 0);
  const sorted = [...items].sort(
    (a, b) => rank(a) - rank(b) || (b.createdAt ?? "").localeCompare(a.createdAt ?? ""),
  );
  // This retro's own improvements, then the ones carried from earlier retros,
  // each in its own box (Rui, 2026-12-14).
  const fresh = sorted.filter((item) => !from.get(item.text));
  const earlier = sorted.filter((item) => from.get(item.text));
  const row = (item: Improvement) => (
    <ImprovementRow
      key={item.id}
      item={item}
      from={from.get(item.text)}
      canEdit={canEdit}
      facilitator={facilitator}
    />
  );
  const open = items.filter((item) => !item.movedToSessionId);
  const done = open.filter((item) => item.done).length;
  const locked = readOnly || query.isError || query.isPending;
  // Facilitators keep going after the end, as the next meeting reviews this one.
  const canEdit = facilitator && !locked;
  return (
    <>
      <div
        className="wall-scroll"
        id="wall-panel"
        role="tabpanel"
        aria-labelledby="tab-improvements"
      >
        <div className="todo-board">
          <div className="todo-board-head">
            <h2 className="wall-question">What can we do to improve?</h2>
            {open.length > 0 && (
              <span className="todo-progress">
                {done} of {open.length} done
              </span>
            )}
          </div>
          {query.isPending && <p role="status">Loading improvements…</p>}
          {query.isError && <p role="alert">{readFailed}</p>}
          {query.isSuccess && (
            <section className="todo-section" aria-labelledby="todo-this-retro">
              <h3 id="todo-this-retro" className="todo-section-title">
                This retro
              </h3>
              {fresh.length > 0 ? (
                <ul className="todo-board-list" aria-label="Improvements">
                  {fresh.map(row)}
                </ul>
              ) : (
                <p className="todo-board-list todo-section-empty">
                  {canEdit
                    ? "Nothing here yet. Add what the team will do below."
                    : "Nothing here yet."}
                </p>
              )}
            </section>
          )}
          {earlier.length > 0 && (
            <section className="todo-section" aria-labelledby="todo-earlier">
              <h3 id="todo-earlier" className="todo-section-title">
                From earlier retros
              </h3>
              <ul className="todo-board-list" aria-label="Improvements from earlier retros">
                {earlier.map(row)}
              </ul>
            </section>
          )}
        </div>
      </div>
      {canEdit && (
        <WallBar>
          <CardInput
            label="Add an improvement"
            placeholder="Add an improvement…"
            submit="Add improvement"
            big
            onSend={(text) =>
              add.mutateAsync({
                query: addImprovement,
                variables: { sessionId, text },
                field: "insertRetroImprovements",
              })
            }
          />
        </WallBar>
      )}
    </>
  );
}

function ImprovementRow({
  item,
  from,
  canEdit,
  facilitator,
}: {
  item: Improvement;
  from?: string;
  canEdit: boolean;
  facilitator: boolean;
}) {
  const change = useChange("facilitator");
  const tick = useId();
  const [editing, setEditing] = useState(false);
  // Hidden the moment the delete is confirmed; back with the error if it fails.
  const [gone, setGone] = useState(false);
  const moved = !!item.movedToSessionId;
  return (
    <li className={`todo-row ${item.done ? "done" : ""} ${moved ? "moved" : ""}`} hidden={gone}>
      {/* Only the facilitator gets a tick; others see done items crossed out. */}
      {canEdit && (
        <input
          id={tick}
          type="checkbox"
          checked={item.done}
          disabled={moved || change.isPending}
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
      )}
      {editing ? (
        <div className="todo-row-edit">
          <CardInput
            label="Edit improvement"
            initial={item.text}
            submit="Save"
            autoFocus
            onCancel={() => setEditing(false)}
            onSend={async (text) => {
              await change.mutateAsync({
                query: editImprovement,
                variables: { id: item.id, text },
                field: "updateRetroImprovements",
              });
              setEditing(false);
            }}
          />
        </div>
      ) : (
        <label className="todo-row-text" htmlFor={tick}>
          {item.text}
        </label>
      )}
      {!editing && (from || moved) && (
        <span className="todo-row-tags">
          {from && <span className="todo-tag">From {from}</span>}
          {moved && <MovedTo sessionId={item.movedToSessionId ?? ""} facilitator={facilitator} />}
        </span>
      )}
      {canEdit && !editing && !moved && (
        <span className="todo-row-actions">
          <IconButton label="Edit improvement" icon="edit" onClick={() => setEditing(true)} />
          <ConfirmAction
            label={`Delete improvement: ${item.text}`}
            tooltip="Delete"
            icon="delete"
            danger
            title="Delete this improvement?"
            description="It's removed for everyone. This can't be undone."
            disabled={change.isPending}
            onConfirm={async () => {
              setGone(true);
              try {
                await change.mutateAsync({
                  query: deleteImprovement,
                  variables: { id: item.id },
                  field: "deleteRetroImprovements",
                });
              } catch (error) {
                setGone(false);
                throw error;
              }
            }}
          />
        </span>
      )}
    </li>
  );
}
