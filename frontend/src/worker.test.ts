import { describe, expect, test, vi } from "vitest";
import worker, { canSeeQuestion, type Env } from "./worker";

const questionId = "acde2000-0000-4000-8000-000000000004";
const userId = "acde3000-0000-4000-8000-000000000001";
const token = (claims: Record<string, unknown>) =>
  `x.${btoa(JSON.stringify({ "https://hasura.io/jwt/claims": claims }))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")}.y`;

test("unmatched non-navigation requests return 404 instead of the SPA shell", async () => {
  const response = await worker.fetch();
  expect(response.status).toBe(404);
  expect(response.headers.get("Content-Type")).not.toContain("text/html");
  expect(await response.text()).toBe("Not Found");
});

describe("live board rooms", () => {
  const room = { fetch: vi.fn(async () => new Response("room")) };
  const env: Env = { BOARD_ROOM: { idFromName: (name) => name, get: () => room } };

  test.each(["/presence/not-a-uuid", `/presence/${questionId}/extra`, "/elsewhere"])(
    "refuses %s",
    async (path) => {
      const response = await worker.fetch(new Request(`https://retro.test${path}`), env);
      expect(response.status).toBe(404);
      expect(room.fetch).not.toHaveBeenCalled();
    },
  );

  test("needs a WebSocket upgrade, then hands over to the question's room", async () => {
    const url = `https://retro.test/presence/${questionId}`;
    expect((await worker.fetch(new Request(url), env)).status).toBe(426);
    const upgrade = new Request(url, { headers: { Upgrade: "websocket" } });
    expect(await (await worker.fetch(upgrade, env)).text()).toBe("room");
  });

  test("lets someone in only when GraphQL shows them the question", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({ data: { retroQuestions: [{ id: questionId }] } }),
    );
    const signedIn = token({ "x-hasura-user-id": userId });
    expect(await canSeeQuestion("https://gql.test", signedIn, "user", questionId, fetcher)).toBe(
      userId,
    );
    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).toMatchObject({
      Authorization: `Bearer ${signedIn}`,
      "x-hasura-role": "user",
    });
    for (const answer of [
      Response.json({ data: { retroQuestions: [] } }),
      Response.json({ errors: [{ message: "invalid token" }] }),
      new Response("down", { status: 503 }),
    ]) {
      const denied = vi.fn(async () => answer);
      expect(
        await canSeeQuestion("https://gql.test", signedIn, "user", questionId, denied),
      ).toBeUndefined();
    }
    const noUser = token({});
    expect(
      await canSeeQuestion("https://gql.test", noUser, "user", questionId, fetcher),
    ).toBeUndefined();
  });
});
