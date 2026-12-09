import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";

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

/** The retro's name, always editable in place. Enter or leaving the field
 * commits it; Escape puts the last saved name back. */
export function NameField({
  value,
  onCommit,
  disabled = false,
  error,
}: {
  value: string;
  onCommit: (name: string) => void;
  disabled?: boolean;
  error?: string;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  const commit = () => {
    const name = text.trim().replace(/\s+/g, " ");
    if (!name) setText(value);
    else if (name !== value) onCommit(name);
  };
  return (
    <div className="name-field">
      <label htmlFor={id} className="small-label">
        Name
      </label>
      <input
        id={id}
        type="text"
        value={text}
        maxLength={120}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setText(value);
        }}
      />
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </div>
  );
}
