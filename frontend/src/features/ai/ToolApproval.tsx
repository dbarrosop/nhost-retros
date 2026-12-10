import { useState } from "react";
import type { ApprovalRequiredEvent } from "../../vendor/nhost-ai/ai/events";
import type { AgentHistoryMessage } from "../../vendor/nhost-ai/ai/history";

export type ToolCall = Pick<ApprovalRequiredEvent["toolCalls"][number], "id" | "name" | "input">;

type Mutation = { id: string; query: string; variables: string };

export function pendingToolCalls(history: readonly AgentHistoryMessage[]): ToolCall[] {
  const last = history.at(-1);
  if (last?.type !== "tool_call") return [];
  // The service only has pending approvals if its latest message is an
  // assistant tool batch. Don't offer any action from older, resolved turns.
  const calls: ToolCall[] = [];
  for (let index = history.length - 1; index >= 0; index--) {
    const item = history[index];
    if (item?.type !== "tool_call" || item.id !== last.id) break;
    if (!item.toolCallID) throw new Error("Missing pending tool call ID");
    calls.push({ id: item.toolCallID, name: item.name, input: item.input });
  }
  return calls.reverse();
}

export function mutationPreviews(calls: readonly ToolCall[]): Mutation[] {
  return calls.flatMap(({ id, name, input }) => {
    if (
      name !== "graphql_mutation" ||
      !input ||
      typeof input !== "object" ||
      !("query" in input) ||
      typeof input.query !== "string" ||
      !input.query.trim()
    )
      return [];
    return [
      {
        id,
        query: input.query,
        variables: JSON.stringify("variables" in input ? (input.variables ?? {}) : {}, null, 2),
      },
    ];
  });
}

export function toolDecisions(
  calls: readonly ToolCall[],
  shown: readonly Mutation[],
  selected: readonly string[],
) {
  return calls.map(({ id, name }) => ({
    toolCallID: id,
    // The native read tools enforce operation type. In mixed batches the
    // service asks for a decision for *every* call, including reads.
    approved:
      name === "graphql_query" ||
      name === "graphql_get_schema" ||
      (name === "graphql_mutation" &&
        shown.some((mutation) => mutation.id === id) &&
        selected.includes(id)),
  }));
}

export function ToolApproval({
  mutations,
  disabled,
  onDecide,
}: {
  mutations: readonly Mutation[];
  disabled?: boolean;
  onDecide: (ids: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <fieldset className="retro-chat-approval">
      <legend>Review proposed GraphQL changes</legend>
      <p>
        Only the mutations you select will run. Check the operation and variables before approving.
      </p>
      {mutations.map(({ id, query, variables }, index) => (
        <div key={id} className="retro-chat-mutation">
          <label>
            <input
              type="checkbox"
              checked={selected.includes(id)}
              disabled={disabled}
              onChange={(event) =>
                setSelected(
                  event.target.checked ? [...selected, id] : selected.filter((item) => item !== id),
                )
              }
            />
            Approve mutation {index + 1}
          </label>
          <pre>{query}</pre>
          <span>Variables</span>
          <pre>{variables}</pre>
        </div>
      ))}
      <div className="action-row">
        <button
          type="button"
          className="primary-link"
          disabled={disabled || selected.length === 0}
          onClick={() => onDecide(selected)}
        >
          Run selected mutations
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={disabled}
          onClick={() => onDecide([])}
        >
          Deny mutations
        </button>
      </div>
    </fieldset>
  );
}
