import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import ids from "../../frontend/src/features/ai/agents.json" with { type: "json" };

const metadata = new URL("../nhost/metadata/databases/default/tables/", import.meta.url);
const migration = new URL(
  "../nhost/migrations/default/20261208000000_retro_agents/",
  import.meta.url,
);
const read = (file: string, directory = metadata) => readFileSync(new URL(file, directory), "utf8");

type Permission = {
  role: string;
  permission: { filter?: unknown; check?: unknown; set?: unknown };
};
type Table = {
  select_permissions?: Permission[];
  insert_permissions?: Permission[];
  update_permissions?: Permission[];
  delete_permissions?: Permission[];
};
const table = (name: string) => parse(read(`ai_${name}.yaml`)) as Table;
const userCondition = { _eq: "X-Hasura-User-Id" };

const eligibility = (facilitator: boolean) => ({
  _exists: {
    _table: { schema: "public", name: "retro_eligible_users" },
    _where: { id: userCondition, ...(facilitator ? { is_facilitator: { _eq: true } } : {}) },
  },
});
const enrollment = {
  _exists: {
    _table: { schema: "public", name: "retro_session_participants" },
    _where: { user_id: userCondition },
  },
};

describe("Retro AI project provisioning", () => {
  it("includes AI's tracked metadata in the standard Hasura project", () => {
    const includes = parse(read("tables.yaml")) as string[];
    for (const name of [
      "agent_messages",
      "agent_sessions",
      "agents",
      "auto_embeddings_configuration",
    ]) {
      expect(includes).toContain(`!include ai_${name}.yaml`);
      expect(parse(read(`ai_${name}.yaml`))).toHaveProperty("table", { schema: "ai", name });
    }
  });

  it("preserves agent IDs and chat history on migration and rollback", () => {
    const up = read("up.sql", migration);
    expect(up).toContain("ON CONFLICT (id) DO UPDATE");
    expect(read("down.sql", migration)).not.toMatch(/\b(?:delete from|drop table)\b/i);
    for (const id of Object.values(ids)) expect(up).toContain(id);
  });

  it.each(Object.entries(ids))("limits %s access to eligible owners of that agent", (role, id) => {
    const filter = {
      _and: [
        { user_id: userCondition },
        { agent_id: { _eq: id } },
        eligibility(role === "facilitator"),
        ...(role === "user" ? [enrollment] : []),
      ],
    };
    const sessions = table("agent_sessions");
    const messages = table("agent_messages");
    const permission = (entries?: Permission[]) =>
      entries?.find((entry) => entry.role === role)?.permission;
    expect(permission(sessions.select_permissions)?.filter).toEqual(filter);
    expect(permission(sessions.delete_permissions)?.filter).toEqual(filter);
    expect(permission(sessions.insert_permissions)).toMatchObject({
      check: filter,
      set: { user_id: "X-Hasura-User-Id" },
    });
    expect(permission(sessions.update_permissions)).toBeUndefined();
    expect(permission(messages.select_permissions)?.filter).toEqual({ agentSession: filter });
    expect(permission(messages.insert_permissions)).toBeUndefined();
    expect(permission(messages.update_permissions)).toBeUndefined();
    expect(permission(messages.delete_permissions)).toBeUndefined();
  });
});
