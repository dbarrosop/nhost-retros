// A retro's improvements: one line each, ticked when done. Only facilitators write.
export type Improvement = {
  id: string;
  text: string;
  done: boolean;
  movedToSessionId: string | null;
};
export type ImprovementsResult = {
  retroSessions: { id: string; improvements: Improvement[] }[];
};
const fields = "id text done movedToSessionId";
export const improvementsQuery = `query Improvements($sessionId: uuid!) {
  retroSessions(where: {id: {_eq: $sessionId}}) {
    id improvements(order_by: [{createdAt: asc}, {id: asc}]) { ${fields} }
  }
}`;
/** The retro just before this one, with what it left unfinished. */
export type PreviousResult = {
  retroSessions: { id: string; name: string; improvements: Improvement[] }[];
};
export const previousQuery = `query PreviousImprovements($sessionId: uuid!, $before: timestamptz!) {
  retroSessions(where: {id: {_neq: $sessionId}, createdAt: {_lt: $before}}, order_by: [{createdAt: desc}], limit: 1) {
    id name
    improvements(where: {done: {_eq: false}, movedToSessionId: {_is_null: true}}, order_by: [{createdAt: asc}, {id: asc}]) { ${fields} }
  }
}`;
export const addImprovement = `mutation AddImprovement($sessionId: uuid!, $text: String!) {
  insertRetroImprovements(objects: [{sessionId: $sessionId, text: $text}]) { affected_rows }
}`;
export const setDone = `mutation SetImprovementDone($id: uuid!, $done: Boolean!) {
  updateRetroImprovements(where: {id: {_eq: $id}}, _set: {done: $done}) { affected_rows }
}`;
export const deleteImprovement = `mutation DeleteImprovement($id: uuid!) {
  deleteRetroImprovements(where: {id: {_eq: $id}}) { affected_rows }
}`;
// Both fields run in one transaction: the copy and the "Moved" mark land together.
export const bringOver = `mutation BringOverImprovement($id: uuid!, $sessionId: uuid!, $text: String!) {
  insertRetroImprovements(objects: [{sessionId: $sessionId, text: $text}]) { affected_rows }
  moved: updateRetroImprovements(where: {id: {_eq: $id}, movedToSessionId: {_is_null: true}}, _set: {movedToSessionId: $sessionId}) { affected_rows }
}`;
