import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { repo } from "./lib/process.ts";

type Permission = {
  columns?: string[];
  filter?: unknown;
  check?: unknown;
  allow_aggregations?: boolean;
};
type Table = Record<string, { role: string; permission: Permission }[]>;
const table = (name: string) =>
  parse(
    readFileSync(
      join(repo, `backend/nhost/metadata/databases/default/tables/public_${name}.yaml`),
      "utf8",
    ),
  ) as Table;
const permission = (name: string, operation = "select") =>
  table(name)[`${operation}_permissions`]?.find((entry) => entry.role === "user")?.permission;
const eligible = {
  _exists: {
    _table: { name: "retro_eligible_users", schema: "public" },
    _where: { id: { _eq: "X-Hasura-User-Id" } },
  },
};
const member = { participants: { user_id: { _eq: "X-Hasura-User-Id" } } };
const revealed = { revealed: { _eq: true } };
const endedOnly = { ended: { _eq: true } };

describe("ended-session permission metadata contracts", () => {
  // Groups show once the facilitator reveals the question, or the retro ends
  // (Rui, 2026-12-17).
  it.each([
    [
      "retro_topics",
      { question: { session: member } },
      { _or: [{ question: revealed }, { question: { session: endedOnly } }] },
    ],
    [
      "retro_answer_topics",
      { answer: { question: { session: member } } },
      {
        _or: [{ answer: { question: revealed } }, { answer: { question: { session: endedOnly } } }],
      },
    ],
  ])(
    "gates every %s read by reveal or ended state, enrollment and live eligibility",
    (name, enrolled, shown) => {
      const select = permission(name as string);
      expect(select?.filter).toEqual({ _and: [eligible, enrolled, shown] });
      expect(select?.allow_aggregations).not.toBe(true);
      for (const operation of ["insert", "update", "delete"])
        expect(permission(name as string, operation)).toBeUndefined();
    },
  );

  // The board is shared while active (Rui, 2026-12-09): cards, authors, votes and
  // the facilitator's tasks are readable by every enrolled, eligible member.
  it.each([
    ["retro_answer_authors", { answers: { question: { session: member } } }],
    ["retro_answer_voters", { votes: { answer: { question: { session: member } } } }],
    ["retro_answer_votes", { answer: { question: { session: member } } }],
    ["retro_follow_ups", { question: { session: member } }],
    ["retro_follow_up_owners", { followUps: { question: { session: member } } }],
  ])("gates every %s read by enrollment and live eligibility", (name, related) => {
    const select = permission(name as string);
    expect(select?.filter).toEqual({ _and: [eligible, related] });
    expect(select?.allow_aggregations).not.toBe(true);
  });

  it("lets people vote only as themselves, on others' cards, while active", () => {
    const active = { ended: { _eq: false }, ...member };
    expect(permission("retro_answer_votes", "insert")?.check).toEqual({
      _and: [
        { user_id: { _eq: "X-Hasura-User-Id" } },
        eligible,
        {
          answer: {
            _and: [{ author_id: { _neq: "X-Hasura-User-Id" } }, { question: { session: active } }],
          },
        },
      ],
    });
    expect(permission("retro_answer_votes", "insert")?.columns).toEqual(["answer_id"]);
    expect(permission("retro_answer_votes", "delete")?.filter).toEqual({
      _and: [
        { user_id: { _eq: "X-Hasura-User-Id" } },
        { answer: { question: { session: active } } },
      ],
    });
    expect(permission("retro_answer_votes", "update")).toBeUndefined();
    for (const operation of ["insert", "update", "delete"]) {
      expect(permission("retro_answer_voters", operation)).toBeUndefined();
      expect(permission("retro_follow_ups", operation)).toBeUndefined();
    }
  });

  // Answers stay private while people write them: your own cards, until the
  // facilitator reveals the question or the retro ends (Rui, 2026-12-17).
  it("keeps others' answers hidden until the question is revealed or the retro ends", () => {
    expect(permission("retro_answers")?.filter).toEqual({
      _and: [
        { question: { session: member } },
        {
          _or: [
            { author_id: { _eq: "X-Hasura-User-Id" } },
            { question: revealed },
            // Facilitators follow every card as it comes in.
            {
              _exists: {
                _table: { name: "retro_eligible_users", schema: "public" },
                _where: { id: { _eq: "X-Hasura-User-Id" }, is_facilitator: { _eq: true } },
              },
            },
            { question: { session: endedOnly } },
          ],
        },
        eligible,
      ],
    });
    // Only facilitators can flip the switch.
    expect(permission("retro_questions", "update")).toBeUndefined();
    expect(
      table("retro_questions").update_permissions?.find((entry) => entry.role === "facilitator")
        ?.permission.columns,
    ).toContain("revealed");
    expect(permission("retro_answers")?.columns).toContain("author_id");
    // Neither authors nor outcomes expose the broader account picker or Auth secrets.
    for (const name of ["retro_answer_authors", "retro_answer_voters", "retro_follow_up_owners"])
      expect(permission(name)?.columns).toEqual(["id", "display_name", "email"]);
    expect(permission("retro_participant_accounts")).toBeUndefined();
    // The team list shows ids only (for avatar colors), never names or roles.
    expect(permission("retro_eligible_users")?.columns).toEqual(["id"]);
  });

  // Rui, 2026-12-09: improvements are a shared wall. Everyone writes their own
  // while the retro is active; facilitators still tick, edit and move any of them.
  it("lets participants write only their own improvements, only while active", () => {
    expect(permission("retro_improvements")?.filter).toEqual({
      _and: [eligible, { session: member }],
    });
    expect(permission("retro_improvements")?.columns).toContain("author_id");
    const own = {
      _and: [
        { author_id: { _eq: "X-Hasura-User-Id" } },
        eligible,
        { session: { ended: { _eq: false }, ...member } },
      ],
    };
    const insert = table("retro_improvements").insert_permissions?.find(
      (entry) => entry.role === "user",
    )?.permission as Permission & { set?: unknown };
    expect(insert?.check).toEqual(own);
    expect(insert?.set).toEqual({ author_id: "X-Hasura-User-Id" });
    expect(insert?.columns).toEqual(["session_id", "text"]);
    expect(permission("retro_improvements", "update")?.filter).toEqual(own);
    expect(permission("retro_improvements", "update")?.check).toEqual(own);
    // Participants change only the text: never done, moved or the author.
    expect(permission("retro_improvements", "update")?.columns).toEqual(["text"]);
    expect(permission("retro_improvements", "delete")?.filter).toEqual(own);
    const facilitator = (operation: string) =>
      table("retro_improvements")[`${operation}_permissions`]?.find(
        (entry) => entry.role === "facilitator",
      )?.permission as (Permission & { set?: unknown }) | undefined;
    expect(facilitator("insert")?.columns).toEqual(["session_id", "text"]);
    expect(facilitator("insert")?.set).toEqual({ author_id: "X-Hasura-User-Id" });
    // The retro an item belongs to never changes; moving makes a copy instead.
    expect(facilitator("update")?.columns).toEqual(["text", "done", "moved_to_session_id"]);
    expect(permission("retro_improvement_authors")?.columns).toEqual([
      "id",
      "display_name",
      "email",
    ]);
  });

  // Rui, 2026-12-09: facilitators can delete any retro, ended or with content.
  it("lets only facilitators delete a retro, whatever it holds", () => {
    expect(permission("retro_sessions", "delete")).toBeUndefined();
    const facilitator = table("retro_sessions").delete_permissions?.find(
      (entry) => entry.role === "facilitator",
    )?.permission;
    expect(facilitator?.filter).toEqual({
      _exists: {
        _table: { name: "retro_eligible_users", schema: "public" },
        _where: { id: { _eq: "X-Hasura-User-Id" }, is_facilitator: { _eq: true } },
      },
    });
  });

  // Avatar colors (Rui, 2026-12-09): team members see the team by id only.
  it("shows the team to its members by id only, never names, emails or roles", () => {
    const select = permission("retro_eligible_users");
    expect(select?.columns).toEqual(["id"]);
    expect(select?.filter).toEqual(eligible);
    expect(select?.allow_aggregations).not.toBe(true);
    for (const operation of ["insert", "update", "delete"])
      expect(permission("retro_eligible_users", operation)).toBeUndefined();
  });
});
