import { useId, useRef } from "react";
import { ParticipantAvatar } from "../../components/ParticipantAvatar";
import { readFailed, useRetroQuery } from "../../lib/retro-api";
import { ConfirmAction, useChange } from "./controls";
import { ParticipantPicker } from "./ParticipantPicker";
import {
  addParticipant,
  addParticipants,
  type ParticipantsResult,
  participantsQuery,
  removeParticipant,
} from "./participants-api";

export function Participants({ sessionId, ended }: { sessionId: string; ended: boolean }) {
  const query = useRetroQuery<ParticipantsResult>(
    "facilitator",
    ["participants", sessionId],
    participantsQuery,
    { sessionId },
  );
  const change = useChange("facilitator");
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const session = query.data?.retroSessions[0];
  const participants = session?.participants ?? [];
  const available = (query.data?.retroParticipantAccounts ?? []).filter(
    (account) => !participants.some((p) => p.userId === account.id),
  );
  const busy = query.isError || change.isPending;
  return (
    <section className="participants-panel" aria-labelledby={headingId}>
      <div className="participants-header">
        <h2 id={headingId} ref={heading} tabIndex={-1}>
          Participants
          {session && <span className="count-badge">{participants.length}</span>}
        </h2>
        {session && available.length > 0 && (
          <button
            className="add-all-button"
            type="button"
            disabled={busy}
            onClick={() =>
              change.mutateAsync({
                query: addParticipants,
                variables: {
                  objects: available.map((account) => ({ sessionId, userId: account.id })),
                },
                field: "insertRetroSessionParticipants",
              })
            }
          >
            Add all
          </button>
        )}
      </div>
      {query.isError && <p role="alert">{readFailed}</p>}
      {query.isPending ? (
        <p role="status" className="field-hint">
          Loading participants…
        </p>
      ) : query.isError ? null : !session ? (
        <p className="field-hint">Session unavailable.</p>
      ) : (
        <>
          {participants.length === 0 ? (
            <p className="field-hint">No one yet.</p>
          ) : (
            <ul className="participant-list" aria-label="Session participants">
              {participants.map(({ userId, account }) => {
                const name = account?.displayName || account?.email || "Unavailable account";
                return (
                  <li key={userId}>
                    <div className="participant-identity">
                      <ParticipantAvatar name={name} />
                      <span className="participant-label">
                        <span className="participant-name" title={account?.email ?? name}>
                          {name}
                        </span>
                      </span>
                    </div>
                    <ConfirmAction
                      label={`Remove ${account?.email || "participant"}`}
                      icon="close"
                      title="Remove participant?"
                      description={
                        ended
                          ? "They will lose access to this session and their cards. Their saved responses will remain visible to facilitators and enrolled participants."
                          : "They will lose access to this session and their cards. Their saved responses will remain visible to facilitators."
                      }
                      disabled={busy}
                      afterConfirm={() => heading.current?.focus()}
                      onConfirm={() =>
                        change.mutateAsync({
                          query: removeParticipant,
                          variables: { sessionId, userId },
                          field: "deleteRetroSessionParticipants",
                        })
                      }
                    />
                  </li>
                );
              })}
            </ul>
          )}
          {available.length > 0 && (
            <ParticipantPicker
              accounts={available}
              disabled={busy}
              onAdd={(account) =>
                change.mutateAsync({
                  query: addParticipant,
                  variables: { sessionId, userId: account.id },
                  field: "insertRetroSessionParticipants",
                })
              }
            />
          )}
        </>
      )}
    </section>
  );
}
