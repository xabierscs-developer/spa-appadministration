import { useState, type FormEvent } from "react";
import { useAudit, type AuditFilters } from "../api/queries";
import { t, type Key } from "../i18n";
import { Badge, EmptyState, ErrorState, PageHeader, Skeleton, toneOf } from "../components/ui";
import { downloadText, toCsv } from "../lib/csv";
import { formatDateTime } from "../lib/format";

const empty: AuditFilters = { actor: "", action: "", resource: "", result: "", from: "", to: "" };

export default function Audit() {
  const [draft, setDraft] = useState<AuditFilters>(empty);
  const [applied, setApplied] = useState<AuditFilters>(empty);
  const audit = useAudit(applied);
  const items = audit.data?.pages.flatMap(page => page.items) ?? [];
  const set = (name: keyof AuditFilters) => (event: { target: { value: string } }) => setDraft(current => ({ ...current, [name]: event.target.value }));
  const submit = (event: FormEvent) => { event.preventDefault(); setApplied(draft); };
  const reset = () => { setDraft(empty); setApplied(empty); };

  const exportCsv = () => downloadText(
    `auditoria-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.csv`,
    toCsv(
      ["id", "occurredAt", "actor", "actorType", "action", "resource", "result", "sourceIp", "requestId", "details"],
      items.map(event => [event.id, event.occurredAt, event.actor, event.actorType, event.action, event.resource, event.result, event.sourceIp, event.requestId, event.details ?? ""]),
    ),
  );

  return (
    <>
      <PageHeader title={t("nav.audit")} subtitle={t("audit.subtitle")} actions={<button type="button" className="btn" onClick={exportCsv} disabled={items.length === 0}>{t("audit.export", { count: items.length })}</button>} />
      <form className="card filters" onSubmit={submit} role="search" aria-label={t("audit.filters")}>
        <div className="field"><label htmlFor="au-actor">{t("audit.actor")}</label><input id="au-actor" value={draft.actor} onChange={set("actor")} /></div>
        <div className="field"><label htmlFor="au-action">{t("audit.action")}</label><input id="au-action" value={draft.action} onChange={set("action")} placeholder="deployment.release" /></div>
        <div className="field"><label htmlFor="au-resource">{t("audit.resource")}</label><input id="au-resource" value={draft.resource} onChange={set("resource")} placeholder="deployment:app-b:pro" /></div>
        <div className="field">
          <label htmlFor="au-result">{t("audit.result")}</label>
          <select id="au-result" value={draft.result} onChange={set("result")}>
            <option value="">{t("common.all")}</option>
            {["success", "failure", "denied"].map(value => <option key={value} value={value}>{t(`state.${value}` as Key)}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="au-from">{t("audit.from")}</label><input id="au-from" type="datetime-local" value={draft.from} onChange={set("from")} /></div>
        <div className="field"><label htmlFor="au-to">{t("audit.to")}</label><input id="au-to" type="datetime-local" value={draft.to} min={draft.from || undefined} onChange={set("to")} /></div>
        <div className="filter-actions">
          <button type="submit" className="btn" data-variant="primary">{t("audit.apply")}</button>
          <button type="button" className="btn" onClick={reset}>{t("audit.reset")}</button>
        </div>
      </form>

      {audit.isPending && <div className="card stack"><Skeleton height="2.4rem" /><Skeleton height="2.4rem" /><Skeleton height="2.4rem" /></div>}
      {audit.isError && <ErrorState error={audit.error} onRetry={() => void audit.refetch()} />}
      {audit.isSuccess && items.length === 0 && <EmptyState title={t("audit.empty")} hint={t("audit.emptyHint")} />}
      {items.length > 0 && (
        <div className="card table-card">
          <table className="data responsive">
            <caption className="sr-only">{t("nav.audit")}</caption>
            <thead><tr><th scope="col">{t("audit.when")}</th><th scope="col">{t("audit.actor")}</th><th scope="col">{t("audit.action")}</th><th scope="col">{t("audit.resource")}</th><th scope="col">{t("audit.result")}</th><th scope="col">{t("audit.details")}</th></tr></thead>
            <tbody>
              {items.map(event => (
                <tr key={event.id}>
                  <td data-label={t("audit.when")}><time dateTime={event.occurredAt}>{formatDateTime(event.occurredAt)}</time></td>
                  <td data-label={t("audit.actor")}>{event.actor}{event.actorType && <span className="muted block">{event.actorType}</span>}</td>
                  <td data-label={t("audit.action")} className="mono">{event.action}</td>
                  <td data-label={t("audit.resource")} className="mono">{event.resource}</td>
                  <td data-label={t("audit.result")}><Badge tone={toneOf(event.result)}>{t(`state.${event.result}`)}</Badge></td>
                  <td data-label={t("audit.details")}>
                    {(event.details && Object.keys(event.details).length > 0) || event.sourceIp || event.requestId ? (
                      <details className="disclosure inline">
                        <summary>{t("audit.show")}</summary>
                        <pre className="json">{JSON.stringify({ sourceIp: event.sourceIp, requestId: event.requestId, ...event.details }, null, 2)}</pre>
                      </details>
                    ) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="table-foot">
            <span className="muted" aria-live="polite">{t("audit.shown", { count: items.length })}</span>
            {audit.hasNextPage && <button type="button" className="btn" disabled={audit.isFetchingNextPage} onClick={() => void audit.fetchNextPage()}>{audit.isFetchingNextPage ? t("common.loading") : t("common.loadMore")}</button>}
          </div>
        </div>
      )}
    </>
  );
}
