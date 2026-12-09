import { useId, useState } from "react";
import { IconButton } from "../../components/IconButton";
import { ParticipantAvatar } from "../../components/ParticipantAvatar";
import { useAuth } from "../../lib/auth";
import { readFailed, useRetroQuery } from "../../lib/retro-api";
import { facilitatingNow } from "../../lib/view";
import {
  addImprovement,
  deleteImprovement,
  editImprovement,
  type Improvement,
  type ImprovementsResult,
  improvementsQuery,
  setDone,
} from "../improvements/api";
import { FromLastRetro, MovedTo, MoveTo } from "../improvements/Improvements";
import { ConfirmAction, useChange } from "../sessions/controls";
import { CardInput } from "./CardInput";
import { WallEmpty } from "./WallEmpty";

type Group = { id: string; name: string; email?: string; items: Improvement[] };
const earlier = "earlier";

/** "What can we do to improve?" as a wall: everyone adds theirs, grouped by person.
 * Facilitators tick them done and move unfinished ones to another retro. */
export function ImprovementsWall({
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
  const me = useAuth().session?.user;
  const facilitator = facilitatingNow(me?.roles);
  const query = useRetroQuery<ImprovementsResult>(
    "user",
    ["improvements", sessionId],
    improvementsQuery,
    { sessionId },
  );
  const add = useChange(facilitator ? "facilitator" : "user");
  const items = query.data?.retroSessions[0]?.improvements ?? [];
  const groups = new Map<string, Group>();
  for (const item of items) {
    const id = item.authorId ?? earlier;
    const group = groups.get(id) ?? {
      id,
      // Items from before everyone could write have no author.
      name: item.author?.displayName || item.author?.email || "Facilitator",
      email: item.author?.email,
      items: [],
    };
    group.items.push(item);
    groups.set(id, group);
  }
  const list = [...groups.values()].sort(
    (a, b) => Number(b.id === me?.id) - Number(a.id === me?.id),
  );
  const locked = readOnly || query.isError || query.isPending;
  // Facilitators keep adding after the end, as the next meeting reviews this one.
  const canAdd = !locked && (!ended || facilitator);
  return (
    <>
      <div
        className="wall-scroll"
        id="wall-panel"
        role="tabpanel"
        aria-labelledby="tab-improvements"
      >
        <h2 className="wall-question">What can we do to improve?</h2>
        {query.isPending && <p role="status">Loading improvements…</p>}
        {query.isError && <p role="alert">{readFailed}</p>}
        {facilitator && !ended && !readOnly && (
          <div className="wall-improvements">
            <FromLastRetro sessionId={sessionId} createdAt={createdAt} />
          </div>
        )}
        {query.isSuccess && list.length === 0 && (
          <WallEmpty
            title={canAdd ? "No improvements yet" : "No improvements"}
            text={
              canAdd
                ? "What could the team do better? Write it below and press Enter."
                : "Nobody added an improvement to this retro."
            }
          />
        )}
        <div className="wall-groups">
          {list.map((group) => {
            const mine = group.id === me?.id;
            return (
              <section
                key={group.id}
                className={`wall-group ${mine ? "mine" : ""}`}
                aria-label={mine ? "Your improvements" : `${group.name}’s improvements`}
              >
                <header className="wall-group-head" title={group.email}>
                  <ParticipantAvatar name={group.name} />
                  <span className="wall-group-name">{mine ? "You" : group.name}</span>
                </header>
                {group.items.map((item) => (
                  <ImprovementCard
                    key={item.id}
                    item={item}
                    sessionId={sessionId}
                    mine={mine}
                    facilitator={facilitator}
                    ended={ended}
                    locked={locked}
                  />
                ))}
              </section>
            );
          })}
        </div>
      </div>
      {canAdd && (
        <div className="wall-composer">
          <CardInput
            label="Add an improvement"
            placeholder="What could we do better? Press Enter to add…"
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
        </div>
      )}
    </>
  );
}

function ImprovementCard({
  item,
  sessionId,
  mine,
  facilitator,
  ended,
  locked,
}: {
  item: Improvement;
  sessionId: string;
  mine: boolean;
  facilitator: boolean;
  ended: boolean;
  locked: boolean;
}) {
  const change = useChange(facilitator ? "facilitator" : "user");
  const tick = useId();
  const [editing, setEditing] = useState(false);
  // Your own while active; facilitators tidy any of them.
  const canChange = !locked && (facilitator || (mine && !ended));
  const moved = !!item.movedToSessionId;
  return (
    <article
      className={`wall-card improvement-card ${item.done ? "done" : ""} ${moved ? "moved" : ""}`}
      aria-label={mine ? "Your improvement" : undefined}
    >
      {editing ? (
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
      ) : (
        <p className="answer-text">{item.text}</p>
      )}
      {!editing && (
        <div className="wall-card-foot">
          {moved ? (
            <MovedTo sessionId={item.movedToSessionId ?? ""} facilitator={facilitator} />
          ) : facilitator && !locked ? (
            <label className="improvement-done" htmlFor={tick}>
              <input
                id={tick}
                type="checkbox"
                checked={item.done}
                disabled={change.isPending}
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
              Done
            </label>
          ) : (
            item.done && <span className="todo-tag">Done</span>
          )}
          <span className="wall-card-actions">
            {facilitator && !locked && !moved && !item.done && (
              <MoveTo item={item} sessionId={sessionId} />
            )}
            {canChange && !moved && (
              <IconButton label="Edit improvement" icon="edit" onClick={() => setEditing(true)} />
            )}
            {canChange && (
              <ConfirmAction
                label={`Delete improvement: ${item.text}`}
                icon="delete"
                danger
                title="Delete this improvement?"
                description="It's removed for everyone. This can't be undone."
                disabled={change.isPending}
                onConfirm={() =>
                  change.mutateAsync({
                    query: deleteImprovement,
                    variables: { id: item.id },
                    field: "deleteRetroImprovements",
                  })
                }
              />
            )}
          </span>
        </div>
      )}
    </article>
  );
}
