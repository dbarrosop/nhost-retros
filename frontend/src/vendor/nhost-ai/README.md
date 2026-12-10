# Nhost AI SDK preview

`ai/` is the AI client from `packages/nhost-js/src/ai` at Nhost commit
`dcae36b8bcc327947dadba556ad3abbd7fca072d`, included under its MIT license.
The published SDK pinned by this app does not yet export the AI client.
The adjacent adapters reuse the published SDK's fetch and GraphQL modules.
Local patches expose the `done` event so an interrupted stream does not
become a copyable card draft, and expose `resumeToolDecisions` so restored
sessions can continue an unresolved native approval using the same SSE parser.
Live and persisted approvals also retain raw arguments for the app’s strict
mutation-preview validation.
Remove this snapshot once a published SDK exposes the same AI API.
