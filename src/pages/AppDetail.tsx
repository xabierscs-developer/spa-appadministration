import { Link, useParams } from "react-router-dom";
import { useCatalogApp, useDependencies, useDeploymentMetrics, useHealth } from "../api/queries";
import { useLive } from "../api/live";
import type { CatalogApplication, CatalogDeployment, Environment } from "../generated/app-hub";
import { t } from "../i18n";
import { CopyButton } from "../components/CopyButton";
import { DependencyGraph } from "../components/DependencyGraph";
import { DeploymentActions } from "../components/DeploymentActions";
import { Async, Badge, Card, EmptyState, EnvBadge, ErrorState, PageHeader, SkeletonBlock, StateBadge, toneOf } from "../components/ui";
import { formatBytes, formatDateTime, formatPercent, formatRate, formatRelative, shortDigest } from "../lib/format";

function HealthChecks({ id }: { id: string }) {
  const health = useHealth(id);
  return (
    <Async query={health} skeleton={<SkeletonBlock rows={2} />} isEmpty={data => data.checks.length === 0} empty={<p className="muted">{t("apps.noChecks")}</p>}>
      {data => (
        <ul className="plain-list compact">
          {data.checks.map(check => (
            <li key={`${check.service ?? ""}-${check.name}`}>
              <Badge tone={toneOf(check.status)}>{t(`health.${check.status}`)}</Badge>
              <div><strong>{check.name}</strong>{check.service && <span className="muted mono"> {check.service}</span>}{check.detail && <span className="muted block">{check.detail}</span>}</div>
              {check.latencyMs != null && <span className="muted">{check.latencyMs} ms</span>}
            </li>
          ))}
        </ul>
      )}
    </Async>
  );
}

function Containers({ id }: { id: string }) {
  const metrics = useDeploymentMetrics(id);
  return (
    <Async query={metrics} skeleton={<SkeletonBlock rows={2} />} isEmpty={data => data.containers.length === 0} empty={<p className="muted">{t("common.noData")}</p>}>
      {data => (
        <div className="table-scroll">
          <table className="data compact">
            <caption className="sr-only">{t("apps.containers")}</caption>
            <thead><tr><th scope="col">{t("apps.service")}</th><th scope="col">{t("host.cpu")}</th><th scope="col">{t("host.memory")}</th><th scope="col">{t("host.network")}</th></tr></thead>
            <tbody>
              {data.containers.map(container => (
                <tr key={container.container}>
                  <th scope="row">{container.service}</th>
                  <td>{formatPercent(container.cpuPercent)}</td>
                  <td>{formatBytes(container.memoryBytes)}{container.memoryLimitBytes ? ` / ${formatBytes(container.memoryLimitBytes)}` : ""}</td>
                  <td>{container.networkRxBytesPerSec != null ? `↓ ${formatRate(container.networkRxBytesPerSec)} ↑ ${formatRate(container.networkTxBytesPerSec)}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Async>
  );
}

function Dependencies({ app, environment }: { app: CatalogApplication; environment: Environment }) {
  const graph = useDependencies(app.id, environment);
  return (
    <Async query={graph} skeleton={<SkeletonBlock rows={2} />}>
      {data => <DependencyGraph graph={data} directDeps={app.dependsOn.filter(dep => dep.environment === environment).map(dep => `${dep.app}:${dep.environment}`)} />}
    </Async>
  );
}

function DeploymentPanel({ app, environment, deployment }: { app: CatalogApplication; environment: Environment; deployment?: CatalogDeployment }) {
  const live = useLive();
  if (!deployment) {
    return (
      <Card title={<><EnvBadge env={environment} /> {t("apps.deployment")}</>}>
        <EmptyState title={t("apps.notDeployedIn", { env: environment.toUpperCase() })} />
      </Card>
    );
  }
  const op = live.operations.find(item => item.kind === "deployment" && item.appId === app.id && item.environment === environment);
  const digest = deployment.imageDigest ?? undefined;
  return (
    <Card title={<><EnvBadge env={environment} /> {t("apps.deployment")}</>} className="deployment-panel" actions={<><StateBadge state={deployment.state} /><Badge tone={toneOf(deployment.health)}>{t(`health.${deployment.health}`)}</Badge></>}>
      <dl className="kv">
        <div><dt>{t("apps.version")}</dt><dd className="mono">{deployment.version ?? "—"}</dd></div>
        <div><dt>{t("apps.digest")}</dt><dd className="mono">{shortDigest(digest)} {digest && <CopyButton value={digest} />}</dd></div>
        <div><dt>{t("apps.deployedAt")}</dt><dd>{formatDateTime(deployment.deployedAt)}</dd></div>
        <div><dt>{t("apps.observed")}</dt><dd>{formatRelative(deployment.observedAt)}</dd></div>
        {deployment.capabilities && (
          <div><dt>{t("apps.capabilities")}</dt><dd className="chips">{(Object.entries(deployment.capabilities) as [string, boolean][]).map(([name, on]) => <Badge key={name} tone={on ? "ok" : "neutral"} dot={false}>{on ? "✓" : "✕"} {name}</Badge>)}</dd></div>
        )}
      </dl>
      {(op || deployment.activeOperationId) && (
        <p className="callout" data-tone="info" role="status">
          {op ? t("apps.opLive", { label: op.label, status: t(`state.${op.status}`) }) : t("action.busy")}
        </p>
      )}
      <h3>{t("apps.actions")}</h3>
      <DeploymentActions appName={app.name} deployment={deployment} />
      <h3>{t("apps.healthChecks")}</h3>
      <HealthChecks id={deployment.id} />
      <h3>{t("apps.containers")}</h3>
      <Containers id={deployment.id} />
      <details className="disclosure">
        <summary>{t("apps.dependencies")}</summary>
        <Dependencies app={app} environment={environment} />
      </details>
      <p className="links">
        <Link to={`/deployments?deployment=${encodeURIComponent(deployment.id)}`}>{t("nav.deployments")}</Link>
        <Link to={`/logs?deployment=${encodeURIComponent(deployment.id)}`}>{t("nav.logs")}</Link>
        <Link to={`/metrics?deployment=${encodeURIComponent(deployment.id)}`}>{t("nav.metrics")}</Link>
      </p>
    </Card>
  );
}

export default function AppDetail() {
  const { app: appId = "" } = useParams();
  const query = useCatalogApp(appId);
  return (
    <>
      <p className="breadcrumb"><Link to="/apps" viewTransition>← {t("nav.apps")}</Link></p>
      {query.isPending && <><PageHeader title={appId} /><SkeletonBlock rows={4} /></>}
      {query.isError && <><PageHeader title={appId} /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>}
      {query.data && (
        <>
          <PageHeader title={query.data.name} subtitle={query.data.id} actions={query.data.repository ? <a className="btn" href={query.data.repository} rel="noreferrer noopener" target="_blank">{t("apps.repository")}</a> : undefined} />
          <div className="env-columns">
            {(["pro", "pre"] as Environment[]).map(environment => (
              <DeploymentPanel key={environment} app={query.data} environment={environment} deployment={query.data.deployments.find(item => item.environment === environment)} />
            ))}
          </div>
        </>
      )}
    </>
  );
}
