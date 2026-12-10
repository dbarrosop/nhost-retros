import { describe, expect, it } from "vitest";
import agents from "../../frontend/src/features/ai/agents.json" with { type: "json" };
import {
  type InsertAgentSessionResponse,
  insertAgentSessionMutation,
} from "../../frontend/src/vendor/nhost-ai/ai/mutations.ts";
import { getAgentSessionQuery } from "../../frontend/src/vendor/nhost-ai/ai/queries.ts";
import { actor, cleanupActor, newGroup } from "./lib/auth.ts";
import { data, gql } from "./lib/retro.ts";
import { connect, guard } from "./lib/target.ts";

const deleteChat = `mutation DeleteRetroChat($id: uuid!) {
  deleteAiAgentSession(id: $id) { id }
}`;

describe("AI chat on the app's GraphQL endpoint", () => {
  it("creates, resumes, and deletes private chats with real user JWTs on both engines", async () => {
    const target = await guard();
    const group = await newGroup(target);
    const owner = await actor(group);
    const other = await actor(group);
    const db = await connect(target);
    let retroId: string | undefined;
    try {
      const configured = await db.query<{ tools_config: unknown }>(
        "SELECT tools_config FROM ai.agents WHERE id = ANY($1::uuid[])",
        [Object.values(agents)],
      );
      expect(configured.rows).toHaveLength(2);
      for (const agent of configured.rows) {
        expect(agent.tools_config).toMatchObject({
          graphql: { require_approval_queries: false, require_approval_mutations: true },
        });
      }
      // Chat permissions require an enrolled participant, even for an empty board.
      const created = await db.query<{ id: string }>(
        "INSERT INTO retro_sessions(name) VALUES('AI chat acceptance') RETURNING id",
      );
      retroId = created.rows[0].id;
      await db.query(
        "INSERT INTO retro_session_participants(session_id,user_id) VALUES($1,$2),($1,$3)",
        [retroId, owner.id, other.id],
      );
      for (const url of [target.endpoints.graphql, target.endpoints.hasura]) {
        const run = (query: string, variables: Record<string, unknown>, who = owner) =>
          gql(target, url, who, "user", query, variables);
        const chat = data(
          await run(insertAgentSessionMutation, { object: { agentID: agents.user } }),
          "insertAiAgentSession",
        ) as InsertAgentSessionResponse["insertAiAgentSession"];
        if (!chat?.id) throw new Error("GraphQL did not return the new chat ID");
        const id = chat.id;

        // Populate history without making any billable AI requests.
        await db.query(
          "INSERT INTO ai.agent_messages(session_id,role,content) VALUES($1,'user','First note'),($1,'assistant','Second note')",
          [id],
        );
        const resume = (who = owner) => run(getAgentSessionQuery, { sessionID: id }, who);
        expect(data(await resume(), "aiAgentSession")).toMatchObject({
          id,
          agentID: agents.user,
          userID: owner.id,
          agentMessages: [
            { role: "user", content: "First note" },
            { role: "assistant", content: "Second note" },
          ],
        });
        expect(data(await resume(other), "aiAgentSession")).toBeNull();
        expect(data(await run(deleteChat, { id }), "deleteAiAgentSession")).toEqual({ id });
        expect(data(await resume(), "aiAgentSession")).toBeNull();
      }
    } finally {
      try {
        if (retroId) await db.query("DELETE FROM retro_sessions WHERE id=$1", [retroId]);
      } finally {
        await db.end();
        await cleanupActor(target, owner.id);
        await cleanupActor(target, other.id);
      }
    }
  });
});
