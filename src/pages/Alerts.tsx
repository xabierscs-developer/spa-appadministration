import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { channels as channelApi } from "../api/commands";
import { useAuth } from "../api/session";
import { useLive } from "../api/live";
import { keys, useAlerts, useChannels } from "../api/queries";
import type { Alert, AlertSeverity, NotificationChannel, NotificationChannelType } from "../generated/app-hub";
import { t } from "../i18n";
import { ConfirmDialog, Modal } from "../components/Dialog";
import { ActionButton, Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton, StateBadge, errorMessage, toneOf } from "../components/ui";
import { formatDateTime, formatRelative } from "../lib/format";
import { roleAtLeast } from "../lib/permissions";

type FieldDef = { key: string; label: string; type: "text" | "url" | "email" | "password"; required?: boolean; secret?: boolean };
const CHANNEL_FIELDS: Record<NotificationChannelType, FieldDef[]> = {
  ntfy: [{ key: "url", label: "URL", type: "url", required: true }, { key: "topic", label: "Topic", type: "text", required: true }, { key: "token", label: "Token", type: "password", secret: true }],
  telegram: [{ key: "botToken", label: "Bot token", type: "password", required: true, secret: true }, { key: "chatId", label: "Chat ID", type: "text", required: true }],
  email: [{ key: "to", label: "Para", type: "email", required: true }, { key: "from", label: "De", type: "email" }, { key: "smtpHost", label: "SMTP", type: "text" }],
  webhook: [{ key: "url", label: "URL", type: "url", required: true }, { key: "secret", label: "Secret", type: "password", secret: true }],
};
const SEVERITIES: AlertSeverity[] = ["info", "warning", "critical"];

function AlertTable({ alerts }: { alerts: Alert[] }) {
  return (
    <div className="table-scroll">
      <table className="data responsive">
        <caption className="sr-only">{t("nav.alerts")}</caption>
        <thead><tr><th scope="col">{t("alerts.severity")}</th><th scope="col">{t("alerts.name")}</th><th scope="col">{t("deploy.status")}</th><th scope="col">{t("alerts.since")}</th><th scope="col">{t("alerts.until")}</th></tr></thead>
        <tbody>
          {alerts.map(alert => (
            <tr key={`${alert.id}-${alert.startsAt}`}>
              <td data-label={t("alerts.severity")}><Badge tone={toneOf(alert.severity)}>{t(`severity.${alert.severity}`)}</Badge></td>
              <td data-label={t("alerts.name")}><strong>{alert.name}</strong>{alert.summary && <span className="muted block">{alert.summary}</span>}{alert.deploymentId && <span className="muted mono block">{alert.deploymentId}</span>}</td>
              <td data-label={t("deploy.status")}><StateBadge state={alert.status} /></td>
              <td data-label={t("alerts.since")}><time dateTime={alert.startsAt} title={formatDateTime(alert.startsAt)}>{formatRelative(alert.startsAt)}</time></td>
              <td data-label={t("alerts.until")}>{alert.endsAt ? <time dateTime={alert.endsAt}>{formatDateTime(alert.endsAt)}</time> : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AlertsPanel() {
  const [status, setStatus] = useState<"firing" | "all">("firing");
  const [severity, setSeverity] = useState<"" | AlertSeverity>("");
  const alerts = useAlerts(status, severity);
  const items = alerts.data?.pages.flatMap(page => page.items) ?? [];
  return (
    <Card title={t("alerts.title")} actions={
      <div className="inline-controls">
        <fieldset className="segmented">
          <legend className="sr-only">{t("alerts.view")}</legend>
          <label><input type="radio" name="alert-status" checked={status === "firing"} onChange={() => setStatus("firing")} /><span>{t("alerts.active")}</span></label>
          <label><input type="radio" name="alert-status" checked={status === "all"} onChange={() => setStatus("all")} /><span>{t("alerts.history")}</span></label>
        </fieldset>
        <div className="field inline">
          <label htmlFor="alert-sev">{t("alerts.severity")}</label>
          <select id="alert-sev" value={severity} onChange={event => setSeverity(event.target.value as "" | AlertSeverity)}>
            <option value="">{t("common.all")}</option>
            {SEVERITIES.map(value => <option key={value} value={value}>{t(`severity.${value}`)}</option>)}
          </select>
        </div>
      </div>
    }>
      {alerts.isPending && <div className="stack"><Skeleton height="2.4rem" /><Skeleton height="2.4rem" /></div>}
      {alerts.isError && <ErrorState error={alerts.error} onRetry={() => void alerts.refetch()} />}
      {alerts.isSuccess && items.length === 0 && <EmptyState icon={status === "firing" ? "✓" : "∅"} title={status === "firing" ? t("alerts.noneFiring") : t("alerts.noneHistory")} hint={status === "firing" ? t("alerts.noneFiringHint") : undefined} />}
      {items.length > 0 && <AlertTable alerts={items} />}
      {alerts.hasNextPage && <div className="table-foot"><button type="button" className="btn" disabled={alerts.isFetchingNextPage} onClick={() => void alerts.fetchNextPage()}>{t("common.loadMore")}</button></div>}
    </Card>
  );
}

function ChannelForm({ channel, onClose }: { channel?: NotificationChannel; onClose: () => void }) {
  const client = useQueryClient();
  const live = useLive();
  const [name, setName] = useState(channel?.name ?? "");
  const [type, setType] = useState<NotificationChannelType>(channel?.type ?? "ntfy");
  const [enabled, setEnabled] = useState(channel?.enabled ?? true);
  const [minSeverity, setMinSeverity] = useState<AlertSeverity>(channel?.minSeverity ?? "warning");
  const [config, setConfig] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(channel?.config ?? {}).map(([key, value]) => [key, value === "********" ? "" : String(value ?? "")])));

  const mutation = useMutation({
    mutationFn: () => {
      const clean: Record<string, string> = {};
      for (const field of CHANNEL_FIELDS[type]) {
        const value = (config[field.key] ?? "").trim();
        if (value) clean[field.key] = value;
      }
      return channel
        ? channelApi.update(channel.id, { name, enabled, minSeverity, config: clean })
        : channelApi.create({ name, type, enabled, minSeverity, config: clean });
    },
    onSuccess: () => { void client.invalidateQueries({ queryKey: keys.channels }); live.notify("ok", t(channel ? "channels.updated" : "channels.created")); onClose(); },
  });

  const submit = (event: FormEvent) => { event.preventDefault(); mutation.mutate(); };
  return (
    <form className="stack" onSubmit={submit}>
      <div className="field"><label htmlFor="ch-name">{t("channels.name")}</label><input id="ch-name" required maxLength={80} value={name} onChange={event => setName(event.target.value)} autoFocus /></div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="ch-type">{t("channels.type")}</label>
          <select id="ch-type" value={type} disabled={!!channel} onChange={event => setType(event.target.value as NotificationChannelType)}>
            {(Object.keys(CHANNEL_FIELDS) as NotificationChannelType[]).map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ch-sev">{t("channels.minSeverity")}</label>
          <select id="ch-sev" value={minSeverity} onChange={event => setMinSeverity(event.target.value as AlertSeverity)}>
            {SEVERITIES.map(value => <option key={value} value={value}>{t(`severity.${value}`)}</option>)}
          </select>
        </div>
      </div>
      {CHANNEL_FIELDS[type].map(field => (
        <div className="field" key={`${type}-${field.key}`}>
          <label htmlFor={`ch-${field.key}`}>{field.label}</label>
          <input id={`ch-${field.key}`} type={field.type} required={field.required && !(channel && field.secret)} autoComplete="off" value={config[field.key] ?? ""} onChange={event => setConfig(current => ({ ...current, [field.key]: event.target.value }))} placeholder={channel && field.secret ? t("channels.secretKeep") : undefined} />
        </div>
      ))}
      <label className="check"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} /> {t("channels.enabled")}</label>
      {mutation.isError && <p className="form-error" role="alert">{errorMessage(mutation.error)}</p>}
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onClose}>{t("common.cancel")}</button>
        <ActionButton type="submit" variant="primary" busy={mutation.isPending}>{t("common.save")}</ActionButton>
      </div>
    </form>
  );
}

function ChannelsPanel() {
  const channels = useChannels();
  const client = useQueryClient();
  const live = useLive();
  const [editing, setEditing] = useState<NotificationChannel | "new" | undefined>();
  const [removing, setRemoving] = useState<NotificationChannel | undefined>();
  const [testing, setTesting] = useState<string | undefined>();

  const test = useMutation({
    mutationFn: (id: string) => { setTesting(id); return channelApi.test(id); },
    onSuccess: result => { live.notify(result.ok ? "ok" : "error", result.ok ? t("channels.testOk") : t("channels.testFail", { detail: result.detail ?? "" })); void client.invalidateQueries({ queryKey: keys.channels }); },
    onError: error => live.notify("error", errorMessage(error)),
    onSettled: () => setTesting(undefined),
  });
  const remove = useMutation({
    mutationFn: (id: string) => channelApi.remove(id),
    onSuccess: () => { setRemoving(undefined); void client.invalidateQueries({ queryKey: keys.channels }); live.notify("ok", t("channels.deleted")); },
  });
  const toggle = useMutation({
    mutationFn: (channel: NotificationChannel) => channelApi.update(channel.id, { enabled: !channel.enabled }),
    onSuccess: () => void client.invalidateQueries({ queryKey: keys.channels }),
    onError: error => live.notify("error", errorMessage(error)),
  });

  return (
    <Card title={t("channels.title")} actions={<ActionButton variant="primary" onClick={() => setEditing("new")}>{t("channels.add")}</ActionButton>}>
      {channels.isPending && <Skeleton height="4rem" />}
      {channels.isError && <ErrorState error={channels.error} onRetry={() => void channels.refetch()} />}
      {channels.isSuccess && channels.data.length === 0 && <EmptyState title={t("channels.empty")} hint={t("channels.emptyHint")} />}
      {channels.isSuccess && channels.data.length > 0 && (
        <div className="table-scroll">
          <table className="data responsive">
            <caption className="sr-only">{t("channels.title")}</caption>
            <thead><tr><th scope="col">{t("channels.name")}</th><th scope="col">{t("channels.type")}</th><th scope="col">{t("channels.minSeverity")}</th><th scope="col">{t("channels.lastTest")}</th><th scope="col"><span className="sr-only">{t("apps.actions")}</span></th></tr></thead>
            <tbody>
              {channels.data.map(channel => (
                <tr key={channel.id}>
                  <th scope="row" data-label={t("channels.name")}>{channel.name}{!channel.enabled && <Badge dot={false}>{t("channels.disabled")}</Badge>}</th>
                  <td data-label={t("channels.type")}>{channel.type}</td>
                  <td data-label={t("channels.minSeverity")}>{t(`severity.${channel.minSeverity}`)}</td>
                  <td data-label={t("channels.lastTest")}>{channel.lastTestAt ? <><Badge tone={channel.lastTestOk ? "ok" : "bad"}>{channel.lastTestOk ? "OK" : t("state.failed")}</Badge> {formatRelative(channel.lastTestAt)}</> : "—"}</td>
                  <td className="row-actions">
                    <ActionButton className="small" busy={testing === channel.id} onClick={() => test.mutate(channel.id)}>{t("channels.test")}</ActionButton>
                    <button type="button" className="btn small" onClick={() => toggle.mutate(channel)}>{channel.enabled ? t("channels.disable") : t("channels.enable")}</button>
                    <button type="button" className="btn small" onClick={() => setEditing(channel)}>{t("common.edit")}</button>
                    <button type="button" className="btn small" data-variant="danger" onClick={() => setRemoving(channel)}>{t("common.delete")}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={editing !== undefined} onClose={() => setEditing(undefined)} title={editing === "new" ? t("channels.add") : t("channels.edit")}>
        {editing !== undefined && <ChannelForm channel={editing === "new" ? undefined : editing} onClose={() => setEditing(undefined)} />}
      </Modal>
      <ConfirmDialog open={!!removing} title={t("channels.deleteTitle", { name: removing?.name ?? "" })} description={t("channels.deleteBody")} confirmLabel={t("common.delete")} tone="danger" busy={remove.isPending} error={remove.isError ? errorMessage(remove.error) : ""}
        onCancel={() => { setRemoving(undefined); remove.reset(); }} onConfirm={() => removing && remove.mutate(removing.id)} />
    </Card>
  );
}

export default function Alerts() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader title={t("nav.alerts")} subtitle={t("alerts.subtitle")} />
      <AlertsPanel />
      {roleAtLeast(user?.role, "admin") ? <ChannelsPanel /> : <Card title={t("channels.title")}><EmptyState icon="🔒" title={t("channels.adminOnly")} /></Card>}
    </>
  );
}
