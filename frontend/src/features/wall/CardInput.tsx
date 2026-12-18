import { useLayoutEffect, useRef, useState } from "react";

const maximum = 4000;

/** Enter sends, Shift+Enter starts a new line, Escape cancels an edit. */
export function CardInput({
  label,
  initial = "",
  placeholder,
  submit,
  autoFocus = false,
  big = false,
  onSend,
  onCancel,
  onTextChange,
}: {
  label: string;
  initial?: string;
  placeholder?: string;
  submit: string;
  autoFocus?: boolean;
  big?: boolean;
  onSend: (text: string) => Promise<unknown>;
  onCancel?: () => void;
  /** Tells the parent whether there is unsent text. */
  onTextChange?: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 200)}px`;
  });
  const send = async () => {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setFailed(false);
    try {
      await onSend(value);
      setText("");
      onTextChange?.("");
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
      field.current?.focus();
    }
  };
  return (
    <form
      className={`card-input ${big ? "big" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <textarea
        ref={field}
        rows={1}
        aria-label={label}
        placeholder={placeholder}
        value={text}
        maxLength={maximum}
        // biome-ignore lint/a11y/noAutofocus: the input is the point of this screen.
        autoFocus={autoFocus}
        onChange={(event) => {
          setText(event.target.value);
          onTextChange?.(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send();
          }
          if (event.key === "Escape") onCancel?.();
        }}
      />
      {big ? (
        <button
          type="submit"
          className="card-input-send"
          aria-label={submit}
          title={submit}
          disabled={sending || !text.trim()}
        >
          <SendIcon />
        </button>
      ) : (
        // Editing in a card: the field takes the full width, buttons below it.
        <div className="card-input-actions">
          {onCancel && (
            <button type="button" className="secondary-button" onClick={onCancel}>
              Cancel
            </button>
          )}
          <button type="submit" className="primary-link" disabled={sending || !text.trim()}>
            {sending ? "Saving…" : submit}
          </button>
        </div>
      )}
      {failed && (
        <p role="alert" className="form-error">
          Couldn’t save. Try again.
        </p>
      )}
    </form>
  );
}

function SendIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 16V4M5 9l5-5 5 5" />
    </svg>
  );
}
