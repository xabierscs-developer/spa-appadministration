import { useId, type ButtonHTMLAttributes, type ReactNode } from "react";
import { t, type Key } from "../i18n";
import { isApiError } from "../api/http";

export type Tone = "ok" | "warn" | "bad" | "info" | "neutral" | "pro" | "pre" | "accent";

export function Badge({ tone = "neutral", children, dot = true, title }: { tone?: Tone; children: ReactNode; dot?: boolean; title?: string }) {
  return <span className="badge" data-tone={tone} title={title}>{dot && <i aria-hidden="true" />}{children}</span>;
}

export const EnvBadge = ({ env }: { env: string }) => <span className="env-badge" data-env={env}>{env.toUpperCase()}</span>;

const stateTone: Record<string, Tone> = {
  running: "ok", healthy: "ok", active: "ok", succeeded: "ok", success: "ok", live: "ok", ok: "ok", resolved: "ok",
  stopped: "neutral", inactive: "neutral", unknown: "neutral", never: "neutral", queued: "info", info: "info", debug: "neutral",
  degraded: "warn", paused: "warn", warning: "warn", warn: "warn", starting: "info", activating: "info", deactivating: "info", stale: "warn", denied: "warn",
  unhealthy: "bad", failed: "bad", failure: "bad", critical: "bad", error: "bad", firing: "bad", rolled_back: "warn",
};
export const toneOf = (state: string): Tone => stateTone[state] ?? "neutral";

export function StateBadge({ state, label }: { state: string; label?: string }) {
  const key = `state.${state}` as Key;
  return <Badge tone={toneOf(state)}>{label ?? t(key)}</Badge>;
}

export const Skeleton = ({ height = "1rem", width = "100%" }: { height?: string; width?: string }) =>
  <span className="skeleton" aria-hidden="true" style={{ blockSize: height, inlineSize: width }} />;

export function SkeletonBlock({ rows = 3, label }: { rows?: number; label?: string }) {
  return (
    <div className="skeleton-block" role="status">
      {Array.from({ length: rows }, (_, index) => <Skeleton key={index} height="1rem" width={`${92 - index * 14}%`} />)}
      <span className="sr-only">{label ?? t("common.loading")}</span>
    </div>
  );
}

export function EmptyState({ title, hint, action, icon = "∅" }: { title: string; hint?: string; action?: ReactNode; icon?: string }) {
  return (
    <div className="empty">
      <span className="empty-icon" aria-hidden="true">{icon}</span>
      <p className="empty-title">{title}</p>
      {hint && <p className="empty-hint">{hint}</p>}
      {action}
    </div>
  );
}

export function errorMessage(error: unknown): string {
  if (isApiError(error)) {
    if (error.status === 0) return t("error.network");
    if (error.status === 403) return t("error.forbidden");
    if (error.status === 503) return t("error.unavailable");
    return error.message;
  }
  return error instanceof Error ? error.message : t("error.generic");
}

export function ErrorState({ error, onRetry, compact }: { error: unknown; onRetry?: () => void; compact?: boolean }) {
  return (
    <div className="error-state" role="alert" data-compact={compact || undefined}>
      <p className="error-title">{t("error.title")}</p>
      <p className="error-detail">{errorMessage(error)}</p>
      {onRetry && <button type="button" className="btn" onClick={onRetry}>{t("common.retry")}</button>}
    </div>
  );
}

type AsyncProps<T> = {
  query: { data: T | undefined; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  children: (data: T) => ReactNode;
  skeleton?: ReactNode;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
};

/** Estados loading / error / empty homogéneos para cualquier consulta. */
export function Async<T>({ query, children, skeleton, isEmpty, empty }: AsyncProps<T>) {
  if (query.isPending) return <>{skeleton ?? <SkeletonBlock />}</>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (query.data === undefined) return null;
  if (isEmpty?.(query.data)) return <>{empty ?? <EmptyState title={t("common.empty")} />}</>;
  return <>{children(query.data)}</>;
}

export function Card({ title, actions, children, className, id, headingLevel = 2 }: {
  title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string; headingLevel?: 2 | 3;
}) {
  const heading = useId();
  const Heading = `h${headingLevel}` as "h2" | "h3";
  return (
    <section className={`card ${className ?? ""}`} aria-labelledby={title ? heading : undefined} id={id}>
      {(title || actions) && (
        <header className="card-head">
          {title && <Heading id={heading}>{title}</Heading>}
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

/**
 * Botón con explicación cuando no está disponible. Usa aria-disabled (sigue siendo enfocable)
 * y un tooltip nativo (popover="hint" + interestfor, posicionado con anchor positioning).
 */
type ActionButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "disabled"> & {
  disabledReason?: string;
  busy?: boolean;
  variant?: "default" | "primary" | "danger" | "ghost";
};

export function ActionButton({ disabledReason, busy, variant = "default", onClick, children, className, type = "button", ...rest }: ActionButtonProps) {
  const id = useId();
  const disabled = !!disabledReason || busy;
  const reasonId = `reason-${id}`;
  return (
    <>
      <button
        {...rest}
        type={type}
        className={`btn ${className ?? ""}`}
        data-variant={variant}
        aria-disabled={disabled || undefined}
        aria-busy={busy || undefined}
        aria-describedby={disabledReason ? reasonId : undefined}
        {...(disabledReason ? { interestfor: reasonId } : {})}
        onClick={event => { if (disabled) { event.preventDefault(); return; } onClick?.(event); }}
      >
        {busy && <span className="spinner" aria-hidden="true" />}
        {children}
      </button>
      {disabledReason && <span id={reasonId} popover="hint" role="tooltip" className="tooltip">{disabledReason}</span>}
    </>
  );
}

export function Hint({ text, children }: { text: string; children: ReactNode }) {
  const id = useId();
  return (
    <>
      <span className="hint-trigger" tabIndex={0} aria-describedby={id} {...{ interestfor: id }}>{children}</span>
      <span id={id} popover="hint" role="tooltip" className="tooltip">{text}</span>
    </>
  );
}

export function Meter({ value, max = 100, label, tone, text }: { value: number | null | undefined; max?: number; label: string; tone?: Tone; text?: string }) {
  const ratio = value == null || max <= 0 ? 0 : Math.min(1, Math.max(0, value / max));
  const auto: Tone = ratio > 0.9 ? "bad" : ratio > 0.75 ? "warn" : "ok";
  return (
    <div className="meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value ?? undefined} aria-valuetext={text}>
      <span className="meter-fill" data-tone={tone ?? auto} style={{ inlineSize: `${(ratio * 100).toFixed(1)}%` }} />
    </div>
  );
}
