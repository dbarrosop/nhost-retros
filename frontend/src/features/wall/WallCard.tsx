import { type ReactNode, useState } from "react";
import { IconButton } from "../../components/IconButton";
import { ParticipantAvatar } from "../../components/ParticipantAvatar";
import { deleteAnswer, editAnswer, type SharedAnswer } from "../answers/api";
import { ConfirmAction, useChange } from "../sessions/controls";
import { CardInput } from "./CardInput";
import { Votes } from "./Votes";

/** One answer on the wall. In the topic view it also shows who wrote it, and a
 * facilitator can drag it (or pick a group from its menu) to regroup it. */
export function WallCard({
  answer,
  mine,
  me,
  locked,
  showAuthor = false,
  draggable = false,
  extra,
}: {
  answer: SharedAnswer;
  mine: boolean;
  me?: string;
  locked: boolean;
  showAuthor?: boolean;
  draggable?: boolean;
  extra?: ReactNode;
}) {
  const change = useChange("user");
  const [editing, setEditing] = useState(false);
  const author = mine ? "You" : answer.author?.displayName || answer.author?.email || "Someone";
  return (
    <article
      className={`wall-card${mine ? " mine" : ""}${draggable ? " draggable" : ""}`}
      aria-label={mine ? "Your card" : showAuthor ? `Card by ${author}` : undefined}
      data-answer={answer.id}
      draggable={draggable && !editing}
      onDragStart={(event) => {
        event.dataTransfer.setData("application/x-retro-answer", answer.id);
        event.dataTransfer.effectAllowed = "move";
      }}
    >
      {showAuthor && (
        <span className="wall-card-author">
          {/* Your real initials and color, also where the label says "You". */}
          <ParticipantAvatar
            name={answer.author?.displayName || answer.author?.email || author}
            userId={answer.author?.id}
          />
          {author}
        </span>
      )}
      {editing ? (
        <CardInput
          label="Edit your card"
          initial={answer.text}
          submit="Save"
          autoFocus
          onCancel={() => setEditing(false)}
          onSend={async (text) => {
            await change.mutateAsync({
              query: editAnswer,
              variables: { id: answer.id, text },
              field: "updateRetroAnswers",
            });
            setEditing(false);
          }}
        />
      ) : (
        <p className="answer-text">{answer.text}</p>
      )}
      {!editing && (
        <div className="wall-card-foot">
          {/* You can like other people’s cards, not your own. */}
          <Votes answer={answer} me={me} canVote={!locked && !mine} />
          {extra}
          {mine && !locked && (
            <span className="wall-card-actions">
              <IconButton label="Edit card" icon="edit" onClick={() => setEditing(true)} />
              <ConfirmAction
                label="Delete card"
                icon="delete"
                danger
                title="Delete this card?"
                description="It's removed from the board for everyone, with its likes. This can't be undone."
                onConfirm={() =>
                  change.mutateAsync({
                    query: deleteAnswer,
                    variables: { id: answer.id },
                    field: "deleteRetroAnswers",
                  })
                }
              />
            </span>
          )}
        </div>
      )}
    </article>
  );
}
