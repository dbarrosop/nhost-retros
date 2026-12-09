import { useSyncExternalStore } from "react";

export type BoardKind = "wall" | "canvas";
const key = "retro:board";
const listeners = new Set<() => void>();

const read = (): BoardKind => {
  try {
    return localStorage.getItem(key) === "canvas" ? "canvas" : "wall";
  } catch {
    return "wall";
  }
};

/** Which board this browser shows: the new wall (default) or the old canvas. */
export function useBoardKind() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    () => "wall" as const,
  );
}

function setBoardKind(kind: BoardKind) {
  try {
    localStorage.setItem(key, kind);
  } catch {}
  for (const listener of listeners) listener();
}

/** Try both boards side by side until one is picked. */
export function BoardSwitch() {
  const kind = useBoardKind();
  return (
    <fieldset className="view-switch board-switch" aria-label="Board style">
      {(["wall", "canvas"] as const).map((option) => (
        <button
          key={option}
          type="button"
          className="view-switch-option"
          aria-current={kind === option ? "true" : undefined}
          onClick={() => setBoardKind(option)}
        >
          {option === "wall" ? "Wall" : "Canvas"}
        </button>
      ))}
    </fieldset>
  );
}
