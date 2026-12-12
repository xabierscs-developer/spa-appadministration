import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { hostOperation } from "../api/commands";
import { useLive } from "../api/live";
import { useBackup } from "../api/queries";
import { isApiError } from "../api/http";
import type { HostOperationType } from "../generated/app-hub";
import { t } from "../i18n";
import { ConfirmDialog } from "../components/Dialog";
import { ActionButton, Async, Badge, Card, PageHeader, SkeletonBlock, errorMessage } from "../components/ui";
import { formatBytes, formatDateTime, formatDuration, formatRelative } from "../lib/format";

const OPERATIONS: { id: HostOperationType; danger: boolean }[] = [
  { id: "refresh-images", danger: false },
  { id: "run-backup", danger: false },
  { id: "restore-test", danger: false },
  { id: "docker-prune", danger: true },
  { id: "reboot", danger: true },
  { id: "shutdown", danger: true },
];

export default function Server() {
  const backup = useBackup();
  const live = useLive();
  const client = useQueryClient();
  const [pending, setPending] = useState<HostOperationType | undefined>();
  const [error, setError] = useState("");
  const hostOps = live.operations.filter(op => op.kind === "host");
  const busy = hostOps.some(op => op.status === "queued" || op.status === "running");

  const mutation = useMutation({
    mutationFn: ({ operation, password }: { operation: HostOperationType; password: string }) => hostOperation({ operation, confirm: operation, reauthPassword: password }),
    onSuccess: (op, { operation }) => {
      live.track({ id: op.id, kind: "host", status: op.status, label: t(`host.op.${operation}`) });
      setPending(undefined);
      setError("");
      void client.invalidateQueries({ queryKey: ["backup"] });
    },
    onError: failure => {
      if (isApiError(failure) && failure.status === 401) setError(t("server.badPassword"));
      else if (isApiError(failure) && failure.status === 429) setError(t("auth.tooMany"));
      else setError(errorMessage(failure));
    },
  });

  const close = () => { setPending(undefined); setError(""); mutation.reset(); };
  const tone = (value: string) => (value === "ok" ? "ok" : value === "stale" ? "warn" : value === "failed" ? "bad" : "neutral") as "ok" | "warn" | "bad" | "neutral";

  return (
    <>
      <PageHeader title={t("nav.server")} subtitle={t("server.subtitle")} />
      <div className="grid-2">
        <Card title={t("server.backups")}>
          <Async query={backup} skeleton={<SkeletonBlock rows={4} />}>
            {data => (
              <dl className="kv">
                <div><dt>{t("backup.status")}</dt><dd><Badge tone={tone(data.status)}>{t(`backup.${data.status}`)}</Badge>{!data.configured && <span className="muted"> · {t("backup.notConfigured")}</span>}</dd></div>
                <div><dt>{t("backup.last")}</dt><dd>{formatDateTime(data.lastBackupAt)}</dd></div>
                <div><dt>{t("backup.age")}</dt><dd>{data.ageSeconds != null ? formatDuration(data.ageSeconds) : "—"}</dd></div>
                <div><dt>{t("backup.size")}</dt><dd>{formatBytes(data.sizeBytes)}</dd></div>
                <div><dt>{t("backup.lastRestore")}</dt><dd>{data.lastRestoreTestAt ? `${formatDateTime(data.lastRestoreTestAt)} (${formatRelative(data.lastRestoreTestAt)})` : "—"}</dd></div>
              </dl>
            )}
          </Async>
        </Card>
        <Card title={t("server.recent")}>
          {hostOps.length === 0
            ? <p className="muted">{t("server.noRecent")}</p>
            : <ul className="plain-list">{hostOps.map(op => (
              <li key={op.id}><Badge tone={op.status === "failed" ? "bad" : op.status === "succeeded" ? "ok" : "info"}>{t(`state.${op.status}`)}</Badge><div><strong>{op.label}</strong>{op.detail && <span className="muted block">{op.detail}</span>}</div></li>
            ))}</ul>}
        </Card>
      </div>
      <Card title={t("server.operations")}>
        <p className="muted">{t("server.operationsHelp")}</p>
        <ul className="op-list">
          {OPERATIONS.map(op => (
            <li key={op.id}>
              <div>
                <strong className="mono">{op.id}</strong>
                <p>{t(`host.opHelp.${op.id}`)}</p>
              </div>
              <ActionButton variant={op.danger ? "danger" : "default"} disabledReason={busy ? t("server.busy") : undefined} onClick={() => setPending(op.id)}>{t(`host.op.${op.id}`)}</ActionButton>
            </li>
          ))}
        </ul>
      </Card>
      <ConfirmDialog
        open={!!pending}
        title={pending ? t("server.confirmTitle", { op: t(`host.op.${pending}`) }) : ""}
        description={pending ? t(`host.opHelp.${pending}`) : undefined}
        confirmLabel={t("server.run")}
        tone={pending && OPERATIONS.find(op => op.id === pending)?.danger ? "danger" : "default"}
        confirmText={pending}
        requirePassword
        busy={mutation.isPending}
        error={error}
        onCancel={close}
        onConfirm={({ password }) => pending && mutation.mutate({ operation: pending, password })}
      >
        {(pending === "reboot" || pending === "shutdown") && <p className="callout" data-tone="warn" role="note">{t("server.interrupts")}</p>}
      </ConfirmDialog>
    </>
  );
}
