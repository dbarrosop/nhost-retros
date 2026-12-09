# Nhost AI SDK preview

`ai/` is the AI client from `packages/nhost-js/src/ai` at Nhost commit
`dcae36b8bcc327947dadba556ad3abbd7fca072d`, included under its MIT license.
The published SDK pinned by this app does not yet export the AI client.
The adjacent adapters reuse the published SDK's fetch and GraphQL modules.
One local patch exposes the `done` event so an interrupted stream does not
become a copyable card draft.
Remove this snapshot once a published SDK exposes the same AI API.
