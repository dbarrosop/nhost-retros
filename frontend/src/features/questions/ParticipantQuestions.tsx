import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAuth } from "../../lib/auth";
import { homePath } from "../../lib/view";
import { Answers } from "../answers/Answers";
import { Improvements } from "../improvements/Improvements";
import type { Question } from "../sessions/api";
import { BoardSwitch } from "../wall/BoardSwitch";

type View = { x: number; y: number; scale: number };
const minScale = 0.1;
const maxScale = 3;
const margin = 48;
const clamp = (value: number) => Math.min(maxScale, Math.max(minScale, value));
const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
const interactive =
  "textarea, input, button, a, select, summary, label, [role='dialog'], .card-identity, .card-votes";
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && !!target.closest("textarea, input, select, [contenteditable]");

/** The whole retro on one zoomable board: a section per question, a card per person. */
export function ParticipantQuestions({
  sessionId,
  name,
  createdAt,
  questions,
  ended,
  readOnly,
}: {
  sessionId: string;
  name: string;
  createdAt: string;
  questions: Question[];
  ended: boolean;
  readOnly: boolean;
}) {
  const facilitator = !!useAuth().session?.user?.roles.includes("facilitator");
  const viewport = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [view, setView] = useState<View>({ x: margin, y: margin, scale: 1 });
  const current = useRef(view);
  current.current = view;
  const moved = useRef(false);

  // The board fills the screen below the app header.
  useLayoutEffect(() => {
    const measure = () =>
      setTop(document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0);
    measure();
    window.addEventListener("resize", measure);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("resize", measure);
      document.body.style.overflow = overflow;
    };
  }, []);

  const fit = useCallback(() => {
    const box = viewport.current;
    const content = world.current;
    if (!box || !content) return;
    const width = content.offsetWidth;
    const height = content.offsetHeight;
    const scale = Math.min(
      1,
      clamp(
        Math.min((box.clientWidth - margin * 2) / width, (box.clientHeight - margin * 2) / height),
      ),
    );
    setView({
      scale,
      x: (box.clientWidth - width * scale) / 2,
      y: Math.max(margin, (box.clientHeight - height * scale) / 2),
    });
  }, []);

  // Fit everything in view until the person moves the board themselves.
  useLayoutEffect(() => {
    const content = world.current;
    if (!content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (!moved.current) fit();
    });
    observer.observe(content);
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, [fit]);

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    const box = viewport.current;
    if (!box) return;
    moved.current = true;
    const x0 = cx ?? box.clientWidth / 2;
    const y0 = cy ?? box.clientHeight / 2;
    setView((v) => {
      const scale = clamp(v.scale * factor);
      return {
        scale,
        x: x0 - (x0 - v.x) * (scale / v.scale),
        y: y0 - (y0 - v.y) * (scale / v.scale),
      };
    });
  }, []);

  // Trackpad and wheel: scroll pans, pinch or Ctrl/Cmd + scroll zooms at the pointer.
  // Listening on the whole board (floating controls included) keeps the browser
  // from zooming the page when the pointer is over the title or zoom buttons.
  const board = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const area = board.current;
    const box = viewport.current;
    if (!area || !box) return;
    // One gesture keeps one meaning: a scroll that keeps gliding after you let go
    // of Cmd/Ctrl stays a zoom, and pressing Cmd/Ctrl mid-glide doesn't start one.
    let gesture: { zoom: boolean; at: number } | null = null;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const now = event.timeStamp;
      if (!gesture || now - gesture.at > 150)
        gesture = { zoom: event.ctrlKey || event.metaKey, at: now };
      gesture.at = now;
      const rect = box.getBoundingClientRect();
      const lines = event.deltaMode === 1 ? 16 : 1;
      if (gesture.zoom) {
        // Capped per event: a mouse notch is a step, a pinch stays smooth.
        const delta = Math.max(-25, Math.min(25, event.deltaY * lines));
        zoomAt(Math.exp(-delta * 0.01), event.clientX - rect.left, event.clientY - rect.top);
      } else {
        moved.current = true;
        setView((v) => ({
          ...v,
          x: v.x - event.deltaX * lines,
          y: v.y - event.deltaY * lines,
        }));
      }
    };
    area.addEventListener("wheel", wheel, { passive: false });
    return () => area.removeEventListener("wheel", wheel);
  }, [zoomAt]);

  // Keyboard, as in FigJam: + and - zoom, Shift+1 fits everything.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (typing(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "+" || event.key === "=") zoomAt(1.25);
      else if (event.key === "-") zoomAt(0.8);
      else if (event.shiftKey && event.code === "Digit1") {
        moved.current = false;
        fit();
      } else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [fit, zoomAt]);

  // Drag anywhere that isn't a control to pan.
  const drag = useRef<{ id: number; x: number; y: number; started: boolean } | null>(null);
  const [panning, setPanning] = useState(false);

  // Tabbing to a card off screen brings it into view.
  useEffect(() => {
    const content = world.current;
    if (!content) return;
    function reveal(event: FocusEvent) {
      const box = viewport.current?.getBoundingClientRect();
      const target = (event.target as HTMLElement).getBoundingClientRect();
      if (!box) return;
      const dx =
        target.left < box.left + margin
          ? box.left + margin - target.left
          : target.right > box.right - margin
            ? box.right - margin - target.right
            : 0;
      const dy =
        target.top < box.top + margin
          ? box.top + margin - target.top
          : target.bottom > box.bottom - margin
            ? box.bottom - margin - target.bottom
            : 0;
      if (dx || dy) {
        moved.current = true;
        setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
      }
    }
    content.addEventListener("focusin", reveal);
    return () => content.removeEventListener("focusin", reveal);
  }, []);

  return (
    <div ref={board} className="retro-canvas" style={{ top }}>
      <div
        ref={viewport}
        className={`retro-canvas-viewport ${panning ? "panning" : ""}`}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          // Controls keep their own behavior; everything else, cards included, can pan.
          if ((event.target as HTMLElement).closest(interactive)) return;
          drag.current = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            started: false,
          };
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start || start.id !== event.pointerId) return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (!start.started) {
            // A small threshold keeps clicks and double-click word selection working.
            if (Math.hypot(dx, dy) < 4) return;
            start.started = true;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            window.getSelection()?.removeAllRanges();
            setPanning(true);
          }
          drag.current = { ...start, x: event.clientX, y: event.clientY };
          moved.current = true;
          setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
        }}
        onPointerUp={(event) => {
          const start = drag.current;
          drag.current = null;
          setPanning(false);
          if (start && !start.started)
            // A plain click anywhere on your own card puts the cursor in it.
            (event.target as HTMLElement)
              .closest(".shared-card.mine")
              ?.querySelector("textarea")
              ?.focus();
        }}
        onPointerCancel={() => {
          drag.current = null;
          setPanning(false);
        }}
        style={{
          backgroundSize: `${24 * view.scale}px ${24 * view.scale}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
      >
        <div
          ref={world}
          className="retro-canvas-world"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
        >
          {questions.length === 0 ? (
            <section className="board-section empty" aria-labelledby="questions-title">
              <h2 id="questions-title">No questions yet</h2>
              <p className="field-hint">
                {ended
                  ? "No questions were added to this session."
                  : "Your facilitator hasn’t added any questions yet."}
              </p>
            </section>
          ) : (
            questions.map((question, index) => (
              <section
                key={question.id}
                className="board-section"
                aria-labelledby={`question-${question.id}`}
              >
                <header className="board-section-header">
                  <p className="board-section-number">Question {index + 1}</p>
                  <h2 id={`question-${question.id}`}>{question.text}</h2>
                  {ended && (
                    <Link
                      className="quiet-link"
                      to="/sessions/$sessionId/questions/$questionId"
                      params={{ sessionId, questionId: question.id }}
                    >
                      Themes →
                    </Link>
                  )}
                </header>
                <Answers
                  questionId={question.id}
                  number={index + 1}
                  ended={ended}
                  readOnly={readOnly}
                />
              </section>
            ))
          )}
          {questions.length > 0 && (
            <Improvements
              sessionId={sessionId}
              createdAt={createdAt}
              ended={ended}
              readOnly={readOnly}
            />
          )}
        </div>
      </div>
      <div className="canvas-title">
        <Link className="canvas-back" to={homePath(facilitator)} aria-label="All retrospectives">
          ←
        </Link>
        <h1 id="session-title" tabIndex={-1}>
          {name}
        </h1>
        <span className={`session-status ${ended ? "ended" : ""}`}>
          {ended ? "Ended" : "Active"}
        </span>
        {facilitator && (
          <Link className="canvas-edit" to="/facilitate/$sessionId" params={{ sessionId }}>
            Edit questions
          </Link>
        )}
        <BoardSwitch />
      </div>
      <div className="canvas-corner">
        <p className="canvas-hints">
          <span>
            <kbd>{mac ? "⌘" : "Ctrl"}</kbd> + scroll to zoom
          </span>
          <span>Drag to move</span>
          <span>
            <kbd>⇧</kbd> <kbd>1</kbd> fit all
          </span>
        </p>
        <fieldset className="canvas-zoom" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomAt(0.8)}>
            −
          </button>
          <button
            type="button"
            className="canvas-zoom-level"
            title="Fit all"
            onClick={() => {
              moved.current = false;
              fit();
            }}
          >
            {Math.round(view.scale * 100)}%
          </button>
          <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomAt(1.25)}>
            +
          </button>
        </fieldset>
      </div>
    </div>
  );
}
