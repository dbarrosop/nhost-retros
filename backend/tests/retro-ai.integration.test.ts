import { describe, expect, it } from "vitest";
import agents from "../../frontend/src/features/ai/agents.json" with { type: "json" };
import { setFacilitator } from "../scripts/facilitator.ts";
import { type Actor, actor, cleanupActor, newGroup } from "./lib/auth.ts";
import { data, gql } from "./lib/retro.ts";
import { connect, guard } from "./lib/target.ts";

// Exercise the SDK's GraphQL contract directly with both engines and real JWTs.
const insertChat = `mutation InsertChat($object: aiAgentSessions_insert_input!) {
  insertAiAgentSession(object: $object) { id }
}`;
const getChat = `query GetChat($sessionID: uuid!) {
  aiAgentSession(id: $sessionID) {
    id
    agentID
    userID
    agentMessages(order_by: { createdAt: asc, seq: asc }) {
      id role content toolCalls toolCallID toolName createdAt
    }
  }
}`;
const deleteChat = `mutation DeleteRetroChat($id: uuid!) {
  deleteAiAgentSession(id: $id) { id }
}`;

describe("AI chat on the app's GraphQL endpoint", () => {
  it("checks participant and facilitator chat permissions with real JWTs on both engines", async () => {
    const target = await guard();
    const group = await newGroup(target);
    const owner = await actor(group);
    const other = await actor(group);
    const manager = await actor(group);
    const db = await connect(target);
    let retroId: string | undefined;
    try {
      const configured = await db.query<{
        id: string;
        tools_config: unknown;
        instructions: string;
      }>("SELECT id, tools_config, instructions FROM ai.agents WHERE id = ANY($1::uuid[])", [
        Object.values(agents),
      ]);
      expect(configured.rows).toHaveLength(2);
      for (const agent of configured.rows) {
        expect(agent.tools_config).toMatchObject({
          graphql: { require_approval_queries: false, require_approval_mutations: true },
        });
        expect(agent.instructions).toContain("only after an approved GraphQL mutation");
        expect(agent.instructions).not.toMatch(/Do not claim to save\s+or change anything/);
        if (agent.id === agents.facilitator) {
          expect(agent.instructions).toContain("GraphQL reads scoped to this question");
          expect(agent.instructions).not.toContain("Use only supplied cards");
        }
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
        const run = (
          query: string,
          variables: Record<string, unknown>,
          who: Actor,
          role: keyof typeof agents,
        ) => gql(target, url, who, role, query, variables);
        const insert = (who: Actor, role: keyof typeof agents, agentID = agents[role]) =>
          run(insertChat, { object: { agentID } }, who, role);
        const resume = (id: string, who: Actor, role: keyof typeof agents) =>
          run(getChat, { sessionID: id }, who, role);
        const remove = (id: string, who: Actor, role: keyof typeof agents) =>
          run(deleteChat, { id }, who, role);
        const deniedInsert = async (result: ReturnType<typeof insert>) => {
          const response = await result;
          if (!response.errors?.length) expect(data(response, "insertAiAgentSession")).toBeNull();
        };
        await deniedInsert(insert(manager, "user")); // Eligible, but not enrolled yet.
        await deniedInsert(insert(owner, "user", agents.facilitator));
        await setFacilitator(db, manager.id, "grant");
        await manager.refresh();
        await deniedInsert(insert(manager, "facilitator", agents.user));
        await db.query("INSERT INTO retro_session_participants(session_id,user_id) VALUES($1,$2)", [
          retroId,
          manager.id,
        ]);
        for (const [who, role] of [
          [owner, "user"],
          [manager, "facilitator"],
        ] as const) {
          const chat = data(await insert(who, role), "insertAiAgentSession") as {
            id: string;
          } | null;
          if (!chat?.id) throw new Error("GraphQL did not return the new chat ID");
          const id = chat.id;
          // Populate history without making any billable AI requests.
          await db.query(
            "INSERT INTO ai.agent_messages(session_id,role,content) VALUES($1,'user','First note'),($1,'assistant','Second note')",
            [id],
          );
          expect(data(await resume(id, who, role), "aiAgentSession")).toMatchObject({
            id,
            agentID: agents[role],
            userID: who.id,
            agentMessages: [
              { role: "user", content: "First note" },
              { role: "assistant", content: "Second note" },
            ],
          });
          if (role === "user") {
            expect(data(await resume(id, other, "user"), "aiAgentSession")).toBeNull();
          } else {
            expect(data(await resume(id, manager, "user"), "aiAgentSession")).toBeNull();
            await setFacilitator(db, manager.id, "revoke");
            // Deliberately keep the JWT: the database authorization must be live.
            expect(data(await resume(id, manager, "facilitator"), "aiAgentSession")).toBeNull();
            await deniedInsert(insert(manager, "facilitator"));
            await setFacilitator(db, manager.id, "grant");
          }
          expect(data(await remove(id, who, role), "deleteAiAgentSession")).toEqual({ id });
          expect(data(await resume(id, who, role), "aiAgentSession")).toBeNull();
        }
        await setFacilitator(db, manager.id, "revoke");
        await db.query(
          "DELETE FROM retro_session_participants WHERE session_id=$1 AND user_id=$2",
          [retroId, manager.id],
        );
      }
    } finally {
      try {
        if (retroId) await db.query("DELETE FROM retro_sessions WHERE id=$1", [retroId]);
      } finally {
        await db.end();
        await cleanupActor(target, owner.id);
        await cleanupActor(target, other.id);
        await cleanupActor(target, manager.id);
      }
    }
  });
});
