// Everyone enrolled in a session reads every card for a question, as on a shared
// board. Writes stay owner-scoped on the server: people only change their own card.
export type Answer = {
  id: string;
  questionId: string;
  text: string;
  createdAt: string;
  updatedAt: string;
};
export type SharedAnswer = Answer & {
  author: { id: string; displayName: string; email: string } | null;
};
export type AnswersResult = { retroAnswers: SharedAnswer[] };
export const answersQuery = `query QuestionAnswers($questionId: uuid!) {
  retroAnswers(where: {questionId: {_eq: $questionId}}, order_by: [{createdAt: asc}, {id: asc}]) {
    id questionId text createdAt updatedAt
    author { id displayName email }
  }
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
