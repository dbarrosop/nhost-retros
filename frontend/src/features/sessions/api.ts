import type { AppRole } from "../../lib/retro-api";
import { useRetroQuery } from "../../lib/retro-api";

export type RetroSession = { id: string; name: string; ended: boolean; createdAt: string };
export type Question = { id: string; text: string; sessionId: string; createdAt: string };
export const sessionsQuery = `query Sessions {
  retroSessions(order_by: [{createdAt: desc}, {id: desc}]) { id name ended createdAt }
}`;
export const sessionQuery = `query Session($id: uuid!) {
  retroSessions(where: {id: {_eq: $id}}) {
    id name ended createdAt
    questions(order_by: [{createdAt: asc}, {id: asc}]) { id text sessionId createdAt }
  }
}`;
/** Everything the home page cards count, read from what each person can already see. */
export type SessionOverview = RetroSession & {
  questions: {
    id: string;
    answers: {
      id: string;
      text: string;
      author: { id: string; displayName: string | null; email: string | null } | null;
      votes: { userId: string }[];
    }[];
  }[];
  improvements: { id: string; text: string; done: boolean; movedToSessionId: string | null }[];
};
export const sessionsOverviewQuery = `query SessionsOverview {
  retroSessions(order_by: [{createdAt: desc}, {id: desc}]) {
    id name ended createdAt
    questions { id answers { id text author { id displayName email } votes { userId } } }
    improvements(order_by: [{createdAt: asc}, {id: asc}]) { id text done movedToSessionId }
  }
}`;
export const useSessionsOverview = (role: AppRole) =>
  useRetroQuery<{ retroSessions: SessionOverview[] }>(
    role,
    ["sessions-overview"],
    sessionsOverviewQuery,
  );
export const useSessions = (role: AppRole) =>
  useRetroQuery<{ retroSessions: RetroSession[] }>(role, ["sessions"], sessionsQuery);
export const useSession = (role: AppRole, id: string) =>
  useRetroQuery<{ retroSessions: (RetroSession & { questions: Question[] })[] }>(
    role,
    ["session", id],
    sessionQuery,
    { id },
  );
