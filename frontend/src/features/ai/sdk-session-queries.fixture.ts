// Permission tests send these documents; RetroChat.test.tsx checks them against the SDK's requests.
export const insertAgentSessionMutation = `
mutation insertAgentSession($object: aiAgentSessions_insert_input!) {
  insertAiAgentSession(object: $object) {
    id
  }
}
`;

export const getAgentSessionQuery = `
query getAgentSession($sessionID: uuid!) {
  aiAgentSession(id: $sessionID) {
    id
    agentID
    userID
    agentMessages(order_by: { createdAt: asc, seq: asc }) {
      id
      role
      content
      toolCalls
      toolCallID
      toolName
      createdAt
    }
  }
}
`;
