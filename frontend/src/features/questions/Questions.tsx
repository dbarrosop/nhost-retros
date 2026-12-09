import type { AppRole } from "../../lib/retro-api";
import type { Question } from "../sessions/api";
import { useBoardKind } from "../wall/BoardSwitch";
import { Wall } from "../wall/Wall";
import { ParticipantQuestions } from "./ParticipantQuestions";

/** A retro's board. Facilitators set questions up on the setup page instead. */
export function Questions({
  questions,
  sessionId,
  ended,
  readOnly = false,
  name,
  createdAt,
}: {
  name?: string;
  createdAt?: string;
  questions: Question[];
  sessionId: string;
  ended: boolean;
  role: AppRole;
  readOnly?: boolean;
}) {
  const kind = useBoardKind();
  const Board = kind === "wall" ? Wall : ParticipantQuestions;
  return (
    <Board
      sessionId={sessionId}
      name={name ?? ""}
      createdAt={createdAt ?? ""}
      questions={questions}
      ended={ended}
      readOnly={readOnly}
    />
  );
}
