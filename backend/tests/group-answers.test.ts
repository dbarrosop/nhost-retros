import { describe, expect, it } from "vitest";
import { demoPlan, toPlan } from "../functions/group-answers.ts";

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

  it("gives demo groups themed titles in the question's tone, biggest first", () => {
    const answers = [
      { id: "1", text: "Too many meetings, hard to focus." },
      { id: "2", text: "Staging was down for a day." },
      { id: "3", text: "The planning meeting ran over two hours." },
      { id: "4", text: "Timezone gaps slowed us down." },
    ];
    const plan = demoPlan("What went wrong?", answers, [{ id: "t1", name: "Broken environments" }]);
    expect(plan.map((group) => [group.name, group.topicId, group.answerIds])).toEqual([
      ["Too many meetings", null, ["1", "3"]],
      ["Broken environments", "t1", ["2"]],
      ["Other", null, ["4"]],
    ]);
    expect(demoPlan("What went well?", answers.slice(0, 1), [])[0]?.name).toBe("More focus time");
  });
});
