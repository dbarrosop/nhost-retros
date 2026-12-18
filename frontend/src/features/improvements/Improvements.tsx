import { Link } from "@tanstack/react-router";
import { useRetroQuery } from "../../lib/retro-api";
import { useSessions } from "../sessions/api";
import { type ImprovementsResult, improvementsQuery } from "./api";

/** One retro's improvements; the tab count, the list and the groups share it. */
export function useImprovements(sessionId: string) {
  return useRetroQuery<ImprovementsResult>("user", ["improvements", sessionId], improvementsQuery, {
    sessionId,
  });
}

// Where an unfinished item went when a newer retro took it over.

/** "Moved to <retro>", linking there when you can open it. */
export function MovedTo({ sessionId, facilitator }: { sessionId: string; facilitator: boolean }) {
  const sessions = useSessions(facilitator ? "facilitator" : "user");
  const target = sessions.data?.retroSessions.find((retro) => retro.id === sessionId);
  return (
    <span className="todo-tag">
      Moved to{" "}
      {target ? (
        <Link to="/sessions/$sessionId" params={{ sessionId }}>
          {target.name}
        </Link>
      ) : (
        "another retro"
      )}
    </span>
  );
}
