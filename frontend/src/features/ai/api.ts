import { createAPIClient as createGraphQLClient } from "@nhost/nhost-js/graphql";
import { graphqlUrl, nhostRegion, nhostSubdomain, publicEndpoint } from "../../lib/nhost";
import type { AppRole } from "../../lib/retro-api";
import { createAPIClient } from "../../vendor/nhost-ai/ai/client";

const local = nhostRegion === "local";
const aiUrl =
  publicEndpoint(import.meta.env.VITE_RETRO_AI_URL) ??
  (local ? "http://localhost:8090/v1" : `https://${nhostSubdomain}.ai.${nhostRegion}.nhost.run/v1`);
// Local AI installs its agent metadata in Hasura, not Constellation.
const aiGraphqlUrl =
  publicEndpoint(import.meta.env.VITE_RETRO_AI_GRAPHQL_URL) ??
  (local && !import.meta.env.VITE_NHOST_GRAPHQL_URL
    ? `https://${nhostSubdomain}.hasura.local.nhost.run/v1/graphql`
    : graphqlUrl);

export function createRetroAi() {
  const graphql = createGraphQLClient(aiGraphqlUrl, [
    (next) => (url, options) => next(url, { ...options, redirect: "error" }),
  ]);
  const ai = createAPIClient(aiUrl, graphql, [
    (next) => (url, options) => next(url, { ...options, credentials: "omit", redirect: "error" }),
  ]);

  return {
    ...ai,
    async deleteSession(id: string, options: RequestInit) {
      const result = await graphql.request<{ deleteAiAgentSession: { id: string } | null }>(
        {
          query: "mutation DeleteRetroChat($id: uuid!) { deleteAiAgentSession(id: $id) { id } }",
          variables: { id },
        },
        options,
      );
      if (result.body.errors?.length || result.body.data?.deleteAiAgentSession?.id !== id) {
        throw new Error("Chat not deleted");
      }
    },
  };
}

export function chatOptions(token: string, role: AppRole, signal: AbortSignal): RequestInit {
  return { headers: { Authorization: `Bearer ${token}`, "X-Hasura-Role": role }, signal };
}

export const questionContext = `query RetroCoachQuestion($questionId: uuid!, $sessionId: uuid!) {
  retroQuestions(where: {id: {_eq: $questionId}, sessionId: {_eq: $sessionId}, session: {ended: {_eq: false}}}) {
    text
  }
}`;

export type FacilitationBoard = {
  text: string;
  topics: { id: string; name: string }[];
  answers: { text: string; assignment: { topicId: string } | null }[];
  followUps: { action: string }[];
};

// This projection intentionally does not retrieve authors, account IDs, or ticket URLs.
export const facilitationContext = `query RetroFacilitationContext($questionId: uuid!, $sessionId: uuid!) {
  retroQuestions(where: {id: {_eq: $questionId}, sessionId: {_eq: $sessionId}}) {
    text
    topics(limit: 61, order_by: [{createdAt: asc}, {id: asc}]) { id name }
    answers(limit: 61, order_by: [{createdAt: asc}, {id: asc}]) { text assignment { topicId } }
    followUps(limit: 61, order_by: [{createdAt: asc}, {id: asc}]) { action }
  }
}`;

export function minimalBoardContext(board: FacilitationBoard) {
  const clip = (value: string, limit: number) =>
    value.length > limit ? `${Array.from(value).slice(0, limit).join("")}…` : value;
  const topics = new Map(board.topics.slice(0, 60).map(({ id, name }) => [id, clip(name, 100)]));
  const snapshot = {
    question: board.text,
    partial:
      board.answers.length > 60 ||
      board.topics.length > 60 ||
      board.followUps.length > 60 ||
      board.topics.some(({ name }) => name.length > 100) ||
      board.answers.some(({ text }) => text.length > 280) ||
      board.followUps.some(({ action }) => action.length > 150),
    cards: board.answers.slice(0, 60).map(({ text, assignment }, index) => ({
      ref: `Card ${index + 1}`,
      text: clip(text, 280),
      theme: assignment
        ? (topics.get(assignment.topicId) ?? "Theme not included in snapshot")
        : null,
    })),
    themes: [...topics.values()],
    followUps: board.followUps.slice(0, 60).map(({ action }) => clip(action, 150)),
  };
  const encoder = new TextEncoder();
  // Bound the actual serialized text, including JSON escaping and multibyte text.
  while (encoder.encode(JSON.stringify(snapshot)).length > 24_000) {
    const longest = [snapshot.cards, snapshot.followUps, snapshot.themes].sort(
      (left, right) => right.length - left.length,
    )[0];
    if (!longest?.length) break;
    snapshot.partial = true;
    longest.pop();
  }
  return snapshot;
}

export function shownMessage(content: string) {
  try {
    const envelope: unknown = JSON.parse(content);
    if (
      envelope &&
      typeof envelope === "object" &&
      "retroChat" in envelope &&
      envelope.retroChat === 1 &&
      "message" in envelope &&
      typeof envelope.message === "string"
    )
      return envelope.message;
  } catch {
    // Older or manually sent messages may not use the app's envelope.
  }
  return content;
}
