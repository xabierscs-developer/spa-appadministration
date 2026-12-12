import { useId, useState, type FormEvent } from "react";
import { useAuth } from "../api/session";
import { isApiError } from "../api/http";
import { ActionButton } from "../components/ui";
import { t } from "../i18n";

export function LoginForm({ compact, defaultUsername = "admin" }: { compact?: boolean; defaultUsername?: string }) {
  const { login } = useAuth();
  const [username, setUsername] = useState(defaultUsername);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await login(username, password);
      setPassword("");
    } catch (failure) {
      if (isApiError(failure) && failure.status === 429) setError(t("auth.tooMany"));
      else if (isApiError(failure) && (failure.status === 401 || failure.status === 403)) setError(t("auth.invalid"));
      else setError(isApiError(failure) && failure.status === 0 ? t("error.network") : t("auth.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="stack" onSubmit={submit} aria-describedby={error ? `${id}-error` : undefined}>
      <div className="field">
        <label htmlFor={`${id}-user`}>{t("auth.username")}</label>
        <input
          id={`${id}-user`}
          type="text"
          value={username}
          required
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          onChange={event => setUsername(event.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={id}>{t("auth.password")}</label>
        <input
          id={id}
          type="password"
          value={password}
          required
          autoFocus
          autoComplete="current-password"
          aria-invalid={error ? true : undefined}
          onChange={event => setPassword(event.target.value)}
        />
      </div>
      {error && <p id={`${id}-error`} className="form-error" role="alert">{error}</p>}
      <div className={compact ? "modal-actions" : undefined}>
        <ActionButton type="submit" variant="primary" busy={busy} className={compact ? undefined : "block"}>{t("auth.submit")}</ActionButton>
      </div>
    </form>
  );
}

export function LoginPage() {
  return (
    <main className="login" id="main">
      <div className="login-card">
        <span className="brand-mark large" aria-hidden="true" />
        <h1>{t("app.name")}</h1>
        <p className="subtitle">{t("auth.subtitle")}</p>
        <LoginForm />
      </div>
    </main>
  );
}
