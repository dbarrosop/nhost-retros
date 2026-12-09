import { useState } from "react";
import { ParticipantAvatar } from "../../components/ParticipantAvatar";
import { addVote, removeVote, type SharedAnswer } from "../answers/api";
import { useChange } from "../sessions/controls";

/** Thumbs-up with the count; the names show on hover and to screen readers. */
export function Votes({
  answer,
  me,
  canVote = false,
}: {
  answer: SharedAnswer;
  me?: string;
  canVote?: boolean;
}) {
  const change = useChange("user");
  const [pop, setPop] = useState(0);
  const votes = answer.votes ?? [];
  const mine = !!me && votes.some((vote) => vote.userId === me);
  const names = votes.map((vote) => vote.voter?.displayName || vote.voter?.email || "Someone");
  const who = names.length ? `Voted by ${names.join(", ")}` : "No votes yet";
  if (!canVote && votes.length === 0) return null;
  return (
    <div className="card-votes">
      {canVote && me ? (
        <button
          type="button"
          className="vote-button"
          aria-pressed={mine}
          aria-label={`${mine ? "Remove your vote" : "Vote"}. ${who}`}
          title={who}
          disabled={change.isPending}
          onClick={() => {
            if (!mine) setPop((value) => value + 1);
            void change
              .mutateAsync(
                mine
                  ? {
                      query: removeVote,
                      variables: { answerId: answer.id, userId: me },
                      field: "deleteRetroAnswerVotes",
                    }
                  : {
                      query: addVote,
                      variables: { answerId: answer.id },
                      field: "insertRetroAnswerVotes",
                    },
              )
              .catch(() => {});
          }}
        >
          <ThumbsUp key={pop} popping={pop > 0} />
          {votes.length > 0 && <span aria-hidden="true">{votes.length}</span>}
        </button>
      ) : (
        <span className="vote-count" title={who}>
          <ThumbsUp />
          <span aria-hidden="true">{votes.length}</span>
          <span className="sr-only">{who}</span>
        </span>
      )}
      <span className="voter-avatars" aria-hidden="true">
        {names.slice(0, 5).map((name, index) => (
          // Same avatar, same color as on the person's own card.
          <ParticipantAvatar key={votes[index]?.userId} name={name} userId={votes[index]?.userId} />
        ))}
        {names.length > 5 && <span className="voter-more">+{names.length - 5}</span>}
      </span>
    </div>
  );
}

function ThumbsUp({ popping = false }: { popping?: boolean }) {
  return (
    <svg
      className={`thumbs-up ${popping ? "pop" : ""}`}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M7 10v12" />
      <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
    </svg>
  );
}
