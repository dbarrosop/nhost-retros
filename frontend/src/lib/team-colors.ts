import { type UseQueryOptions, useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import { useRetroApi } from "./retro-api";

/** How many avatar colors exist (`--avatar-0` to `--avatar-11` in styles.css). */
export const avatarColors = 12;

type TeamResult = { retroTeam: { id: string }[] };
const teamQuery = `query Team { retroTeam(order_by: {id: asc}) { id } }`;

/** A stable number for any text (FNV-1a), so a person always prefers the same color. */
export function preferredColor(key: string) {
  let hash = 0x811c9dc5;
  for (const char of key) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193);
  return (hash >>> 0) % avatarColors;
}

/** Gives every team member their own color: each takes their preferred one, or
 * the next free one if it is taken. Up to 12 people never share; with more,
 * colors repeat as little as possible. Everyone computes the same map, since
 * it only depends on the team's ids. */
export function assignColors(ids: readonly string[]) {
  const colors = new Map<string, number>();
  const taken = new Map<number, number>();
  for (const id of [...new Set(ids)].sort()) {
    const preferred = preferredColor(id);
    let best = preferred;
    for (let step = 0; step < avatarColors; step++) {
      const slot = (preferred + step) % avatarColors;
      if ((taken.get(slot) ?? 0) < (taken.get(best) ?? 0)) best = slot;
      if (!taken.get(slot)) {
        best = slot;
        break;
      }
    }
    colors.set(id, best);
    taken.set(best, (taken.get(best) ?? 0) + 1);
  }
  return colors;
}

/** The color number for a person (or a name, for someone outside the team). */
export function useTeamColor(key: string) {
  const api = useRetroApi("user");
  // No cache entry at all while signed out or paused, so nothing lingers then.
  const queries: UseQueryOptions<TeamResult>[] = api.enabled
    ? [
        {
          queryKey: [...api.key, "team"],
          queryFn: ({ signal }) => api.request<TeamResult>(teamQuery, {}, signal),
          staleTime: 5 * 60_000,
        },
      ]
    : [];
  const [team] = useQueries({ queries });
  const ids = team?.data?.retroTeam;
  const colors = useMemo(() => assignColors((ids ?? []).map((person) => person.id)), [ids]);
  return colors.get(key) ?? preferredColor(key);
}
