import { describe, expect, it } from "vitest";
import { assignColors, avatarColors, preferredColor } from "./team-colors";

const ids = (count: number) =>
  Array.from(
    { length: count },
    (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  );

describe("team avatar colors", () => {
  it("gives up to 12 people a color each, never shared", () => {
    for (const size of [2, 9, avatarColors]) {
      const colors = assignColors(ids(size));
      expect(new Set(colors.values()).size).toBe(size);
    }
  });

  it("is the same whatever order the team comes in", () => {
    const team = ids(9);
    expect([...assignColors([...team].reverse())].sort()).toEqual([...assignColors(team)].sort());
  });

  it("spreads larger teams evenly", () => {
    const counts = new Map<number, number>();
    for (const color of assignColors(ids(30)).values())
      counts.set(color, (counts.get(color) ?? 0) + 1);
    expect(Math.max(...counts.values()) - Math.min(...counts.values())).toBeLessThanOrEqual(1);
  });

  it("keeps a stable color for someone outside the team", () => {
    expect(preferredColor("Guest")).toBe(preferredColor("Guest"));
    expect(preferredColor("Guest")).toBeLessThan(avatarColors);
  });
});
