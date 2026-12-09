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
export const rememberView = (view: View) => {
  try {
    localStorage.setItem(key, view);
  } catch {
    // Private mode or storage off: the switcher just follows the page.
  }
};
/** The list page for the remembered view. */
export const homePath = (facilitator: boolean) =>
  facilitator && rememberedView() === "facilitator" ? "/facilitate" : "/workspace";
/** Facilitator controls show only for a facilitator in the Facilitator view;
 * in the Participant view they see the board as everyone else does. */
export const facilitatingNow = (roles: readonly string[] | undefined) =>
  !!roles?.includes("facilitator") && rememberedView() === "facilitator";
