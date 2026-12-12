import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { t } from "../i18n";
import { ActionButton } from "./ui";

type ModalProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  closedBy?: "any" | "closerequest" | "none";
  wide?: boolean;
  labelledBy?: string;
};

/** <dialog> nativo modal: foco contenido, Esc, ::backdrop y retorno de foco los gestiona el navegador. */
export function Modal({ open, onClose, title, children, closedBy = "closerequest", wide }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="modal"
      data-wide={wide || undefined}
      aria-labelledby={titleId}
      closedby={closedBy}
      onClose={onClose}
      onCancel={event => { if (closedBy === "none") event.preventDefault(); }}
    >
      {open && (
        <div className="modal-body">
          <h1 id={titleId} className="modal-title">{title}</h1>
          {children}
        </div>
      )}
    </dialog>
  );
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type ConfirmProps = {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  tone?: "default" | "danger";
  /** Texto exacto que el usuario debe escribir para habilitar la acción. */
  confirmText?: string;
  /** Pide la contraseña del usuario actual (reautenticación). */
  requirePassword?: boolean;
  busy?: boolean;
  error?: string;
  onConfirm: (values: { password: string }) => void;
  onCancel: () => void;
  children?: ReactNode;
};

export function ConfirmDialog({ open, title, description, confirmLabel, tone = "default", confirmText, requirePassword, busy, error, onConfirm, onCancel, children }: ConfirmProps) {
  return (
    <Modal open={open} onClose={onCancel} title={title}>
      <ConfirmForm {...{ description, confirmLabel, tone, confirmText, requirePassword, busy, error, onConfirm, onCancel }}>{children}</ConfirmForm>
    </Modal>
  );
}

function ConfirmForm({ description, confirmLabel, tone, confirmText, requirePassword, busy, error, onConfirm, onCancel, children }: Omit<ConfirmProps, "open" | "title">) {
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const confirmId = useId();
  const passId = useId();
  const errorId = useId();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    onConfirm({ password });
  };

  return (
    <form className="stack" onSubmit={submit} noValidate={false}>
      {description && <div className="modal-text">{description}</div>}
      {children}
      {confirmText && (
        <div className="field">
          <label htmlFor={confirmId}>{t("confirm.typeToConfirm", { text: confirmText })}</label>
          <input
            id={confirmId}
            className="mono"
            value={typed}
            required
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            pattern={escapeRegex(confirmText)}
            title={t("confirm.typeMismatch", { text: confirmText })}
            onChange={event => {
              setTyped(event.target.value);
              event.target.setCustomValidity(event.target.value === confirmText ? "" : t("confirm.typeMismatch", { text: confirmText }));
            }}
          />
        </div>
      )}
      {requirePassword && (
        <div className="field">
          <label htmlFor={passId}>{t("confirm.password")}</label>
          <input id={passId} type="password" value={password} required autoComplete="current-password" onChange={event => setPassword(event.target.value)} />
        </div>
      )}
      {error && <p id={errorId} className="form-error" role="alert">{error}</p>}
      <div className="modal-actions">
        <button type="button" className="btn" autoFocus onClick={onCancel}>{t("common.cancel")}</button>
        <ActionButton type="submit" variant={tone === "danger" ? "danger" : "primary"} busy={busy}>{confirmLabel}</ActionButton>
      </div>
    </form>
  );
}
