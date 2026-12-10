import { useState } from "react";
import type { ToolEntry, ToolStatus } from "./transcript";

const labels: Record<string, string> = {
  graphql_get_schema: "GraphQL schema",
  graphql_query: "GraphQL query",
  graphql_mutation: "GraphQL mutation",
};

const statusLabels: Record<ToolStatus, string> = {
  running: "Running",
  review: "Awaiting approval",
  approved: "Approved · running",
  "approved-returned": "Approved · result received",
  "approved-unknown": "Approved · outcome unavailable",
  denied: "Denied",
  returned: "Result received",
  unknown: "Outcome unavailable",
};

export function ToolActivity({ name, status, preview, response }: ToolEntry) {
  const [expanded, setExpanded] = useState(false);
  return (
    <li className="retro-chat-tool">
      <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary>
          {Object.hasOwn(labels, name) ? labels[name] : name}
          <span className="retro-chat-tool-status">{statusLabels[status]}</span>
        </summary>
        <div className="retro-chat-tool-body">
          <code>{name}</code>
          {preview && <pre>{preview.query}</pre>}
          {preview?.variables !== undefined && (
            <>
              <span>Variables</span>
              <pre>{preview.variables}</pre>
            </>
          )}
          {expanded && response !== undefined && (
            <>
              <span>Response</span>
              <section
                className="retro-chat-tool-response"
                aria-label="Tool response"
                // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll long responses.
                tabIndex={0}
              >
                <pre>{response || "(Empty response)"}</pre>
              </section>
            </>
          )}
        </div>
      </details>
    </li>
  );
}
