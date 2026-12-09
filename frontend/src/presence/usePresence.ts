import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import type { AppRole } from "../lib/retro-api";
import { type Cursor, type Peer, parseServerMessage } from "./protocol";

const presenceUrl = (questionId: string) => {
  const url = new URL(`/presence/${questionId}`, window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
};

/**
 * Joins the live room for one board. Returns everyone else in it and a
 * `send` for your own pointer. The sign-in token goes inside the connection,
 * never in the URL. Reconnects quietly; when the room is unavailable the
 * board simply works without live cursors.
 */
export function usePresence(questionId: string, role: AppRole, enabled = true) {
  const { store, generation, canQuery } = useAuth();
  const [peers, setPeers] = useState<Map<string, Peer>>(() => new Map());
  const socket = useRef<WebSocket | null>(null);
  const pending = useRef<{ cursor: Cursor | null; drag: string | null } | null>(null);
  const frame = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new sign-in generation is a new identity, so it must reconnect.
  useEffect(() => {
    if (!enabled || !canQuery || typeof WebSocket === "undefined") return;
    let stopped = false;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      const session = store.getSnapshot().session;
      if (stopped || !session) return;
      const ws = new WebSocket(presenceUrl(questionId));
      socket.current = ws;
      ws.addEventListener("open", () => {
        ws.send(
          JSON.stringify({
            type: "join",
            token: session.accessToken,
            role,
            name: session.user?.displayName || session.user?.email || "Someone",
          }),
        );
      });
      ws.addEventListener("message", (event) => {
        const message = parseServerMessage(event.data);
        if (!message) return;
        retry = 0;
        setPeers((current) => {
          const next = new Map(message.type === "welcome" ? [] : current);
          if (message.type === "welcome")
            for (const peer of message.peers) next.set(peer.key, peer);
          else if (message.type === "peer") next.set(message.peer.key, message.peer);
          else next.delete(message.key);
          return next;
        });
      });
      ws.addEventListener("close", (event) => {
        if (socket.current === ws) socket.current = null;
        setPeers(new Map());
        // 4003: no access to this board. Don't keep knocking.
        if (stopped || event.code === 4003) return;
        retry = Math.min(retry + 1, 6);
        timer = setTimeout(connect, event.code === 4000 ? 0 : 500 * 2 ** retry);
      });
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      cancelAnimationFrame(frame.current);
      socket.current?.close(1000, "Leaving");
      socket.current = null;
      setPeers(new Map());
    };
  }, [questionId, role, enabled, canQuery, generation, store]);

  /** Sends at most once per animation frame (about 30 to 60 times a second). */
  const send = useCallback((cursor: Cursor | null, drag: string | null) => {
    if (!socket.current) return;
    pending.current = { cursor, drag };
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const ws = socket.current;
      const next = pending.current;
      pending.current = null;
      if (ws?.readyState === 1 /* open */ && next)
        ws.send(JSON.stringify({ type: "move", ...next }));
    });
  }, []);

  return { peers: [...peers.values()], send };
}
