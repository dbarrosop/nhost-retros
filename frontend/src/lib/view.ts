import { useSyncExternalStore } from "react";

/** The view (participant or facilitator) someone last picked, so pages both
 * views share, like a retro's board, don't flip the switcher back. */
export type View = "participant" | "facilitator";
const key = "retro:view";
export const rememberedView = (): View => {
  try {
    return localStorage.getItem(key) === "facilitator" ? "facilitator" : "participant";
  } catch {
    return "participant";
  }
};
const listeners = new Set<() => void>();
export const rememberView = (view: View) => {
  try {
    localStorage.setItem(key, view);
  } catch {
    // Private mode or storage off: the switcher just follows the page.
  }
  for (const listener of listeners) listener();
};
/** The remembered view, re-rendering when the switcher changes it in place. */
export const useView = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    rememberedView,
    () => "participant" as View,
  );
/** The list page for the remembered view. */
export const homePath = (facilitator: boolean) =>
  facilitator && rememberedView() === "facilitator" ? "/facilitate" : "/workspace";
/** Facilitator controls show only for a facilitator in the Facilitator view;
 * in the Participant view they see the board as everyone else does. */
export const useFacilitating = (roles: readonly string[] | undefined) => {
  const view = useView();
  return !!roles?.includes("facilitator") && view === "facilitator";
};
