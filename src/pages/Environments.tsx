import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { activatePre, deactivatePre } from "../api/commands";
import { useLive } from "../api/live";
import { useAuth } from "../api/session";
import { useEnvironments } from "../api/queries";
import type { EnvironmentStatus } from "../generated/app-hub";
import { t } from "../i18n";
import { ConfirmDialog } from "../components/Dialog";
import { ActionButton, Async, Card, EmptyState, EnvBadge, Meter, PageHeader, SkeletonBlock, StateBadge, errorMessage } from "../components/ui";
import { formatBytes, formatDateTime, formatPercent, formatRelative } from "../lib/format";
import { gate } from "../lib/permissions";

const PRESETS = [30, 60, 240, 1440];

function Resources({ env, all }: { env: EnvironmentStatus; all: EnvironmentStatus[] }) {
  const totalMem = all.reduce((sum, item) => sum + (item.memoryBytes ?? 0), 0);
  const memShare = totalMem > 0 && env.memoryBytes != null ? (env.memoryBytes / totalMem) * 100 : 0;
  return (
    <dl className="kv">
      <div><dt>{t("env.services")}</dt><dd>{env.activeServices}</dd></div>
      <div>
        <dt>{t("host.cpu")}</dt>
        <dd>{formatPercent(env.cpuPercent)}<Meter value={env.cpuPercent ?? 0} max={100} label={`${t("host.cpu")} ${env.environment.toUpperCase()}`} text={formatPercent(env.cpuPercent)} /></dd>
      </div>
      <div>
        <dt>{t("host.memory")}</dt>
        <dd>{formatBytes(env.memoryBytes)}<Meter value={memShare} max={100} label={`${t("host.memory")} ${env.environment.toUpperCase()}`} tone="info" text={formatBytes(env.memoryBytes)} /></dd>
      </div>
      {env.activatedAt && <div><dt>{t("env.activatedAt")}</dt><dd>{formatDateTime(env.activatedAt)}</dd></div>}
      {env.expiresAt && <div><dt>{t("env.expires")}</dt><dd>{formatDateTime(env.expiresAt)} ({formatRelative(env.expiresAt)})</dd></div>}
    </dl>
  );
}

function PreSwitch({ env }: { env: EnvironmentStatus }) {
  const { user } = useAuth();
  const live = useLive();
  const client = useQueryClient();
  const [ttlMode, setTtlMode] = useState<string>("240");
  const [custom, setCustom] = useState("120");
  const [confirmOff, setConfirmOff] = useState(false);
  const permission = gate(user, "operator", "pre");
  const permissionReason = permission.allowed ? undefined : t("perm.required", { role: t("role.operator"), env: "PRE", actual: permission.actual ? t(`role.${permission.actual}`) : "—" });
  const transitioning = env.state === "activating" || env.state === "deactivating" || !!env.activeOperationId;
  const active = env.state === "active";

  const track = (operationId: string, label: string, expected: "active" | "inactive", status: "queued" | "running" | "succeeded" | "failed") => {
    live.track({ id: operationId, kind: "environment", environment: "pre", expected, label, status });
    void client.invalidateQueries({ queryKey: ["environments"] });
  };
  const on = useMutation({
    mutationFn: () => activatePre(ttlMode === "none" ? undefined : ttlMode === "custom" ? Number(custom) : Number(ttlMode)),
    onSuccess: op => track(op.id, t("env.activateLabel"), "active", op.status),
  });
  const off = useMutation({
    mutationFn: () => deactivatePre(),
    onSuccess: op => { track(op.id, t("env.deactivateLabel"), "inactive", op.status); setConfirmOff(false); },
  });

  const submit = (event: FormEvent) => { event.preventDefault(); on.mutate(); };

  return (
    <div className="stack">
      {!active && (
        <form className="stack" onSubmit={submit}>
          <fieldset className="field">
            <legend>{t("env.ttl")}</legend>
            <div className="chips">
              {PRESETS.map(minutes => (
                <label key={minutes} className="chip"><input type="radio" name="ttl" value={minutes} checked={ttlMode === String(minutes)} onChange={() => setTtlMode(String(minutes))} />{minutes >= 60 ? `${minutes / 60} h` : `${minutes} min`}</label>
              ))}
              <label className="chip"><input type="radio" name="ttl" value="custom" checked={ttlMode === "custom"} onChange={() => setTtlMode("custom")} />{t("env.ttlCustom")}</label>
              <label className="chip"><input type="radio" name="ttl" value="none" checked={ttlMode === "none"} onChange={() => setTtlMode("none")} />{t("env.ttlNone")}</label>
            </div>
            {ttlMode === "custom" && (
              <div className="field inline">
                <label htmlFor="ttl-custom">{t("env.ttlMinutes")}</label>
                <input id="ttl-custom" type="number" min={5} max={10080} step={1} required value={custom} onChange={event => setCustom(event.target.value)} aria-describedby="ttl-help" />
                <small id="ttl-help" className="help">{t("env.ttlHelp")}</small>
              </div>
            )}
          </fieldset>
          {on.isError && <p className="form-error" role="alert">{errorMessage(on.error)}</p>}
          <div><ActionButton type="submit" variant="primary" busy={on.isPending} disabledReason={permissionReason ?? (transitioning ? t("action.busy") : undefined)}>{t("env.activate")}</ActionButton></div>
        </form>
      )}
      {active && (
        <div>
          <ActionButton variant="danger" disabledReason={permissionReason ?? (transitioning ? t("action.busy") : undefined)} onClick={() => setConfirmOff(true)}>{t("env.deactivate")}</ActionButton>
        </div>
      )}
      <ConfirmDialog open={confirmOff} title={t("env.deactivateTitle")} description={t("env.deactivateBody")} confirmLabel={t("env.deactivate")} tone="danger" busy={off.isPending} error={off.isError ? errorMessage(off.error) : ""}
        onCancel={() => { setConfirmOff(false); off.reset(); }} onConfirm={() => off.mutate()} />
    </div>
  );
}

export default function Environments() {
  const environments = useEnvironments();
  return (
    <>
      <PageHeader title={t("nav.environments")} subtitle={t("env.subtitle")} />
      <Async query={environments} skeleton={<SkeletonBlock rows={5} />} isEmpty={data => data.length === 0} empty={<EmptyState title={t("env.none")} />}>
        {data => (
          <div className="env-columns">
            {[...data].sort((a, b) => (a.environment === "pro" ? -1 : 1) - (b.environment === "pro" ? -1 : 1)).map(env => (
              <Card key={env.environment} title={<><EnvBadge env={env.environment} /> {env.environment === "pre" ? t("env.preName") : t("env.proName")}</>} actions={<StateBadge state={env.state} label={t(`envstate.${env.state}`)} />}>
                <Resources env={env} all={data} />
                {env.environment === "pre" ? <PreSwitch env={env} /> : <p className="muted">{t("env.proNote")}</p>}
              </Card>
            ))}
          </div>
        )}
      </Async>
    </>
  );
}
