import type { AppRole } from "../../lib/retro-api";
import type { Question } from "../sessions/api";
import { Wall } from "../wall/Wall";

/** A retro's board. Facilitators set questions up on the setup page instead. */
export function Questions(props: {
  name?: string;
  createdAt?: string;
  questions: Question[];
  sessionId: string;
  ended: boolean;
  role: AppRole;
  readOnly?: boolean;
}) {
  return (
    <Wall
      sessionId={props.sessionId}
      name={props.name ?? ""}
      createdAt={props.createdAt ?? ""}
      questions={props.questions}
      ended={props.ended}
      readOnly={props.readOnly ?? false}
    />
  );
}
