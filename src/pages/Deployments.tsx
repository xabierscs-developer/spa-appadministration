import { useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLive } from "../api/live";
import { createRelease, rollback } from "../api/commands";
import { useAuth } from "../api/session";
import { useCatalog, useReleases, useVersions } from "../api/queries";
import type { Operation, Release, VersionInfo } from "../generated/app-hub";
import { t } from "../i18n";
import { ConfirmDialog, Modal } from "../components/Dialog";
import { ActionButton, Async, Badge, Card, EmptyState, EnvBadge, ErrorState, PageHeader, Skeleton, StateBadge, errorMessage } from "../components/ui";
import { formatDateTime, formatRelative, shortDigest, shortSha, splitDeploymentId } from "../lib/format";
import { gate } from "../lib/permissions";

const IMAGE_PATTERN = "[a-z0-9](?:[a-z0-9._\\/]|-)*@sha256:[a-f0-9]{64}";

function useTrackedOperation() {
  const live = useLive();
  const client = useQueryClient();
  return (operation: Operation, label: string) => {
    live.track({ id: operation.id, kind: "deployment", appId: operation.appId, environment: operation.environment, status: operation.status, label });
    void client.invalidateQueries({ queryKey: ["releases"] });
    void client.invalidateQueries({ queryKey: ["catalog"] });
  };
}

function ReleaseForm({ deploymentId, appName }: { deploymentId: string; appName: string }) {
  const { user } = useAuth();
  const track = useTrackedOperation();
  const { environment } = splitDeploymentId(deploymentId);
  const [form, setForm] = useState({ image: "", gitSha: "", ref: "refs/heads/main", runUrl: "" });
  const [confirm, setConfirm] = useState(false);
  const permission = gate(user, "deployer", environment);

  const mutation = useMutation({
    mutationFn: () => createRelease(deploymentId, { image: form.image.trim(), gitSha: form.gitSha.trim(), ref: form.ref.trim(), runUrl: form.runUrl.trim() || undefined }),
    onSuccess: operation => {
      track(operation, t("deploy.labelRelease", { app: appName, env: environment.toUpperCase() }));
      setConfirm(false);
      setForm(current => ({ ...current, image: "", gitSha: "", runUrl: "" }));
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (environment === "pro") setConfirm(true);
    else mutation.mutate();
  };
  const set = (name: keyof typeof form) => (event: { target: { value: string } }) => setForm(current => ({ ...current, [name]: event.target.value }));
  const reason = permission.allowed ? undefined : t("perm.required", { role: t("role.deployer"), env: environment.toUpperCase(), actual: permission.actual ? t(`role.${permission.actual}`) : "—" });

  return (
    <Card title={t("deploy.new")}>
      <form className="stack" onSubmit={submit}>
        <div className="field">
          <label htmlFor="rel-image">{t("deploy.image")}</label>
          <input id="rel-image" className="mono" required pattern={IMAGE_PATTERN} value={form.image} onChange={set("image")} placeholder="ghcr.io/acme/app@sha256:…" autoComplete="off" spellCheck={false} aria-describedby="rel-image-help" />
          <small id="rel-image-help" className="help">{t("deploy.imageHelp")}</small>
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="rel-sha">{t("deploy.gitSha")}</label>
            <input id="rel-sha" className="mono" required pattern="[a-f0-9]{40}" value={form.gitSha} onChange={set("gitSha")} autoComplete="off" spellCheck={false} />
          </div>
          <div className="field">
            <label htmlFor="rel-ref">{t("deploy.ref")}</label>
            <input id="rel-ref" required maxLength={255} value={form.ref} onChange={set("ref")} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="rel-run">{t("deploy.runUrl")}</label>
          <input id="rel-run" type="url" value={form.runUrl} onChange={set("runUrl")} placeholder="https://github.com/…/actions/runs/…" />
        </div>
        {mutation.isError && !confirm && <p className="form-error" role="alert">{errorMessage(mutation.error)}</p>}
        <div><ActionButton type="submit" variant="primary" disabledReason={reason} busy={mutation.isPending && !confirm}>{t("deploy.submit")}</ActionButton></div>
      </form>
      <ConfirmDialog
        open={confirm}
        title={t("deploy.confirmTitle", { app: appName, env: environment.toUpperCase() })}
        description={t("deploy.confirmBody", { image: shortDigest(form.image) })}
        confirmLabel={t("deploy.submit")}
        busy={mutation.isPending}
        error={mutation.isError ? errorMessage(mutation.error) : ""}
        onCancel={() => { setConfirm(false); mutation.reset(); }}
        onConfirm={() => mutation.mutate()}
      />
    </Card>
  );
}

function Compare({ label, current, target }: { label: string; current?: string | null; target?: string | null }) {
  const different = (current ?? "") !== (target ?? "");
  return (
    <tr data-diff={different || undefined}>
      <th scope="row">{label}</th>
      <td className="mono">{current || "—"}</td>
      <td className="mono">{target || "—"}{different && <span className="sr-only"> ({t("rollback.differs")})</span>}</td>
    </tr>
  );
}

function RollbackDialog({ open, deploymentId, appName, target, versions, onClose }: {
  open: boolean; deploymentId: string; appName: string; target?: Release; versions: VersionInfo[]; onClose: () => void;
}) {
  const track = useTrackedOperation();
  const [reason, setReason] = useState("");
  const { environment } = splitDeploymentId(deploymentId);
  const current = versions.find(version => version.current);
  const targetVersion = target ? versions.find(version => version.image === target.image) : versions.find(version => !version.current && version.releaseId);
  const mutation = useMutation({
    mutationFn: () => rollback(deploymentId, target?.id ?? targetVersion?.releaseId, reason),
    onSuccess: operation => { track(operation, t("rollback.label", { app: appName, env: environment.toUpperCase() })); setReason(""); onClose(); },
  });
  const targetImage = target?.image ?? targetVersion?.image;
  const sameAsCurrent = !!targetImage && current?.image === targetImage;

  return (
    <Modal open={open} onClose={() => { mutation.reset(); onClose(); }} title={t("rollback.title", { app: appName, env: environment.toUpperCase() })} wide>
      <form className="stack" onSubmit={event => { event.preventDefault(); mutation.mutate(); }}>
        <p className="modal-text">{t("rollback.help")}</p>
        <div className="table-scroll">
          <table className="data compare">
            <caption className="sr-only">{t("rollback.compare")}</caption>
            <thead><tr><th scope="col"><span className="sr-only">{t("rollback.field")}</span></th><th scope="col">{t("rollback.current")}</th><th scope="col">{t("rollback.target")}</th></tr></thead>
            <tbody>
              <Compare label={t("apps.version")} current={current?.version} target={targetVersion?.version} />
              <Compare label={t("apps.digest")} current={shortDigest(current?.image)} target={shortDigest(targetImage)} />
              <Compare label={t("deploy.gitSha")} current={shortSha(current?.gitSha)} target={shortSha(target?.gitSha ?? targetVersion?.gitSha)} />
              <Compare label={t("apps.deployedAt")} current={formatDateTime(current?.lastDeployedAt ?? current?.firstDeployedAt)} target={formatDateTime(targetVersion?.lastDeployedAt ?? targetVersion?.firstDeployedAt ?? target?.createdAt)} />
            </tbody>
          </table>
        </div>
        {!targetImage && <p className="callout" data-tone="warn">{t("rollback.noPrevious")}</p>}
        {sameAsCurrent && <p className="callout" data-tone="warn">{t("rollback.same")}</p>}
        <div className="field">
          <label htmlFor="rb-reason">{t("rollback.reason")}</label>
          <textarea id="rb-reason" className="autosize" maxLength={500} value={reason} onChange={event => setReason(event.target.value)} />
        </div>
        {mutation.isError && <p className="form-error" role="alert">{errorMessage(mutation.error)}</p>}
        <div className="modal-actions">
          <button type="button" className="btn" autoFocus onClick={() => { mutation.reset(); onClose(); }}>{t("common.cancel")}</button>
          <ActionButton type="submit" variant="danger" busy={mutation.isPending} disabledReason={!targetImage ? t("rollback.noPrevious") : sameAsCurrent ? t("rollback.same") : undefined}>{t("rollback.submit")}</ActionButton>
        </div>
      </form>
    </Modal>
  );
}

function ReleaseHistory({ deploymentId, appName }: { deploymentId: string; appName: string }) {
  const { user } = useAuth();
  const releases = useReleases(deploymentId);
  const versions = useVersions(deploymentId);
  const { environment } = splitDeploymentId(deploymentId);
  const [target, setTarget] = useState<Release | "previous" | undefined>();
  const permission = gate(user, "deployer", environment);
  const items = releases.data?.pages.flatMap(page => page.items) ?? [];
  const reason = permission.allowed ? undefined : t("perm.required", { role: t("role.deployer"), env: environment.toUpperCase(), actual: permission.actual ? t(`role.${permission.actual}`) : "—" });
  const currentImage = versions.data?.find(version => version.current)?.image;

  return (
    <Card title={t("deploy.history")} actions={<ActionButton disabledReason={reason} onClick={() => setTarget("previous")}>{t("rollback.previous")}</ActionButton>}>
      {releases.isPending && <div className="stack"><Skeleton height="2.4rem" /><Skeleton height="2.4rem" /><Skeleton height="2.4rem" /></div>}
      {releases.isError && <ErrorState error={releases.error} onRetry={() => void releases.refetch()} />}
      {releases.isSuccess && items.length === 0 && <EmptyState title={t("deploy.empty")} hint={t("deploy.emptyHint")} />}
      {items.length > 0 && (
        <div className="table-scroll">
          <table className="data responsive">
            <caption className="sr-only">{t("deploy.history")}</caption>
            <thead><tr><th scope="col">{t("deploy.when")}</th><th scope="col">{t("deploy.status")}</th><th scope="col">{t("apps.digest")}</th><th scope="col">{t("deploy.commit")}</th><th scope="col">{t("deploy.by")}</th><th scope="col"><span className="sr-only">{t("apps.actions")}</span></th></tr></thead>
            <tbody>
              {items.map(release => (
                <tr key={release.id}>
                  <td data-label={t("deploy.when")}><time dateTime={release.createdAt} title={formatDateTime(release.createdAt)}>{formatRelative(release.createdAt)}</time></td>
                  <td data-label={t("deploy.status")}><StateBadge state={release.status} />{release.kind === "rollback" && <Badge tone="warn" dot={false}>{t("deploy.rollback")}</Badge>}</td>
                  <td data-label={t("apps.digest")} className="mono">{shortDigest(release.image)}{currentImage === release.image && <Badge tone="accent" dot={false}>{t("deploy.current")}</Badge>}</td>
                  <td data-label={t("deploy.commit")} className="mono">{release.runUrl ? <a href={release.runUrl} target="_blank" rel="noreferrer noopener">{shortSha(release.gitSha)}</a> : shortSha(release.gitSha)}{release.ref && <span className="muted block">{release.ref}</span>}</td>
                  <td data-label={t("deploy.by")}>{release.requestedBy}</td>
                  <td>
                    {(release.status === "succeeded" || release.status === "rolled_back") && currentImage !== release.image && (
                      <ActionButton className="small" disabledReason={reason} onClick={() => setTarget(release)}>{t("rollback.to")}</ActionButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {releases.hasNextPage && <div className="table-foot"><button type="button" className="btn" disabled={releases.isFetchingNextPage} onClick={() => void releases.fetchNextPage()}>{releases.isFetchingNextPage ? t("common.loading") : t("common.loadMore")}</button></div>}
      <RollbackDialog open={target !== undefined} deploymentId={deploymentId} appName={appName} target={target === "previous" ? undefined : target} versions={versions.data ?? []} onClose={() => setTarget(undefined)} />
    </Card>
  );
}

export default function Deployments() {
  const catalog = useCatalog();
  const [params, setParams] = useSearchParams();
  const deployments = useMemo(() => (catalog.data?.pages.flatMap(page => page.items) ?? []).flatMap(app => app.deployments.map(deployment => ({ id: deployment.id, appName: app.name }))), [catalog.data]);
  const selected = params.get("deployment") && deployments.some(item => item.id === params.get("deployment")) ? params.get("deployment")! : deployments[0]?.id;
  const appName = deployments.find(item => item.id === selected)?.appName ?? "";

  return (
    <>
      <PageHeader title={t("nav.deployments")} subtitle={t("deploy.subtitle")} />
      <Async query={catalog} skeleton={<Skeleton height="10rem" />} isEmpty={data => data.pages.every(page => page.items.length === 0)} empty={<EmptyState title={t("apps.empty")} />}>
        {() => (
          <>
            <div className="toolbar">
              <div className="field inline">
                <label htmlFor="dep-select">{t("deploy.deployment")}</label>
                <select id="dep-select" value={selected} onChange={event => setParams({ deployment: event.target.value }, { replace: true })}>
                  {deployments.map(item => <option key={item.id} value={item.id}>{item.appName} · {splitDeploymentId(item.id).environment.toUpperCase()}</option>)}
                </select>
              </div>
              {selected && <EnvBadge env={splitDeploymentId(selected).environment} />}
            </div>
            {selected && (
              <div className="split">
                <ReleaseHistory key={selected} deploymentId={selected} appName={appName} />
                <ReleaseForm key={`form-${selected}`} deploymentId={selected} appName={appName} />
              </div>
            )}
          </>
        )}
      </Async>
    </>
  );
}
