import type { CSSProperties } from "react";
import { useTeamColor } from "../lib/team-colors";

/** A person's initials in their own color: the same color for that person on
 * every screen (picked by who they are, not by the name shown). */
export function ParticipantAvatar({ name, userId }: { name: string; userId?: string | null }) {
  const words = name.trim().split(/\s+/);
  const initials = [words[0] ?? "", words.length > 1 ? (words.at(-1) ?? "") : ""]
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
  const tone = useTeamColor(userId ?? name);
  return (
    <span
      className="participant-avatar"
      style={{ "--tone": `var(--avatar-${tone})` } as CSSProperties}
      aria-hidden="true"
    >
      {initials || "?"}
    </span>
  );
}
