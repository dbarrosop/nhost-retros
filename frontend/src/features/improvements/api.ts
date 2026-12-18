// A retro's improvements: the facilitator's to-do list, one line each, ticked when
// done. A new retro takes over everything still unfinished from earlier ones.
export type Improvement = {
  id: string;
  text: string;
  done: boolean;
  movedToSessionId: string | null;
  createdAt?: string;
  authorId?: string | null;
  author?: { id: string; displayName: string; email: string } | null;
};
export type ImprovementsResult = {
  retroSessions: { id: string; improvements: Improvement[] }[];
  /** The originals of items carried into this retro, to say where each came from. */
  carried?: { text: string; session: { name: string } | null }[];
};
const fields = "id text done movedToSessionId createdAt";
export const improvementsQuery = `query Improvements($sessionId: uuid!) {
  retroSessions(where: {id: {_eq: $sessionId}}) {
    id improvements(order_by: [{createdAt: asc}, {id: asc}]) {
      ${fields}
    }
  }
  carried: retroImprovements(where: {movedToSessionId: {_eq: $sessionId}}) { text session { name } }
}`;
export const editImprovement = `mutation EditImprovement($id: uuid!, $text: String!) {
  updateRetroImprovements(where: {id: {_eq: $id}}, _set: {text: $text}) { affected_rows }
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
/** Everything still open in earlier retros (not done, not already carried). */
export const unfinishedQuery = `query UnfinishedImprovements($sessionId: uuid!) {
  retroImprovements(
    where: {done: {_eq: false}, movedToSessionId: {_is_null: true}, sessionId: {_neq: $sessionId}}
    order_by: [{createdAt: asc}, {id: asc}]
  ) { id text }
}`;
// Both fields run in one transaction: the copies and the "Moved" marks land together.
export const carryOver = `mutation CarryOverImprovements($copies: [retroImprovements_insert_input!]!, $ids: [uuid!]!, $sessionId: uuid!) {
  insertRetroImprovements(objects: $copies) { affected_rows }
  moved: updateRetroImprovements(where: {id: {_in: $ids}, movedToSessionId: {_is_null: true}}, _set: {movedToSessionId: $sessionId}) { affected_rows }
}`;
