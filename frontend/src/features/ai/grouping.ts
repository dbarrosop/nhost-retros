import { useSyncExternalStore } from "react";

// Which questions the assistant is grouping right now. The board holds its last
// view until the job is done, so empty groups never flash (Rui, 2026-12-14).
const running = new Set<string>();
const listeners = new Set<() => void>();

export function setGrouping(questionId: string, on: boolean) {
  if (on) running.add(questionId);
  else running.delete(questionId);
  for (const listener of listeners) listener();
}

export function useGrouping(questionId: string) {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => running.has(questionId),
  );
}
