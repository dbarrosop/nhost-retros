import { Link } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";
import { flushSync } from "react-dom";
import { IconButton } from "../../components/IconButton";
import { ParticipantAvatar } from "../../components/ParticipantAvatar";
import { ConfirmAction, TextForm } from "./controls";
import type { ParticipantAccount } from "./participants-api";

/** "December retro 1", "January retro 2"…: the month, then a running number. */
export const retroName = (taken: string[], now = new Date()) => {
  const numbers = taken.map((name) => Number(/\bretro (\d+)$/i.exec(name)?.[1] ?? 0));
  const month = now.toLocaleDateString("en", { month: "long" });
  return `${month} retro ${Math.max(0, ...numbers) + 1}`;
};

/** Retrospectives › this retro, at the top of its setup page. */
export function SetupBreadcrumb({ name }: { name: string }) {
  return (
    <nav className="setup-breadcrumb" aria-label="Breadcrumb">
      <ol>
        <li>
          <Link to="/facilitate">Retrospectives</Link>
        </li>
        <li aria-current="page">{name}</li>
      </ol>
    </nav>
  );
}

/** The create and edit page: breadcrumb, title, sections stacked, then the main action. */
export function SetupPage({
  crumb,
  title,
  actions,
  children,
  footer,
}: {
  crumb: string;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="setup-page">
      <SetupBreadcrumb name={crumb} />
      <header className="setup-header">
        <h1 id="session-title" tabIndex={-1}>
          {title}
        </h1>
        {actions}
      </header>
      <div className="setup-sections">{children}</div>
      <footer className="setup-footer">{footer}</footer>
    </div>
  );
}

export function SetupSection({
  title,
  count,
  aside,
  children,
}: {
  title: string;
  count?: number;
  aside?: ReactNode;
  children: (headingId: string) => ReactNode;
}) {
  const id = useId();
  return (
    <section className="setup-section" aria-labelledby={id}>
      <div className="setup-section-head">
        <h2 id={id}>
          {title}
          {count !== undefined && <span className="count-badge">{count}</span>}
        </h2>
        {aside}
      </div>
      {children(id)}
    </section>
  );
}

/** The retro's name. With onCommit it saves on Enter or leaving the field and
 * Escape restores it; with onChange it just reports every keystroke. */
export function NameInput({
  labelledBy,
  value,
  onChange,
  onCommit,
  disabled = false,
  error,
}: {
  labelledBy: string;
  value: string;
  onChange?: (name: string) => void;
  onCommit?: (name: string) => void;
  disabled?: boolean;
  error?: string;
}) {
  const [text, setText] = useState(value);
  const commit = () => {
    if (!onCommit) return;
    const name = text.trim().replace(/\s+/g, " ");
    if (!name) setText(value);
    else if (name !== value) onCommit(name);
  };
  return (
    <>
      <input
        className="name-input"
        type="text"
        aria-labelledby={labelledBy}
        value={text}
        maxLength={120}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        onChange={(event) => {
          setText(event.target.value);
          onChange?.(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape" && onCommit) setText(value);
        }}
      />
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </>
  );
}

export type QuestionDraft = { key: string; text: string };

/** Each question in its own small tile, edited in place; a quiet add field below. */
export function QuestionTiles({
  items,
  locked = false,
  confirmDelete = false,
  onAdd,
  onEdit,
  onDelete,
  draftPrefix,
}: {
  items: QuestionDraft[];
  locked?: boolean;
  /** Saved questions are deleted for good, so they ask first. */
  confirmDelete?: boolean;
  onAdd: (text: string) => Promise<unknown>;
  onEdit: (key: string, text: string) => Promise<unknown>;
  onDelete: (key: string) => Promise<unknown>;
  draftPrefix: string;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  // An unsent new question stays visible (read-only) if the retro ends meanwhile.
  const [adding, setAdding] = useState(false);
  return (
    <>
      {items.length === 0 && <p className="field-hint">No questions yet.</p>}
      <ol className="question-tiles">
        {items.map((item, index) => {
          const number = index + 1;
          return (
            <li key={item.key} className="question-tile">
              <span className="question-number" aria-hidden="true">
                {number}
              </span>
              {editing === item.key ? (
                <div className="question-tile-edit">
                  <TextForm
                    draftKey={`${draftPrefix}:${item.key}`}
                    label={`Edit question ${number}`}
                    initial={item.text}
                    inline
                    maximum={500}
                    submit="Save"
                    focusOnMount
                    disabled={locked}
                    onCancel={() => {
                      // Show the question again before focusing it.
                      flushSync(() => setEditing(null));
                      document.getElementById(`question-${item.key}`)?.focus();
                    }}
                    onSave={async (text) => {
                      await onEdit(item.key, text);
                      setEditing(null);
                    }}
                  />
                </div>
              ) : (
                <>
                  <h3 id={`question-${item.key}`} className="question-tile-text" tabIndex={-1}>
                    {item.text}
                  </h3>
                  {!locked && (
                    <fieldset
                      className="title-actions"
                      aria-label={`Actions for question ${number}`}
                    >
                      <IconButton
                        label={`Edit question ${number}`}
                        icon="edit"
                        onClick={() => setEditing(item.key)}
                      />
                      {confirmDelete ? (
                        <ConfirmAction
                          label={`Delete question ${number}`}
                          icon="delete"
                          title="Delete this question?"
                          description="Only a question without answers or follow-ups can be deleted. This cannot be undone."
                          onConfirm={() => onDelete(item.key)}
                        />
                      ) : (
                        <IconButton
                          label={`Delete question ${number}`}
                          icon="delete"
                          danger
                          onClick={() => void onDelete(item.key)}
                        />
                      )}
                    </fieldset>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
      {(!locked || adding) && (
        <div className="question-add">
          <TextForm
            label="Add a question"
            draftKey={`${draftPrefix}:new`}
            inline
            secondary
            maximum={500}
            submit="Add"
            disabled={locked}
            onDirty={setAdding}
            onSave={async (text) => {
              await onAdd(text);
              setAdding(false);
            }}
          />
        </div>
      )}
    </>
  );
}

/** Everyone who can take part, as tiles you click in or out. */
export function PeopleTiles({
  accounts,
  selected,
  me,
  disabled = false,
  onToggle,
}: {
  accounts: ParticipantAccount[];
  selected: Set<string>;
  me?: string;
  disabled?: boolean;
  onToggle: (account: ParticipantAccount, on: boolean) => void;
}) {
  return (
    <ul className="people-tiles" aria-label="People">
      {accounts.map((account) => {
        const name = account.displayName || account.email;
        const on = selected.has(account.id);
        const you = account.id === me;
        return (
          <li key={account.id}>
            <button
              type="button"
              className="person-tile"
              data-person={account.id}
              aria-pressed={on}
              // You're always in a retro you run, so its board opens for you.
              disabled={disabled || you}
              title={account.email}
              onClick={() => onToggle(account, !on)}
            >
              <ParticipantAvatar name={name} userId={account.id} />
              <span className="person-tile-name">{name}</span>
              {you ? (
                <span className="person-tile-you">You</span>
              ) : (
                <span className="person-tile-check" aria-hidden="true">
                  {on ? "✓" : ""}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
