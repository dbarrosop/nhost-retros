// Cloudflare serves existing assets and SPA navigations before this worker.
// It handles two things: live board rooms at /presence/<questionId>, and a 404
// for missing scripts, styles and other non-navigation requests (never HTML).
import {
  isUuid,
  maxMessageLength,
  type Peer,
  parseClientMessage,
  type ServerMessage,
} from "./presence/protocol";

// Minimal Cloudflare runtime types, so the worker needs no extra package.
type CfWebSocket = WebSocket & { accept(): void };
declare const WebSocketPair: { new (): { 0: WebSocket; 1: CfWebSocket } };
type DurableObjectStub = { fetch(request: Request): Promise<Response> };
type DurableObjectNamespace = {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStub;
};
export type Env = {
  BOARD_ROOM?: DurableObjectNamespace;
  /** The project's GraphQL endpoint, used to check that a person may see the board. */
  GRAPHQL_URL?: string;
};

const notFound = () => new Response("Not Found", { status: 404 });

export default {
  fetch(request?: Request, env?: Env) {
    if (!request || !env?.BOARD_ROOM) return notFound();
    const [, area, questionId, extra] = new URL(request.url).pathname.split("/");
    if (area !== "presence" || !isUuid(questionId) || extra !== undefined) return notFound();
    if (request.headers.get("Upgrade") !== "websocket")
      return new Response("Expected a WebSocket", { status: 426 });
    const room = env.BOARD_ROOM.get(env.BOARD_ROOM.idFromName(questionId.toLowerCase()));
    return room.fetch(request);
  },
};

/** Reads the user id from a token that GraphQL has already accepted. */
function tokenUserId(token: string) {
  try {
    const payload = token.split(".")[1] ?? "";
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const claims = JSON.parse(json)["https://hasura.io/jwt/claims"];
    const id = claims?.["x-hasura-user-id"];
    return isUuid(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

/** Lets someone in only if GraphQL shows them this question with their token and role. */
export async function canSeeQuestion(
  graphqlUrl: string,
  token: string,
  role: "user" | "facilitator",
  questionId: string,
  fetcher: typeof fetch = fetch,
) {
  try {
    const response = await fetcher(graphqlUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "x-hasura-role": role,
      },
      body: JSON.stringify({
        query: "query BoardAccess($id: uuid!) { retroQuestions(where: {id: {_eq: $id}}) { id } }",
        variables: { id: questionId },
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as {
      data?: { retroQuestions?: { id: string }[] };
      errors?: unknown[];
    };
    if (body.errors?.length || body.data?.retroQuestions?.length !== 1) return undefined;
    return tokenUserId(token);
  } catch {
    return undefined;
  }
}

const joinTimeout = 5_000;
/** Tokens last about 15 minutes; the browser reconnects with a fresh one. */
const connectionLifetime = 14 * 60_000;
const messagesPerSecond = 60;

/** One room per board question. Nothing is stored: rooms live only in memory. */
export class BoardRoom {
  private peers = new Map<WebSocket, Peer>();

  constructor(
    _state: unknown,
    private env: Env,
  ) {}

  private broadcast(message: ServerMessage, except?: WebSocket) {
    const text = JSON.stringify(message);
    for (const socket of this.peers.keys()) {
      if (socket === except) continue;
      try {
        socket.send(text);
      } catch {
        this.peers.delete(socket);
      }
    }
  }

  async fetch(request: Request) {
    const questionId = new URL(request.url).pathname.split("/")[2] ?? "";
    const pair = new WebSocketPair();
    const client = pair[0],
      server = pair[1];
    server.accept();
    let joining = false;
    let window = { start: Date.now(), count: 0 };
    const joinTimer = setTimeout(() => server.close(4001, "Join timeout"), joinTimeout);
    const lifeTimer = setTimeout(() => server.close(4000, "Reconnect"), connectionLifetime);
    const leave = () => {
      clearTimeout(joinTimer);
      clearTimeout(lifeTimer);
      const peer = this.peers.get(server);
      if (peer && this.peers.delete(server)) this.broadcast({ type: "gone", key: peer.key });
    };
    server.addEventListener("close", leave);
    server.addEventListener("error", leave);
    server.addEventListener("message", async (event) => {
      if (typeof event.data !== "string" || event.data.length > maxMessageLength) {
        server.close(1009, "Message too big");
        return;
      }
      const now = Date.now();
      if (now - window.start > 1_000) window = { start: now, count: 0 };
      if (++window.count > messagesPerSecond) return;
      const message = parseClientMessage(event.data);
      if (!message) return;
      const peer = this.peers.get(server);
      if (!peer) {
        if (message.type !== "join" || joining) return;
        joining = true;
        const userId = this.env.GRAPHQL_URL
          ? await canSeeQuestion(this.env.GRAPHQL_URL, message.token, message.role, questionId)
          : undefined;
        if (!userId) {
          server.close(4003, "Not allowed");
          return;
        }
        clearTimeout(joinTimer);
        const joined: Peer = {
          key: crypto.randomUUID(),
          userId,
          name: message.name,
          cursor: null,
          drag: null,
        };
        server.send(
          JSON.stringify({
            type: "welcome",
            key: joined.key,
            peers: [...this.peers.values()],
          } satisfies ServerMessage),
        );
        this.peers.set(server, joined);
        this.broadcast({ type: "peer", peer: joined }, server);
        return;
      }
      if (message.type !== "move") return;
      peer.cursor = message.cursor;
      peer.drag = message.drag;
      this.broadcast({ type: "peer", peer }, server);
    });
    return new Response(null, { status: 101, webSocket: client } as ResponseInit & {
      webSocket: WebSocket;
    });
  }
}
