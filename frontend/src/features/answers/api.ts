// Everyone enrolled in a session reads every card for a question, as on a shared
// board. Writes stay owner-scoped on the server: people only change their own card.
export type Answer = {
  id: string;
  questionId: string;
  text: string;
  createdAt: string;
  updatedAt: string;
};
type Person = { id: string; displayName: string; email: string };
export type Vote = { userId: string; voter: Person | null };
export type SharedAnswer = Answer & { author: Person | null; votes?: Vote[] };
export type AnswersResult = { retroAnswers: SharedAnswer[] };
export const answersQuery = `query QuestionAnswers($questionId: uuid!) {
  retroAnswers(where: {questionId: {_eq: $questionId}}, order_by: [{createdAt: asc}, {id: asc}]) {
    id questionId text createdAt updatedAt
    author { id displayName email }
    votes(order_by: [{createdAt: asc}]) { userId voter { id displayName email } }
  }
}`;
export const addVote = `mutation AddVote($answerId: uuid!) {
  insertRetroAnswerVotes(objects: [{answerId: $answerId}]) { affected_rows }
}`;
export const removeVote = `mutation RemoveVote($answerId: uuid!, $userId: uuid!) {
  deleteRetroAnswerVotes(where: {answerId: {_eq: $answerId}, userId: {_eq: $userId}}) { affected_rows }
}`;
export const addAnswer = `mutation AddAnswer($questionId: uuid!, $text: String!) {
  insertRetroAnswers(objects: [{questionId: $questionId, text: $text}]) { affected_rows }
}`;
export const editAnswer = `mutation EditAnswer($id: uuid!, $text: String!) {
  updateRetroAnswers(where: {id: {_eq: $id}}, _set: {text: $text}) { affected_rows }
}`;
export const deleteAnswer = `mutation DeleteAnswer($id: uuid!) {
  deleteRetroAnswers(where: {id: {_eq: $id}}) { affected_rows }
}`;
