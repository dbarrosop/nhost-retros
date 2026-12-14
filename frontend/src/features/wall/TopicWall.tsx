import { useEffect, useRef, useState } from "react";
import { ActionIcon, type ActionIconName, IconButton } from "../../components/IconButton";
import { flyToImprovements } from "../../lib/fly";
import { useRetroApi } from "../../lib/retro-api";
import type { SharedAnswer } from "../answers/api";
import { addImprovement } from "../improvements/api";
import { useImprovements } from "../improvements/Improvements";
import { ConfirmAction, useChange } from "../sessions/controls";
import type { TopicsResult, useGroupChanges } from "./groups";
import { WallCard } from "./WallCard";

const dragType = "application/x-retro-answer";
const newGroupValue = "__new";

type Changes = ReturnType<typeof useGroupChanges>;

/** The answers sorted into groups. New answers wait in "Not grouped yet" until
 * the facilitator groups them again or drags them into a group. */
export function TopicWall({
  sessionId,
  answers,
  topics,
  me,
  locked,
  canEdit,
  changes,
}: {
  sessionId: string;
  answers: SharedAnswer[];
  topics: TopicsResult;
  me?: string;
  locked: boolean;
  canEdit: boolean;
  changes: Changes;
}) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const topicOf = new Map(topics.retroAnswerTopics.map((row) => [row.answerId, row.topicId]));
  const waiting = answers.filter((answer) => !topicOf.has(answer.id));
  const inTopic = (id: string) => answers.filter((answer) => topicOf.get(answer.id) === id);
  // Groups stay where they were made, "Other" last: moving a card never
  // reshuffles the columns (Rui, 2026-12-14).
  const ordered = topics.retroTopics
    .map((topic) => ({ topic, items: inTopic(topic.id) }))
    .sort((a, b) => Number(a.topic.name === "Other") - Number(b.topic.name === "Other"));
  // The group a card just landed in flashes its border twice, and scrolls into
  // view if needed, so you can see where it went (Rui, 2026-12-14).
  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flashGroup = (id: string) => {
    clearTimeout(flashTimer.current);
    setFlash(id);
    flashTimer.current = setTimeout(() => setFlash(null), 2500);
  };
  useEffect(() => () => clearTimeout(flashTimer.current), []);
  useEffect(() => {
    if (!flash) return;
    document
      .querySelector(`[data-group="${CSS.escape(flash)}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [flash]);
  const moveTo = (answerId: string, topicId: string) => {
    flashGroup(topicId);
    void changes.move(answerId, topicId).catch(() => {});
  };
  const takeOut = (answerId: string) => {
    if (!topicOf.has(answerId)) return;
    flashGroup("waiting");
    void changes.takeOut(answerId).catch(() => {});
  };
  // While a card is dragged, two drop zones are pinned above the input bar:
  // New group, and Not grouped for a grouped card (Rui, 2026-12-14). A grouped
  // card dropped anywhere else outside a group leaves it too.
  const [outside, setOutside] = useState(false);
  const [drag, setDrag] = useState<{ grouped: boolean } | null>(null);
  const dragged = useRef<string | null>(null);
  const takeOutRef = useRef(takeOut);
  takeOutRef.current = takeOut;
  const grouped = useRef(topicOf);
  grouped.current = topicOf;
  useEffect(() => {
    if (!canEdit) return;
    const inGroup = (event: Event) =>
      event.target instanceof Element && event.target.closest(".topic-group, .drop-zone") !== null;
    const start = (event: DragEvent) => {
      const id = event.dataTransfer?.getData(dragType);
      if (!id) return;
      const isGrouped = grouped.current.has(id);
      dragged.current = isGrouped ? id : null;
      // Shown just after the drag starts: changing the page during dragstart can cancel it.
      setTimeout(() => setDrag({ grouped: isGrouped }));
    };
    const over = (event: DragEvent) => {
      if (!dragged.current) return;
      const free = !inGroup(event);
      setOutside(free);
      if (free) {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      }
    };
    const drop = (event: DragEvent) => {
      const id = dragged.current;
      if (id && !inGroup(event)) {
        event.preventDefault();
        takeOutRef.current(id);
      }
    };
    const end = () => {
      dragged.current = null;
      setOutside(false);
      setDrag(null);
    };
    // A card that lands in a group is replaced on screen, so its own "drag
    // ended" never arrives: every drop (seen first, wherever it lands) ends it.
    // Cleared on the next tick: removing the drop zones now would take them
    // off the page before their own drop handler runs (a real mouse drop
    // updates the page between handlers), and the drop would be lost.
    const landed = () => {
      setTimeout(() => {
        dragged.current = null;
        setOutside(false);
        setDrag(null);
      });
    };
    window.addEventListener("dragstart", start);
    window.addEventListener("dragover", over);
    window.addEventListener("dragenter", over);
    window.addEventListener("drop", drop);
    window.addEventListener("dragend", end);
    window.addEventListener("drop", landed, true);
    return () => {
      window.removeEventListener("drop", landed, true);
      window.removeEventListener("dragstart", start);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragenter", over);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragend", end);
    };
  }, [canEdit]);

  // A new group opens its name for typing as soon as it shows up.
  async function startNewGroup(answerId: string) {
    const id = await changes.newGroup(answerId, "New group").catch(() => undefined);
    if (id) {
      setRenaming(id);
      flashGroup(id);
    }
  }
  const renamingId = renaming;

  const card = (answer: SharedAnswer) => (
    <WallCard
      key={answer.id}
      answer={answer}
      mine={answer.author?.id === me}
      me={me}
      locked={locked}
      showAuthor
      draggable={canEdit}
      extra={
        canEdit && (
          <select
            className="card-move"
            aria-label="Move to group"
            value={topicOf.get(answer.id) ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              if (value === newGroupValue) void startNewGroup(answer.id);
              else if (!value) takeOut(answer.id);
              else if (value) moveTo(answer.id, value);
            }}
          >
            <option value="">{topicOf.has(answer.id) ? "Not grouped" : "Move to…"}</option>
            {topics.retroTopics.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name}
              </option>
            ))}
            <option value={newGroupValue}>New group</option>
          </select>
        )
      }
    />
  );

  return (
    <>
      {changes.error && (
        <p role="alert" className="form-error">
          {changes.error}
        </p>
      )}
      {drag && (
        <div className="drop-zones">
          <DropZone
            label="New group"
            hint="Start a group with this card"
            icon="newGroup"
            onDrop={(answerId) => void startNewGroup(answerId)}
          />
          {drag.grouped && (
            <DropZone
              label="Not grouped"
              hint="Take it out of its group"
              icon="takeOut"
              active={outside}
              onDrop={takeOut}
            />
          )}
        </div>
      )}
      <Masonry
        frozen={drag !== null}
        firstWeight={waiting.length > 0 ? weight(waiting.length) : 0}
        weights={new Map(ordered.map(({ topic, items }) => [topic.id, weight(items.length)]))}
        first={
          waiting.length > 0 && (
            <DropGroup
              label="Not grouped yet"
              group="waiting"
              flash={flash === "waiting"}
              canEdit={canEdit}
              className={outside ? "waiting drop-over" : "waiting"}
              onDrop={takeOut}
            >
              <header className="wall-group-head">
                <span className="wall-group-name">Not grouped yet</span>
              </header>
              {waiting.map(card)}
            </DropGroup>
          )
        }
      >
        {ordered.map(({ topic, items }) => {
          return (
            <DropGroup
              key={topic.id}
              group={topic.id}
              flash={flash === topic.id}
              label={topic.name}
              canEdit={canEdit}
              onDrop={(answerId) => {
                if (topicOf.get(answerId) !== topic.id) moveTo(answerId, topic.id);
              }}
            >
              <header className="wall-group-head">
                {renamingId === topic.id ? (
                  <GroupName
                    initial={topic.name}
                    onDone={async (name) => {
                      setRenaming(null);
                      if (name && name !== topic.name)
                        await changes.rename(topic.id, name).catch(() => {});
                    }}
                  />
                ) : canEdit ? (
                  <button
                    type="button"
                    className="wall-group-name topic-name-button"
                    title="Rename"
                    onClick={() => setRenaming(topic.id)}
                  >
                    {topic.name}
                  </button>
                ) : (
                  <span className="wall-group-name">{topic.name}</span>
                )}
                {canEdit && topic.name !== "Other" && (
                  <SendToImprovements sessionId={sessionId} name={topic.name} />
                )}
                {canEdit && (
                  <ConfirmAction
                    label={`Delete group ${topic.name}`}
                    tooltip="Delete group"
                    icon="delete"
                    danger
                    title="Delete this group?"
                    description="Its answers stay on the board and move to Not grouped yet."
                    onConfirm={() => changes.remove(topic.id)}
                  />
                )}
              </header>
              {items.map(card)}
              {items.length === 0 && <p className="topic-empty">Drag answers here</p>}
            </DropGroup>
          );
        })}
      </Masonry>
    </>
  );
}

/** Roughly how tall a group is, counted in cards (for balancing columns). */
const weight = (cards: number) => 0.6 + Math.max(cards, 0.4);

/** Pinterest-style columns that fill the width: each group goes to the
 * shortest column, the same layout a refresh gives. While a card is being
 * dragged the layout holds still, so nothing moves under the mouse; it settles
 * right after the drop. Not grouped yet sits on top of the first column
 * (Rui, 2026-12-14). */
function Masonry({
  frozen,
  first,
  firstWeight,
  weights,
  children,
}: {
  frozen: boolean;
  first: React.ReactNode;
  firstWeight: number;
  weights: Map<string, number>;
  children: React.ReactElement[];
}) {
  const box = useRef<HTMLElement>(null);
  const [count, setCount] = useState(1);
  const placed = useRef({ count: 0, columns: new Map<string, number>() });
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const column = 19 * rem;
      const gap = 1.25 * rem;
      setCount(Math.max(1, Math.floor((element.clientWidth + gap) / (column + gap))));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const memory = placed.current;
  const keys = children.map((child) => String(child.key));
  // Laid out fresh every time, unless a drag is under way (new groups during a
  // drag still find a column below).
  if (!frozen || memory.count !== count) memory.columns = new Map();
  for (const key of memory.columns.keys()) if (!keys.includes(key)) memory.columns.delete(key);
  memory.count = count;
  const heights = Array.from({ length: count }, (_, index) => (index === 0 ? firstWeight : 0));
  for (const [key, column] of memory.columns)
    heights[column] = (heights[column] ?? 0) + (weights.get(key) ?? 1);
  for (const key of keys) {
    if (memory.columns.has(key)) continue;
    const shortest = heights.indexOf(Math.min(...heights));
    memory.columns.set(key, shortest);
    heights[shortest] = (heights[shortest] ?? 0) + (weights.get(key) ?? 1);
  }
  return (
    <section ref={box} className="wall-groups topic-board" aria-label="Groups">
      {heights.map((_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: columns are positions
        <div key={index} className="topic-column">
          {index === 0 && first}
          {children.filter((child) => memory.columns.get(String(child.key)) === index)}
        </div>
      ))}
    </section>
  );
}

/** A pinned drop target shown while a card is dragged. */
function DropZone({
  label,
  hint,
  icon,
  active = false,
  onDrop,
}: {
  label: string;
  hint: string;
  icon: ActionIconName;
  active?: boolean;
  onDrop: (answerId: string) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <section
      aria-label={label}
      className={`drop-zone${over || active ? " drop-over" : ""}`}
      onDragEnter={(event) => {
        // Accept as soon as the card enters: a quick drop may come before any dragover.
        if (!event.dataTransfer.types.includes(dragType)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(dragType)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        const id = event.dataTransfer.getData(dragType);
        if (!id) return;
        event.preventDefault();
        event.stopPropagation();
        onDrop(id);
      }}
    >
      <svg className="dashed-outline" aria-hidden="true">
        <rect width="100%" height="100%" rx="14" ry="14" />
      </svg>
      <span className="drop-zone-icon">
        <ActionIcon name={icon} />
      </span>
      <strong>{label}</strong>
      <span className="drop-zone-hint">{hint}</span>
    </section>
  );
}

function DropGroup({
  label,
  group,
  flash = false,
  canEdit,
  className = "",
  onDrop,
  children,
}: {
  label: string;
  group?: string;
  flash?: boolean;
  canEdit: boolean;
  className?: string;
  onDrop: (answerId: string) => void;
  children: React.ReactNode;
}) {
  const [over, setOver] = useState(false);
  return (
    <section
      className={`wall-group topic-group ${className} ${over ? "drop-over" : ""} ${flash ? "flash" : ""}`}
      data-group={group}
      aria-label={label}
      onDragEnter={(event) => {
        // Accept as soon as the card enters: a quick drop may come before any dragover.
        if (!canEdit || !event.dataTransfer.types.includes(dragType)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragOver={(event) => {
        if (!canEdit || !event.dataTransfer.types.includes(dragType)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        setOver(false);
        const id = event.dataTransfer.getData(dragType);
        if (!canEdit || !id) return;
        event.preventDefault();
        event.stopPropagation();
        onDrop(id);
      }}
    >
      {/* A drawn outline, as CSS dashes are too short to tell apart (Rui, 2026-12-14). */}
      {/waiting/.test(className) && (
        <svg className="dashed-outline" aria-hidden="true">
          <rect width="100%" height="100%" rx="14" ry="14" />
        </svg>
      )}
      {children}
    </section>
  );
}

function GroupName({ initial, onDone }: { initial: string; onDone: (name: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <input
      className="topic-name-input"
      aria-label="Group name"
      value={value}
      maxLength={60}
      // biome-ignore lint/a11y/noAutofocus: opened by the facilitator's own click
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => onDone(value.replace(/\s+/g, " ").trim())}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setValue(initial);
          onDone(initial);
        }
      }}
    />
  );
}

/** Puts the group's title on this retro's improvements, with a dot flying to
 * the Improvements tab. Shows a tick once it is there. */
function SendToImprovements({ sessionId, name }: { sessionId: string; name: string }) {
  const improvements = useImprovements(sessionId);
  const add = useChange("facilitator");
  const reader = useRetroApi("user");
  const [sent, setSent] = useState(false);
  const already =
    sent ||
    (improvements.data?.retroSessions[0]?.improvements ?? []).some(
      (item) => !item.movedToSessionId && item.text.toLowerCase() === name.toLowerCase(),
    );
  return (
    <IconButton
      label={already ? "In improvements" : "Add to improvements"}
      icon={already ? "check" : "listAdd"}
      className={already ? "send-improvement added" : "send-improvement"}
      disabled={already || add.isPending}
      onClick={(event) => {
        setSent(true);
        flyToImprovements(event.currentTarget);
        void add
          .mutateAsync({
            query: addImprovement,
            variables: { sessionId, text: name },
            field: "insertRetroImprovements",
          })
          .then(() => reader.invalidate())
          .catch(() => setSent(false));
      }}
    />
  );
}
