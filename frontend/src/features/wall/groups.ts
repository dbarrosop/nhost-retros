import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../lib/auth";
import { nhost } from "../../lib/nhost";
import { changeFailed, readFailed, useRetroApi, useRetroQuery } from "../../lib/retro-api";

// Groups (themes) of a question's answers. Facilitators only (Rui, 2026-12-09):
// participants keep the board by person; the server lets them see groups only
// after the retro ends.
export type Topic = { id: string; name: string };
export type TopicsResult = {
  retroTopics: Topic[];
  retroAnswerTopics: { answerId: string; topicId: string }[];
};
export const topicsQuery = `query QuestionTopics($questionId: uuid!) {
  retroTopics(where: {questionId: {_eq: $questionId}}, order_by: [{createdAt: asc}, {id: asc}]) { id name }
  retroAnswerTopics(where: {questionId: {_eq: $questionId}}) { answerId topicId }
}`;
const moveAnswer = `mutation MoveAnswer($answerId: uuid!, $questionId: uuid!, $topicId: uuid!) {
  insertRetroAnswerTopics(
    objects: [{answerId: $answerId, questionId: $questionId, topicId: $topicId}]
    on_conflict: {constraint: retro_answer_topics_pkey, update_columns: [topicId]}
  ) { affected_rows }
}`;
const newGroup = `mutation NewGroup($answerId: uuid!, $questionId: uuid!, $name: String!) {
  deleteRetroAnswerTopics(where: {answerId: {_eq: $answerId}}) { affected_rows }
  insertRetroTopics(objects: [{questionId: $questionId, name: $name, assignments: {data: [{answerId: $answerId}]}}]) {
    returning { id }
  }
}`;
const renameGroup = `mutation RenameGroup($id: uuid!, $name: String!) {
  updateRetroTopics(where: {id: {_eq: $id}}, _set: {name: $name}) { affected_rows }
}`;
const deleteGroup = `mutation DeleteGroup($id: uuid!) {
  deleteRetroTopics(where: {id: {_eq: $id}}) { affected_rows }
}`;
const ungroup = `mutation Ungroup($questionId: uuid!) {
  deleteRetroTopics(where: {questionId: {_eq: $questionId}}) { affected_rows }
}`;

export function useTopics(questionId: string, facilitating: boolean) {
  return useRetroQuery<TopicsResult>(
    "facilitator",
    ["topics", questionId],
    topicsQuery,
    { questionId },
    facilitating,
  );
}

/** Every grouping change, with the move shown at once and the server catching up. */
export function useGroupChanges(questionId: string) {
  const facilitator = useRetroApi("facilitator");
  const client = useQueryClient();
  const key = [...facilitator.key, "topics", questionId];
  const settle = () => client.invalidateQueries({ queryKey: key });
  const run = useMutation({
    networkMode: "always",
    mutationFn: ({ query, variables }: { query: string; variables: Record<string, unknown> }) =>
      facilitator.request<Record<string, unknown>>(query, variables).catch(() => {
        throw new Error(changeFailed);
      }),
    onSettled: settle,
  });
  return {
    pending: run.isPending,
    error: run.error?.message,
    move(answerId: string, topicId: string) {
      client.setQueryData<TopicsResult>(
        key,
        (data) =>
          data && {
            ...data,
            retroAnswerTopics: [
              ...data.retroAnswerTopics.filter((row) => row.answerId !== answerId),
              { answerId, topicId },
            ],
          },
      );
      return run.mutateAsync({ query: moveAnswer, variables: { answerId, questionId, topicId } });
    },
    /** Starts a group with one answer; resolves to the new group's id. */
    async newGroup(answerId: string, name: string) {
      const data = (await run.mutateAsync({
        query: newGroup,
        variables: { answerId, questionId, name },
      })) as { insertRetroTopics?: { returning?: { id: string }[] } };
      return data.insertRetroTopics?.returning?.[0]?.id;
    },
    rename(id: string, name: string) {
      return run.mutateAsync({ query: renameGroup, variables: { id, name } });
    },
    remove(id: string) {
      return run.mutateAsync({ query: deleteGroup, variables: { id } });
    },
    ungroup() {
      return run.mutateAsync({ query: ungroup, variables: { questionId } });
    },
  };
}

/** Asks the server to sort the answers that aren't in a group yet (AI grouping). */
export function useAutoGroup(questionId: string) {
  const { store } = useAuth();
  const reader = useRetroApi("facilitator");
  const client = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async () => {
      const token = store.getSnapshot().session?.accessToken;
      if (!token) throw new Error(readFailed);
      const response = await fetch(`${nhost.functions.baseURL}/group-answers`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ questionId }),
        // The AI can take a little while with many answers.
        signal: AbortSignal.timeout(120_000),
      }).catch(() => {
        throw new Error("Couldn't reach the grouping service. Try again.");
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(body.error || "Couldn't group the answers. Try again.");
    },
    onSettled: () => client.invalidateQueries({ queryKey: [...reader.key, "topics", questionId] }),
  });
}
