import { expect, test } from "vitest";
import { cleanName, parseClientMessage, parseServerMessage } from "./protocol";

const id = "acde2000-0000-4000-8000-000000000004";

test("accepts well formed pointer moves and drops anything else", () => {
  const move = { type: "move", cursor: { k: "card", id, x: 0.5, y: 0.25 }, drag: id };
  expect(parseClientMessage(JSON.stringify(move))).toEqual(move);
  expect(
    parseClientMessage(
      JSON.stringify({ type: "move", cursor: { k: "topic", id: "ungrouped", x: 0, y: 1 } }),
    ),
  ).toEqual({ type: "move", cursor: { k: "topic", id: "ungrouped", x: 0, y: 1 }, drag: null });
  for (const bad of [
    "not json",
    JSON.stringify([]),
    JSON.stringify({ type: "move", cursor: { k: "card", id: "x", x: 0, y: 0 } }),
    JSON.stringify({ type: "move", cursor: { k: "canvas", x: 2, y: 0 } }),
    JSON.stringify({ type: "move", cursor: null, drag: "not-a-card" }),
    JSON.stringify({ type: "join", token: "", role: "user" }),
    JSON.stringify({ type: "join", token: "t", role: "admin" }),
    "x".repeat(5000),
  ])
    expect(parseClientMessage(bad)).toBeUndefined();
});

test("keeps names short and printable", () => {
  expect(cleanName("  Avery\u0000 Morgan  ")).toBe("Avery Morgan");
  expect(cleanName("x".repeat(80))).toHaveLength(40);
  expect(cleanName(42)).toBe("Someone");
});

test("reads room messages and rejects malformed peers", () => {
  const peer = {
    key: id,
    userId: id,
    name: "Mei",
    cursor: { k: "canvas", x: 0.1, y: 0.2 },
    drag: null,
  };
  expect(parseServerMessage(JSON.stringify({ type: "peer", peer }))).toEqual({
    type: "peer",
    peer,
  });
  expect(parseServerMessage(JSON.stringify({ type: "welcome", key: id, peers: [peer] }))).toEqual({
    type: "welcome",
    key: id,
    peers: [peer],
  });
  expect(
    parseServerMessage(JSON.stringify({ type: "peer", peer: { ...peer, userId: "nope" } })),
  ).toBeUndefined();
  expect(parseServerMessage(JSON.stringify({ type: "gone", key: id }))).toEqual({
    type: "gone",
    key: id,
  });
});
