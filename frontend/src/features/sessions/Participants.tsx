import { useState } from "react";
import { useAuth } from "../../lib/auth";
import { readFailed, useRetroQuery } from "../../lib/retro-api";
import { Confirmation, useChange } from "./controls";
import {
  addParticipant,
  addParticipants,
  type ParticipantAccount,
  type ParticipantsResult,
  participantsQuery,
  removeParticipant,
} from "./participants-api";
import { PeopleTiles, SetupSection } from "./SetupParts";

/** Who takes part in a saved retro: click people in or out. Adding is instant;
 * taking someone out asks first, since they lose the board. */
export function Participants({ sessionId, ended }: { sessionId: string; ended: boolean }) {
  const query = useRetroQuery<ParticipantsResult>(
    "facilitator",
    ["participants", sessionId],
    participantsQuery,
    { sessionId },
  );
  const change = useChange("facilitator");
  const me = useAuth().session?.user?.id;
  const [removing, setRemoving] = useState<ParticipantAccount | null>(null);
  const session = query.data?.retroSessions[0];
  const participants = session?.participants ?? [];
  const selected = new Set(participants.map((participant) => participant.userId));
  // Everyone eligible, plus anyone still enrolled whose account left the roster.
  const accounts: ParticipantAccount[] = [
    ...(query.data?.retroParticipantAccounts ?? []),
    ...participants
      .filter((p) => !(query.data?.retroParticipantAccounts ?? []).some((a) => a.id === p.userId))
      .map((p) => ({
        id: p.userId,
        displayName: p.account?.displayName ?? "Unavailable account",
        email: p.account?.email ?? "",
      })),
  ];
  const missing = accounts.filter((account) => !selected.has(account.id));
  const busy = query.isError || change.isPending;
  return (
    <SetupSection
      title="Participants"
      count={session ? participants.length : undefined}
      aside={
        session &&
        missing.length > 0 && (
          <button
            className="add-all-button"
            type="button"
            disabled={busy}
            onClick={() =>
              change.mutateAsync({
                query: addParticipants,
                variables: {
                  objects: missing.map((account) => ({ sessionId, userId: account.id })),
                },
                field: "insertRetroSessionParticipants",
              })
            }
          >
            Select all
          </button>
        )
      }
    >
      {() => (
        <>
          {query.isError && <p role="alert">{readFailed}</p>}
          {query.isPending ? (
            <p role="status" className="field-hint">
              Loading participants…
            </p>
          ) : query.isError ? null : !session ? (
            <p className="field-hint">Session unavailable.</p>
          ) : (
            <PeopleTiles
              accounts={accounts}
              selected={selected}
              disabled={busy}
              // In a saved retro you can take yourself out too; only new ones keep you in.
              me={undefined}
              onToggle={(account, on) => {
                if (on)
                  void change
                    .mutateAsync({
                      query: addParticipant,
                      variables: { sessionId, userId: account.id },
                      field: "insertRetroSessionParticipants",
                    })
                    .catch(() => {});
                else setRemoving(account);
              }}
            />
          )}
          {removing && (
            <Confirmation
              title={`Remove ${removing.displayName || removing.email}?`}
              description={
                removing.id === me
                  ? "You'll lose this retro's board until you add yourself again. Your cards stay."
                  : ended
                    ? "They will lose access to this session and their cards. Their saved responses will remain visible to facilitators and enrolled participants."
                    : "They will lose access to this session and their cards. Their saved responses will remain visible to facilitators."
              }
              label="Remove"
              danger
              onConfirm={() =>
                change.mutateAsync({
                  query: removeParticipant,
                  variables: { sessionId, userId: removing.id },
                  field: "deleteRetroSessionParticipants",
                })
              }
              onClose={() => {
                const id = removing.id;
                setRemoving(null);
                // Back to the person's tile, wherever the dialog was opened from.
                document.querySelector<HTMLElement>(`[data-person="${id}"]`)?.focus();
              }}
            />
          )}
        </>
      )}
    </SetupSection>
  );
}
