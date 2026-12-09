// Live board presence: the messages a browser and the board room exchange.
// Only pointer positions travel here, never card text. Every message is
// checked on arrival, so neither side trusts the other's shape.

export type Anchor = "card" | "topic" | "canvas";
/** Where a pointer is: relative to a card, a theme area or the whole canvas, as 0..1 fractions. */
export type Cursor = { k: Anchor; id?: string; x: number; y: number };
export type Peer = {
  /** One connection: the same person in two tabs is two peers. */
  key: string;
  userId: string;
  name: string;
  cursor: Cursor | null;
  /** The card this peer is dragging, if any. */
  drag: string | null;
};

export type ClientMessage =
  | { type: "join"; token: string; role: "user" | "facilitator"; name: string }
  | { type: "move"; cursor: Cursor | null; drag: string | null };

export type ServerMessage =
  | { type: "welcome"; key: string; peers: Peer[] }
  | { type: "peer"; peer: Peer }
  | { type: "gone"; key: string };

export const maxMessageLength = 4096;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const anchorId = (value: unknown) =>
  typeof value === "string" && (uuid.test(value) || value === "ungrouped");
const fraction = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && uuid.test(value);

/** Display names are cosmetic labels; keep them short and printable. */
export function cleanName(value: unknown) {
  if (typeof value !== "string") return "Someone";
  const name = value
    .replace(/[\p{C}]/gu, "")
    .trim()
    .slice(0, 40);
  return name || "Someone";
}

export function parseCursor(value: unknown): Cursor | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== "object") return undefined;
  const { k, id, x, y } = value as Record<string, unknown>;
  if (!fraction(x) || !fraction(y)) return undefined;
  if (k === "canvas") return { k, x: x as number, y: y as number };
  if ((k === "card" || k === "topic") && anchorId(id))
    return { k, id: id as string, x: x as number, y: y as number };
  return undefined;
}

function json(raw: unknown): Record<string, unknown> | undefined {
  if (typeof raw !== "string" || raw.length > maxMessageLength) return undefined;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function parseClientMessage(raw: unknown): ClientMessage | undefined {
  const message = json(raw);
  if (!message) return undefined;
  if (message.type === "join") {
    const { token, role, name } = message;
    if (typeof token !== "string" || !token || token.length > 3000) return undefined;
    if (role !== "user" && role !== "facilitator") return undefined;
    return { type: "join", token, role, name: cleanName(name) };
  }
  if (message.type === "move") {
    const cursor = parseCursor(message.cursor);
    if (cursor === undefined) return undefined;
    const drag = message.drag ?? null;
    if (drag !== null && !isUuid(drag)) return undefined;
    return { type: "move", cursor, drag };
  }
  return undefined;
}

function parsePeer(value: unknown): Peer | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { key, userId, name, cursor, drag } = value as Record<string, unknown>;
  const parsed = parseCursor(cursor ?? null);
  if (!isUuid(key) || !isUuid(userId) || parsed === undefined) return undefined;
  if (drag != null && !isUuid(drag)) return undefined;
  return { key, userId, name: cleanName(name), cursor: parsed, drag: (drag as string) ?? null };
}

export function parseServerMessage(raw: unknown): ServerMessage | undefined {
  const message = json(raw);
  if (!message) return undefined;
  if (message.type === "welcome" && isUuid(message.key) && Array.isArray(message.peers)) {
    const peers = message.peers.map(parsePeer);
    return peers.every(Boolean)
      ? { type: "welcome", key: message.key, peers: peers as Peer[] }
      : undefined;
  }
  if (message.type === "peer") {
    const peer = parsePeer(message.peer);
    return peer ? { type: "peer", peer } : undefined;
  }
  if (message.type === "gone" && isUuid(message.key)) return { type: "gone", key: message.key };
  return undefined;
}
