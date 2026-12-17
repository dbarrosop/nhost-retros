import type { AppRole } from "../../lib/retro-api";
import { useRetroQuery } from "../../lib/retro-api";

export type RetroSession = { id: string; name: string; ended: boolean; createdAt: string };
export type Question = {
  id: string;
  text: string;
  sessionId: string;
  createdAt: string;
  /** Everyone's answers are shown; until then each person sees only their own. */
  revealed?: boolean;
};
export const sessionsQuery = `query Sessions {
  retroSessions(order_by: [{createdAt: desc}, {id: desc}]) { id name ended createdAt }
}`;
export const sessionQuery = `query Session($id: uuid!) {
  retroSessions(where: {id: {_eq: $id}}) {
    id name ended createdAt
    questions(order_by: [{createdAt: asc}, {id: asc}]) { id text sessionId createdAt revealed }
  }
}`;
/** Everything the home page cards count, read from what each person can already see. */
export type SessionOverview = RetroSession & {
  questions: {
    id: string;
    answers: {
      author: { id: string; displayName: string | null; email: string | null } | null;
    }[];
  }[];
  improvements: { id: string; done: boolean }[];
  participants: { userId: string }[];
};
export const sessionsOverviewQuery = `query SessionsOverview {
  retroSessions(order_by: [{createdAt: desc}, {id: desc}]) {
    id name ended createdAt
    questions { id answers { author { id displayName email } } }
    improvements { id done }
    participants { userId }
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
