import type { ComponentPropsWithRef } from "react";

const paths = {
  edit: "m12 4 4 4M4 16l3.5-1L17 5.5 14.5 3 5 12.5 4 16Z",
  delete: "M3 6h14M7 6V3h6v3M5 6l1 11h8l1-11M8 9v5m4-5v5",
  end: "M5 5h10v10H5Z",
  close: "m6 6 8 8M14 6l-8 8",
  board: "M3 4h14v12H3ZM8 4v12m4-12v12",
  listAdd: "M3 5h10M3 10h10M3 15h6M15.5 12v6M12.5 15h6",
  check: "m4 10.5 4 4 8-9",
  sparkle:
    "M9 2.5 10.6 7 15 8.5l-4.4 1.6L9 14.5l-1.6-4.4L3 8.5 7.4 7ZM15 13l.7 1.8 1.8.7-1.8.7L15 18l-.7-1.8-1.8-.7 1.8-.7Z",
  chat: "M5 4h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H8l-5 3V6a2 2 0 0 1 2-2ZM7 8h6m-6 3h4",
  expand: "M7 3H3v4m10-4h4v4M3 13v4h4m10-4v4h-4",
  restore: "M3 7h4V3m10 4h-4V3M3 13h4v4m10-4h-4v4",
  minimize: "M4 10h12",
  send: "m10 16 0-12m-5 5 5-5 5 5",
  newGroup: "M4 6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2ZM10 7v6m-3-3h6",
  takeOut: "M9 4H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-3M10 10l6-6m-4 0h4v4",
};
export type ActionIconName = keyof typeof paths;

export function ActionIcon({ name }: { name: ActionIconName }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function IconButton({
  label,
  tooltip,
  icon,
  danger = false,
  className = "",
  ...props
}: Omit<ComponentPropsWithRef<"button">, "children" | "aria-label" | "title" | "type"> & {
  label: string;
  /** A short hover text (1 to 4 words) when the label names the item. */
  tooltip?: string;
  icon: ActionIconName;
  danger?: boolean;
}) {
  return (
    <button
      {...props}
      type="button"
      className={`icon-button${danger ? " icon-button-danger" : ""}${className ? ` ${className}` : ""}`}
      data-tooltip={tooltip ?? label}
    >
      <ActionIcon name={icon} />
      <span className="sr-only">{label}</span>
    </button>
  );
}
