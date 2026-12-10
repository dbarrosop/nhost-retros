import type { AgentHistoryMessage } from "../../vendor/nhost-ai/ai/history";
import { shownMessage } from "./api";
import { mutationPreviews, type ToolCall } from "./ToolApproval";

export type ToolStatus =
  | "running"
  | "review"
  | "approved"
  | "denied"
  | "returned"
  | "approved-returned"
  | "approved-unknown"
  | "unknown";

type ToolPreview = { query: string; variables?: string };

export type ToolEntry = {
  id: string;
  role: "tool";
  name: string;
  status: ToolStatus;
  preview?: ToolPreview;
  response?: string;
};

export type TranscriptEntry =
  | { id: string; role: "user" | "assistant"; text: string; draftable?: boolean }
  | ToolEntry;

type ToolUpdate = Pick<ToolEntry, "id" | "name" | "status" | "response"> & {
  preview?: ToolPreview | null;
};

function toolEntry(update: ToolUpdate, previous?: TranscriptEntry): ToolEntry {
  const prior = previous?.role === "tool" ? previous : undefined;
  return {
    id: update.id,
    role: "tool",
    name: update.name === "unknown" && prior ? prior.name : update.name,
    preview: update.preview === undefined ? prior?.preview : (update.preview ?? undefined),
    response: update.response ?? prior?.response,
    status:
      update.status === "returned" &&
      (prior?.status === "approved" || prior?.status === "approved-returned")
        ? "approved-returned"
        : update.status,
  };
}

export function recordTool(entries: TranscriptEntry[], update: ToolUpdate): TranscriptEntry[] {
  const index = entries.findIndex((entry) => entry.id === update.id);
  const tool = toolEntry(update, entries[index]);
  return index < 0 ? [...entries, tool] : entries.map((entry, i) => (i === index ? tool : entry));
}

export function toolPreview(call: ToolCall): ToolPreview | null {
  if (call.name === "graphql_mutation") return mutationPreviews([call])[0] ?? null;
  if (
    call.name === "graphql_query" &&
    call.input &&
    typeof call.input === "object" &&
    "query" in call.input &&
    typeof call.input.query === "string" &&
    call.input.query.trim()
  )
    return { query: call.input.query };
  return null;
}

export function historyToolKey(messageId: string, callId: string) {
  return `tool:${messageId}:${callId}`;
}

export function restoreTranscript(history: readonly AgentHistoryMessage[]): TranscriptEntry[] {
  const entries: TranscriptEntry[] = [];
  const byCall = new Map<string, string>();
  const positions = new Map<string, number>();
  function restoreTool(update: ToolUpdate) {
    const index = positions.get(update.id);
    if (index === undefined) {
      positions.set(update.id, entries.length);
      entries.push(toolEntry(update));
    } else {
      entries[index] = toolEntry(update, entries[index]);
    }
  }
  const last = history.at(-1);
  for (const [index, item] of history.entries()) {
    switch (item.type) {
      case "user":
        entries.push({ id: item.id, role: "user", text: shownMessage(item.content) });
        break;
      case "assistant":
        entries.push({
          id: item.id,
          role: "assistant",
          text: item.content,
          draftable: history[index + 1]?.type !== "tool_call" || history[index + 1]?.id !== item.id,
        });
        break;
      case "tool_call": {
        const id = historyToolKey(item.id, item.toolCallID ?? String(index));
        if (item.toolCallID) byCall.set(item.toolCallID, id);
        restoreTool({
          id,
          name: item.name,
          status:
            last?.type === "tool_call" && last.id === item.id && item.name === "graphql_mutation"
              ? "review"
              : "unknown",
          preview: toolPreview({ ...item, id }),
        });
        break;
      }
      case "tool_result":
        restoreTool({
          id: (item.toolCallID && byCall.get(item.toolCallID)) || historyToolKey(item.id, "result"),
          name: item.toolName,
          response: item.content,
          // AI v0.1.0 stores denials as tool messages; the live denial event isn't persisted.
          status:
            item.content === "Tool call denied by user"
              ? "denied"
              : item.toolName === "graphql_mutation"
                ? "approved-returned"
                : "returned",
        });
        break;
    }
  }
  return entries;
}

export function settleTools(entries: TranscriptEntry[]): TranscriptEntry[] {
  return entries.map((entry) =>
    entry.role === "tool" &&
    (entry.status === "running" || entry.status === "approved" || entry.status === "review")
      ? { ...entry, status: entry.status === "approved" ? "approved-unknown" : "unknown" }
      : entry,
  );
}
