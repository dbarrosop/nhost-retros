import { type RefObject, useEffect, useRef } from "react";
import { ParticipantAvatar } from "../components/ParticipantAvatar";
import { personTone } from "../features/board/AnswerCard";
import type { Cursor, Peer } from "./protocol";

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Describes the pointer relative to what is under it, so it lands on the same card for everyone. */
export function cursorAt(root: HTMLElement, x: number, y: number): Cursor | null {
  const box = root.getBoundingClientRect();
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
  let anchor: HTMLElement = root;
  let cursor: Cursor = { k: "canvas", x: 0, y: 0 };
  for (const element of document.elementsFromPoint?.(x, y) ?? []) {
    if (!(element instanceof HTMLElement) || !root.contains(element)) continue;
    const card = element.closest<HTMLElement>("[data-answer-id]");
    if (card && root.contains(card)) {
      anchor = card;
      cursor = { k: "card", id: card.dataset.answerId, x: 0, y: 0 };
      break;
    }
    const topic = element.closest<HTMLElement>("[data-topic-id]");
    if (topic && root.contains(topic)) {
      anchor = topic;
      cursor = { k: "topic", id: topic.dataset.topicId, x: 0, y: 0 };
      break;
    }
  }
  const rect = anchor.getBoundingClientRect();
  cursor.x = clamp((x - rect.left) / (rect.width || 1));
  cursor.y = clamp((y - rect.top) / (rect.height || 1));
  return cursor;
}

/** Follows your pointer over the board and sends it, with the card you're dragging. */
export function useTrackPointer(
  root: RefObject<HTMLElement | null>,
  dragging: string | null,
  send: (cursor: Cursor | null, drag: string | null) => void,
) {
  const last = useRef<{ x: number; y: number } | null>(null);
  const drag = useRef(dragging);
  drag.current = dragging;
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!root.current) return;
      last.current = { x: event.clientX, y: event.clientY };
      send(cursorAt(root.current, event.clientX, event.clientY), drag.current);
    };
    const leave = () => {
      last.current = null;
      send(null, drag.current);
    };
    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, [root, send]);
  // Starting or ending a drag is news even if the pointer stood still.
  useEffect(() => {
    const point = last.current;
    if (root.current && point) send(cursorAt(root.current, point.x, point.y), dragging);
  }, [dragging, root, send]);
}

function place(root: HTMLElement, cursor: Cursor) {
  const anchor =
    cursor.k === "card"
      ? root.querySelector<HTMLElement>(`[data-answer-id="${cursor.id}"]`)
      : cursor.k === "topic"
        ? root.querySelector<HTMLElement>(`[data-topic-id="${cursor.id}"]`)
        : root;
  if (!anchor) return null;
  const box = root.getBoundingClientRect();
  const rect = anchor.getBoundingClientRect();
  return {
    left: rect.left - box.left + cursor.x * rect.width,
    top: rect.top - box.top + cursor.y * rect.height,
  };
}

const firstName = (name: string) => name.split(/[\s@]/)[0] || name;

/** Other people's pointers on the board, in their sticky note color. Decorative: hidden from screen readers. */
export function LiveCursors({
  peers,
  root,
  cardNumber,
}: {
  peers: Peer[];
  root: HTMLElement | null;
  cardNumber: (answerId: string) => number;
}) {
  if (!root) return null;
  return (
    <div className="live-cursors" aria-hidden="true">
      {peers.map((peer) => {
        const spot = peer.cursor && place(root, peer.cursor);
        if (!spot) return null;
        const holding = peer.drag ? cardNumber(peer.drag) : 0;
        return (
          <div
            key={peer.key}
            className={`live-cursor ${personTone(peer.userId)}`}
            style={{ transform: `translate(${spot.left}px, ${spot.top}px)` }}
          >
            <svg width="16" height="18" viewBox="0 0 16 18" focusable="false" aria-hidden="true">
              <path d="M1 1l13 7.2-6 1.4-3 6.4z" />
            </svg>
            <span className="live-cursor-label">
              {firstName(peer.name)}
              {holding > 0 && ` · moving ${String(holding).padStart(2, "0")}`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Who else is on this board right now. */
export function PresenceStrip({ peers }: { peers: Peer[] }) {
  const people = [...new Map(peers.map((peer) => [peer.userId, peer])).values()];
  if (people.length === 0) return null;
  const names = people.map((peer) => peer.name).join(", ");
  return (
    <div className="board-presence">
      <span className="small-label">Here now</span>
      <ul className="board-presence-list" aria-label={`Here now: ${names}`}>
        {people.map((peer) => (
          <li key={peer.userId} className={personTone(peer.userId)} title={peer.name}>
            <ParticipantAvatar name={peer.name} />
          </li>
        ))}
      </ul>
    </div>
  );
}
