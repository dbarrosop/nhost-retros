import { onlineManager, useMutation } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { type ActionIconName, IconButton } from "../../components/IconButton";
import { useDrafts } from "../../lib/drafts";
import { type AppRole, changeFailed, requireAffected, useRetroApi } from "../../lib/retro-api";
import { plainText } from "../../lib/text";

export function useChange(role: AppRole) {
  const api = useRetroApi(role);
  return useMutation({
    // Never queue an offline management intent for an unexpected later replay.
    networkMode: "always",
    mutationFn: async ({
      query,
      variables,
      field,
    }: {
      query: string;
      variables: Record<string, unknown>;
      field: string;
    }) => {
      if (!onlineManager.isOnline()) throw new Error(changeFailed);
      const result = await api.request<Record<string, { affected_rows: number }>>(query, variables);
      requireAffected(result[field]);
    },
    onSettled: () => api.invalidate(),
  });
}

export function TextForm({
  label,
  maximum,
  initial = "",
  submit,
  disabled = false,
  multiline = false,
  focusOnMount = false,
  inline = false,
  onSave,
  onCancel,
  onDirty,
  failureMessage = changeFailed,
  blocked = false,
  draftKey = label,
  secondary = false,
}: {
  label: string;
  maximum: number;
  initial?: string;
  submit: string;
  disabled?: boolean;
  multiline?: boolean;
  focusOnMount?: boolean;
  /** One row: input, then the buttons. The label and hint stay for screen readers. */
  inline?: boolean;
  onSave: (text: string) => Promise<unknown>;
  onCancel?: () => void;
  onDirty?: (dirty: boolean) => void;
  failureMessage?: string;
  blocked?: boolean;
  draftKey?: string;
  /** A quiet submit button, for forms that aren't the page's main action. */
  secondary?: boolean;
}) {
  const id = useId();
  useEffect(() => {
    if (focusOnMount) document.getElementById(id)?.focus();
  }, [focusOnMount, id]);
  const drafts = useDrafts();
  const [value, setValue] = useState(() => drafts?.get(draftKey) ?? initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const input = {
    id,
    value,
    disabled,
    readOnly: pending || blocked,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setValue(event.target.value);
      drafts?.set(draftKey, event.target.value);
      onDirty?.(Boolean(event.target.value));
    },
    "aria-describedby": `${id}-hint`,
    required: true,
  };
  return (
    <form
      className={inline ? "text-form text-form-inline" : "text-form"}
      aria-busy={pending}
      onKeyDown={(event) => {
        // Escape backs out of an edit, like the Cancel button.
        if (event.key === "Escape" && onCancel && !pending) {
          event.preventDefault();
          onCancel();
        }
      }}
      onSubmit={async (event) => {
        event.preventDefault();
        if (disabled || pending || blocked) return;
        setError("");
        let text: string;
        try {
          text = plainText(value, maximum);
        } catch (failure) {
          setError((failure as Error).message);
          return;
        }
        setPending(true);
        try {
          await onSave(text);
          drafts?.delete(draftKey);
          setValue("");
        } catch {
          setError(failureMessage);
        } finally {
          setPending(false);
        }
      }}
    >
      <label htmlFor={id} className={inline ? "sr-only" : undefined}>
        {label}
      </label>
      {multiline ? (
        <textarea {...input} rows={3} />
      ) : (
        <input {...input} type="text" placeholder={inline ? label : undefined} />
      )}
      <span id={`${id}-hint`} className={inline ? "sr-only" : "field-hint"}>
        1–{maximum} characters. Plain text only.
      </span>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {disabled && (
        <p className="field-hint">This session is read-only. Your unsaved draft is kept above.</p>
      )}
      <div className="action-row">
        <button
          className={secondary ? "secondary-button" : "primary-link"}
          disabled={disabled}
          aria-disabled={pending || blocked}
          type="submit"
        >
          {pending ? "Saving…" : submit}
        </button>
        {onCancel && (
          <button
            className="secondary-button"
            type="button"
            disabled={pending}
            onClick={() => {
              drafts?.delete(draftKey);
              onCancel();
            }}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export function ConfirmAction({
  label,
  tooltip,
  icon,
  title,
  description,
  onConfirm,
  afterConfirm,
  disabled = false,
  failureMessage = changeFailed,
  danger = false,
}: {
  label: string;
  tooltip?: string;
  icon?: ActionIconName;
  /** The confirm button in the destructive color. */
  danger?: boolean;
  title: string;
  description: string;
  onConfirm: () => Promise<unknown>;
  afterConfirm?: () => void;
  disabled?: boolean;
  failureMessage?: string;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      {icon ? (
        <IconButton
          ref={trigger}
          label={label}
          tooltip={tooltip}
          icon={icon}
          danger
          disabled={disabled}
          onClick={() => setOpen(true)}
        />
      ) : (
        <button
          ref={trigger}
          className="secondary-button"
          type="button"
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          {label}
        </button>
      )}
      {open && (
        <Confirmation
          title={title}
          description={description}
          // The dialog's button says the short action, never the item's text.
          label={tooltip ?? label}
          disabled={disabled}
          failureMessage={failureMessage}
          danger={danger}
          onConfirm={onConfirm}
          onClose={(confirmed) => {
            setOpen(false);
            if (confirmed && afterConfirm) afterConfirm();
            else trigger.current?.focus();
          }}
        />
      )}
    </>
  );
}
export function Confirmation({
  title,
  description,
  label,
  disabled = false,
  failureMessage = changeFailed,
  danger = false,
  onConfirm,
  onClose,
}: {
  title: string;
  description: string;
  label: string;
  disabled?: boolean;
  failureMessage?: string;
  danger?: boolean;
  onConfirm: () => Promise<unknown>;
  onClose: (confirmed: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const finish = (confirmed = false) => {
    // Outside targets are inert until the native modal leaves the top layer.
    ref.current?.close();
    onClose(confirmed);
  };
  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) finish();
      }}
    >
      <h2 id={`${id}-title`}>{title}</h2>
      <p className="dialog-description" id={`${id}-description`}>
        {description}
      </p>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="action-row">
        <button
          className="secondary-button"
          type="button"
          disabled={pending}
          onClick={() => finish()}
        >
          Cancel
        </button>
        <button
          className={danger ? "primary-link danger-button" : "primary-link"}
          type="button"
          disabled={pending || disabled}
          onClick={async () => {
            setPending(true);
            setError("");
            try {
              await onConfirm();
              finish(true);
            } catch {
              setError(failureMessage);
            } finally {
              setPending(false);
            }
          }}
        >
          {pending ? "Saving…" : label}
        </button>
      </div>
    </dialog>
  );
}
