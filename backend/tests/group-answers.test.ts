import { describe, expect, it } from "vitest";
import { fakePlan, toPlan } from "../functions/group-answers.ts";

const answers = new Map([
  ["a1", "answer-1"],
  ["a2", "answer-2"],
  ["a3", "answer-3"],
]);
const topics = new Map([["g1", "topic-1"]]);

describe("AI grouping reply checks", () => {
  it("keeps valid ids once, reuses known groups and sends leftovers to Other", () => {
    const plan = toPlan(
      [
        { name: "  Releases  ", existing: "g1", answers: ["a1", "a1", "zz"] },
        { name: "Meetings", existing: "g9", answers: ["a2", "a1"] },
      ],
      answers,
      topics,
    );
    expect(plan).toEqual([
      { name: "Releases", topicId: "topic-1", answerIds: ["answer-1"] },
      { name: "Meetings", topicId: null, answerIds: ["answer-2"] },
      { name: "Other", topicId: null, answerIds: ["answer-3"] },
    ]);
  });

  it("caps group names and drops empty groups", () => {
    const plan = toPlan(
      [
        { name: "x".repeat(200), existing: null, answers: ["a1", "a2", "a3"] },
        { name: "Empty", existing: null, answers: [] },
      ],
      answers,
      topics,
    );
    expect(plan).toHaveLength(1);
    expect(plan[0]?.name).toHaveLength(60);
  });

  it("groups by a shared word in the local stand-in", () => {
    const plan = fakePlan([
      { id: "1", text: "Releases were smooth" },
      { id: "2", text: "releases took too long" },
      { id: "3", text: "ok" },
    ]);
    expect(plan.map((group) => [group.name, group.answerIds])).toEqual([
      ["Releases", ["1", "2"]],
      ["Other", ["3"]],
    ]);
  });
});
