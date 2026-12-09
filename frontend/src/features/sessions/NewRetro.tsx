import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { IconButton } from "../../components/IconButton";
import { ParticipantAvatar } from "../../components/ParticipantAvatar";
import { useAuth } from "../../lib/auth";
import { changeFailed, useRetroApi, useRetroQuery } from "../../lib/retro-api";
import { addQuestion } from "../questions/api";
import { useSessions } from "./api";
import { TextForm } from "./controls";
import { createSession, deleteSession, templateQuestions } from "./facilitator-api";
import { ParticipantPicker } from "./ParticipantPicker";
import { addParticipants, type ParticipantAccount } from "./participants-api";
import { monthlyName } from "./Sessions";

const accountsQuery = `query ParticipantAccounts {
  retroParticipantAccounts(order_by: [{displayName: asc}, {email: asc}]) { id displayName email }
}`;

/** A new retro lives only on this page until Save: leaving it creates nothing. */
export function NewRetro() {
  const api = useRetroApi("facilitator");
  const me = useAuth().session?.user?.id;
  const navigate = useNavigate();
  const sessions = useSessions("facilitator");
  const accounts = useRetroQuery<{ retroParticipantAccounts: ParticipantAccount[] }>(
    "facilitator",
    ["participant-accounts"],
    accountsQuery,
  );
  const [name, setName] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [questions, setQuestions] = useState(() =>
    templateQuestions.map((text, index) => ({ key: index, text })),
  );
  const [editing, setEditing] = useState<number | null>(null);
  const [people, setPeople] = useState<ParticipantAccount[]>([]);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const title =
    name ?? monthlyName(sessions.data?.retroSessions.map((session) => session.name) ?? []);
  const available = (accounts.data?.retroParticipantAccounts ?? []).filter(
    (account) => account.id !== me && !people.some((person) => person.id === account.id),
  );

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
      // You're always in a retro you create, so its board opens for you.
      const members = new Set([...(me ? [me] : []), ...people.map((person) => person.id)]);
      if (members.size > 0)
        await api.request(addParticipants, {
          objects: [...members].map((userId) => ({ sessionId, userId })),
        });
      await api.invalidate();
      await navigate({ to: "/sessions/$sessionId", params: { sessionId } });
    } catch {
      // Don't leave half a retro behind.
      if (sessionId) await api.request(deleteSession, { id: sessionId }).catch(() => {});
      setFailed(true);
      setSaving(false);
    }
  };

  return (
    <div className="setup-page">
      <Link className="quiet-link setup-back" to="/facilitate">
        ← All retrospectives
      </Link>
      <header className="setup-header">
        <div className="setup-title">
          {renaming ? (
            <TextForm
              label="Rename session"
              draftKey="New retro name"
              maximum={120}
              initial={title}
              submit="Save"
              focusOnMount
              inline
              onCancel={() => setRenaming(false)}
              onSave={async (text) => {
                setName(text);
                setRenaming(false);
              }}
            />
          ) : (
            <h1 id="session-title" tabIndex={-1}>
              {title}
            </h1>
          )}
          <p className="session-meta">
            <span className="session-state ended">Not saved yet</span>
          </p>
        </div>
        {!renaming && (
          <fieldset className="title-actions" aria-label="Session actions">
            <IconButton label="Rename session" icon="edit" onClick={() => setRenaming(true)} />
          </fieldset>
        )}
      </header>
      <div className="session-layout">
        <section className="questions-section setup-card" aria-labelledby="questions-title">
          <h2 id="questions-title">
            Questions
            {questions.length > 0 && <span className="count-badge">{questions.length}</span>}
          </h2>
          <ol className="question-list">
            {questions.map((question, index) => (
              <li
                key={question.key}
                className={`question-item${editing === question.key ? " editing" : ""}`}
              >
                <span className="question-number" aria-hidden="true">
                  {index + 1}
                </span>
                {editing === question.key ? (
                  <div className="question-content">
                    <TextForm
                      label={`Edit question ${index + 1}`}
                      draftKey={`new-question:${question.key}`}
                      initial={question.text}
                      inline
                      maximum={500}
                      submit="Save"
                      focusOnMount
                      onCancel={() => setEditing(null)}
                      onSave={async (text) => {
                        setQuestions((list) =>
                          list.map((q) => (q.key === question.key ? { ...q, text } : q)),
                        );
                        setEditing(null);
                      }}
                    />
                  </div>
                ) : (
                  <>
                    <h3 className="question-content">{question.text}</h3>
                    <fieldset
                      className="title-actions"
                      aria-label={`Actions for question ${index + 1}`}
                    >
                      <IconButton
                        label={`Edit question ${index + 1}`}
                        icon="edit"
                        onClick={() => setEditing(question.key)}
                      />
                      <IconButton
                        label={`Delete question ${index + 1}`}
                        icon="delete"
                        danger
                        onClick={() =>
                          setQuestions((list) => list.filter((q) => q.key !== question.key))
                        }
                      />
                    </fieldset>
                  </>
                )}
              </li>
            ))}
          </ol>
          <div className="add-question">
            <TextForm
              label="Add a question"
              draftKey="New retro question"
              inline
              maximum={500}
              submit="Add"
              onSave={async (text) => {
                setQuestions((list) => [
                  ...list,
                  { key: Math.max(-1, ...list.map((q) => q.key)) + 1, text },
                ]);
              }}
            />
          </div>
        </section>
        <section className="participants-panel" aria-labelledby="new-participants-title">
          <div className="participants-header">
            <h2 id="new-participants-title">
              Participants
              <span className="count-badge">{people.length}</span>
            </h2>
            {available.length > 0 && (
              <button
                className="add-all-button"
                type="button"
                onClick={() => setPeople((list) => [...list, ...available])}
              >
                Add all
              </button>
            )}
          </div>
          {people.length === 0 ? (
            <p className="field-hint">No one yet.</p>
          ) : (
            <ul className="participant-list" aria-label="Session participants">
              {people.map((person) => {
                const label = person.displayName || person.email;
                return (
                  <li key={person.id}>
                    <div className="participant-identity">
                      <ParticipantAvatar name={label} />
                      <span className="participant-label">
                        <span className="participant-name" title={person.email}>
                          {label}
                        </span>
                      </span>
                    </div>
                    <IconButton
                      label={`Remove ${person.email}`}
                      icon="close"
                      danger
                      onClick={() => setPeople((list) => list.filter((p) => p.id !== person.id))}
                    />
                  </li>
                );
              })}
            </ul>
          )}
          {available.length > 0 && (
            <ParticipantPicker
              accounts={available}
              disabled={false}
              onAdd={async (account) => setPeople((list) => [...list, account])}
            />
          )}
        </section>
      </div>
      {failed && <p role="alert">{changeFailed}</p>}
      <footer className="setup-footer">
        <button
          type="button"
          className="primary-link"
          aria-label="Save and open board"
          disabled={saving || !sessions.data}
          onClick={() => void save()}
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </footer>
    </div>
  );
}
