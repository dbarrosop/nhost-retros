import { useBlocker, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useAuth } from "../../lib/auth";
import { changeFailed, useRetroApi, useRetroQuery } from "../../lib/retro-api";
import { carryOver, unfinishedQuery } from "../improvements/api";
import { addQuestion } from "../questions/api";
import { useSessions } from "./api";
import { Confirmation } from "./controls";
import { createSession, deleteSession, templateQuestions } from "./facilitator-api";
import { addParticipants, type ParticipantAccount } from "./participants-api";
import {
  NameInput,
  PeopleTiles,
  QuestionTiles,
  retroName,
  SetupPage,
  SetupSection,
} from "./SetupParts";

const accountsQuery = `query ParticipantAccounts {
  retroParticipantAccounts(order_by: [{displayName: asc}, {email: asc}]) { id displayName email }
}`;

const template = templateQuestions.map((text, index) => ({ key: `t${index}`, text }));

/** A new retro lives only on this page until Save: leaving it creates nothing,
 * and leaving after changing something asks first. */
export function NewRetro() {
  const api = useRetroApi("facilitator");
  const navigate = useNavigate();
  const me = useAuth().session?.user?.id;
  const sessions = useSessions("facilitator");
  const accounts = useRetroQuery<{ retroParticipantAccounts: ParticipantAccount[] }>(
    "facilitator",
    ["participant-accounts"],
    accountsQuery,
  );
  const [name, setName] = useState<string | null>(null);
  const [questions, setQuestions] = useState(template);
  // Everyone is in by default; the facilitator takes people out.
  const [left, setLeft] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const saved = useRef(false);
  const nextKey = useRef(0);

  const suggested = retroName(sessions.data?.retroSessions.map((session) => session.name) ?? []);
  const title = name?.trim() || suggested;
  const everyone = accounts.data?.retroParticipantAccounts ?? [];
  const others = everyone.filter((account) => account.id !== me);
  const selected = new Set(
    everyone.filter((account) => account.id === me || !left.has(account.id)).map((a) => a.id),
  );
  const dirty =
    name !== null ||
    left.size > 0 ||
    questions.length !== template.length ||
    questions.some((question, index) => question.text !== template[index]?.text);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty && !saved.current,
    enableBeforeUnload: () => dirty && !saved.current,
    withResolver: true,
  });

  const save = async () => {
    setSaving(true);
    setFailed(false);
    let sessionId: string | undefined;
    try {
      const created = await api.request<{
        insertRetroSessions: { returning: { id: string }[] };
      }>(createSession, { name: title });
      sessionId = created.insertRetroSessions.returning[0]?.id;
      if (!sessionId) throw new Error(changeFailed);
      // One at a time, so they keep their order.
      for (const question of questions)
        await api.request(addQuestion, { sessionId, text: question.text });
      const members = new Set([...(me ? [me] : []), ...selected]);
      if (members.size > 0)
        await api.request(addParticipants, {
          objects: [...members].map((userId) => ({ sessionId, userId })),
        });
      // Everything still open from earlier retros comes along, so nobody has to
      // go back and tick old retros. The originals are marked as moved here.
      const open = await api.request<{ retroImprovements: { id: string; text: string }[] }>(
        unfinishedQuery,
        { sessionId },
      );
      if (open.retroImprovements.length > 0)
        await api.request(carryOver, {
          sessionId,
          ids: open.retroImprovements.map((item) => item.id),
          copies: open.retroImprovements.map((item) => ({ sessionId, text: item.text })),
        });
      await api.invalidate();
      saved.current = true;
      await navigate({ to: "/sessions/$sessionId", params: { sessionId } });
    } catch {
      // Don't leave half a retro behind.
      if (sessionId) await api.request(deleteSession, { id: sessionId }).catch(() => {});
      setFailed(true);
      setSaving(false);
    }
  };

  return (
    <SetupPage
      crumb={title}
      title="New retrospective"
      footer={
        <>
          {failed && <p role="alert">{changeFailed}</p>}
          <button
            type="button"
            className="primary-link"
            aria-label="Save and open board"
            disabled={saving || !sessions.data}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <SetupSection title="Name">
        {(id) => (
          <NameInput
            key={sessions.data ? "ready" : "loading"}
            labelledBy={id}
            value={name ?? suggested}
            onChange={setName}
          />
        )}
      </SetupSection>
      <SetupSection title="Questions" count={questions.length}>
        {() => (
          <QuestionTiles
            draftPrefix="new-retro"
            items={questions}
            onAdd={async (text) => {
              nextKey.current += 1;
              setQuestions((list) => [...list, { key: `n${nextKey.current}`, text }]);
            }}
            onEdit={async (key, text) =>
              setQuestions((list) => list.map((q) => (q.key === key ? { ...q, text } : q)))
            }
            onDelete={async (key) => setQuestions((list) => list.filter((q) => q.key !== key))}
          />
        )}
      </SetupSection>
      <SetupSection
        title="Participants"
        count={selected.size}
        aside={
          others.length > 0 &&
          (others.some((account) => !left.has(account.id)) ? (
            <button
              className="add-all-button"
              type="button"
              onClick={() => setLeft(new Set(others.map((account) => account.id)))}
            >
              Deselect all
            </button>
          ) : (
            <button className="add-all-button" type="button" onClick={() => setLeft(new Set())}>
              Select all
            </button>
          ))
        }
      >
        {() =>
          accounts.isPending ? (
            <p className="field-hint">Loading people…</p>
          ) : (
            <PeopleTiles
              accounts={everyone}
              selected={selected}
              me={me}
              onToggle={(account, on) =>
                setLeft((set) => {
                  const next = new Set(set);
                  if (on) next.delete(account.id);
                  else next.add(account.id);
                  return next;
                })
              }
            />
          )
        }
      </SetupSection>
      {blocker.status === "blocked" && (
        <Confirmation
          title="Leave without saving?"
          description="This retro hasn't been created yet. If you leave now, your changes are lost."
          label="Leave"
          danger
          onConfirm={async () => blocker.proceed()}
          onClose={(confirmed) => {
            if (!confirmed) blocker.reset();
          }}
        />
      )}
    </SetupPage>
  );
}
