import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQueries } from "@tanstack/react-query";
import { api } from "../api/http";
import { keys, useAlerts, useBackup, useCatalog, useEnvironments, useHostMetrics } from "../api/queries";
import type { Alert, BackupStatus, CatalogApplication, EnvironmentStatus, HostMetrics, Release } from "../generated/app-hub";
import { t } from "../i18n";
import { Sparkline } from "../components/charts";
import { Async, Badge, Card, EmptyState, EnvBadge, ErrorState, Meter, PageHeader, Skeleton, StateBadge, toneOf } from "../components/ui";
import { formatBytes, formatDuration, formatNumber, formatPercent, formatRate, formatRelative, shortDigest, splitDeploymentId } from "../lib/format";

function useHistory(value: number | undefined, size = 30) {
  const [samples, setSamples] = useState<number[]>([]);
  const last = useRef<number | undefined>();
  useEffect(() => {
    if (value === undefined || value === last.current) return;
    last.current = value;
    setSamples(list => [...list.slice(-(size - 1)), value]);
  }, [value, size]);
  return samples;
}

function Stat({ label, value, sub, meter, spark, tone }: { label: string; value: string; sub?: string; meter?: { value: number; max: number; text: string }; spark?: number[]; tone?: "bad" | "warn" | "ok" }) {
  return (
    <div className="stat" data-tone={tone}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {meter && <Meter value={meter.value} max={meter.max} label={label} text={meter.text} />}
      {sub && <span className="stat-sub">{sub}</span>}
      {spark && <Sparkline values={spark} />}
    </div>
  );
}

function HostCards({ host }: { host: HostMetrics }) {
  const cpuHistory = useHistory(host.cpu.usagePercent);
  const memPercent = host.memory.totalBytes > 0 ? (host.memory.usedBytes / host.memory.totalBytes) * 100 : 0;
  const memHistory = useHistory(Math.round(memPercent * 10) / 10);
  const disk = [...host.disks].sort((a, b) => b.usedBytes / b.totalBytes - a.usedBytes / a.totalBytes)[0];
  const diskPercent = disk && disk.totalBytes > 0 ? (disk.usedBytes / disk.totalBytes) * 100 : undefined;
  const rx = host.network.reduce((sum, nic) => sum + nic.rxBytesPerSec, 0);
  const tx = host.network.reduce((sum, nic) => sum + nic.txBytesPerSec, 0);
  const sensors = host.temperatures.available ? host.temperatures.sensors ?? [] : [];
  const hottest = sensors.length ? Math.max(...sensors.map(sensor => sensor.celsius)) : undefined;
  return (
    <div className="stat-grid">
      <Stat label={t("host.cpu")} value={formatPercent(host.cpu.usagePercent)} sub={`${host.cpu.cores} ${t("host.cores")}${host.loadAverage ? ` · ${t("host.load")} ${host.loadAverage.map(v => formatNumber(v, 2)).join(" / ")}` : ""}`}
        meter={{ value: host.cpu.usagePercent, max: 100, text: formatPercent(host.cpu.usagePercent) }} spark={cpuHistory} />
      <Stat label={t("host.memory")} value={formatPercent(memPercent)} sub={`${formatBytes(host.memory.usedBytes)} / ${formatBytes(host.memory.totalBytes)}`}
        meter={{ value: memPercent, max: 100, text: formatPercent(memPercent) }} spark={memHistory} />
      <Stat label={disk ? `${t("host.disk")} ${disk.mount}` : t("host.disk")} value={diskPercent == null ? "—" : formatPercent(diskPercent)} sub={disk ? `${formatBytes(disk.usedBytes)} / ${formatBytes(disk.totalBytes)}` : t("common.noData")}
        meter={diskPercent == null ? undefined : { value: diskPercent, max: 100, text: formatPercent(diskPercent) }} />
      <Stat label={t("host.temperature")} value={hottest == null ? t("common.unavailable") : `${formatNumber(hottest, 0)} °C`}
        sub={hottest == null ? t("host.noSensors") : sensors.map(sensor => `${sensor.name} ${formatNumber(sensor.celsius, 0)}°`).join(" · ")} tone={hottest != null && hottest > 80 ? "bad" : hottest != null && hottest > 70 ? "warn" : undefined} />
      <Stat label={t("host.network")} value={`↓ ${formatRate(rx)}`} sub={`↑ ${formatRate(tx)}`} />
      <Stat label={t("host.uptime")} value={formatDuration(host.uptimeSeconds)} sub={`${t("host.collected")} ${formatRelative(host.collectedAt)}`} />
      {host.power.available && <Stat label={t("host.power")} value={`${formatNumber(host.power.value, 1)} ${host.power.unit ?? "W"}`} />}
    </div>
  );
}

function EnvironmentCards({ environments, apps }: { environments: EnvironmentStatus[]; apps: CatalogApplication[] }) {
  return (
    <div className="env-grid">
      {environments.map(env => {
        const deployments = apps.flatMap(app => app.deployments.filter(deployment => deployment.environment === env.environment));
        const counts = { healthy: 0, degraded: 0, unhealthy: 0 };
        for (const deployment of deployments) {
          if (deployment.health === "healthy") counts.healthy += 1;
          else if (deployment.health === "unhealthy") counts.unhealthy += 1;
          else if (deployment.health === "degraded") counts.degraded += 1;
        }
        return (
          <Link key={env.environment} to="/environments" className="env-card" data-env={env.environment}>
            <div className="env-card-head"><EnvBadge env={env.environment} /><StateBadge state={env.state} label={t(`envstate.${env.state}`)} /></div>
            <dl>
              <div><dt>{t("env.services")}</dt><dd>{env.activeServices}</dd></div>
              <div><dt>{t("host.cpu")}</dt><dd>{formatPercent(env.cpuPercent)}</dd></div>
              <div><dt>{t("host.memory")}</dt><dd>{formatBytes(env.memoryBytes)}</dd></div>
            </dl>
            <p className="env-card-foot">
              {deployments.length > 0 ? `${counts.healthy}/${deployments.length} ${t("health.healthy").toLowerCase()}` : t("env.noDeployments")}
              {counts.unhealthy > 0 && ` · ${counts.unhealthy} ${t("health.unhealthy").toLowerCase()}`}
              {env.expiresAt && ` · ${t("env.expires")} ${formatRelative(env.expiresAt)}`}
            </p>
          </Link>
        );
      })}
    </div>
  );
}

function AlertList({ alerts }: { alerts: Alert[] }) {
  return (
    <ul className="plain-list">
      {alerts.map(alert => (
        <li key={alert.id}>
          <Badge tone={toneOf(alert.severity)}>{t(`severity.${alert.severity}`)}</Badge>
          <div><strong>{alert.name}</strong><span className="muted">{alert.summary ?? alert.deploymentId ?? ""}</span></div>
          <time dateTime={alert.startsAt} className="muted">{formatRelative(alert.startsAt)}</time>
        </li>
      ))}
    </ul>
  );
}

function BackupCard({ backup }: { backup: BackupStatus }) {
  const tone = backup.status === "ok" ? "ok" : backup.status === "stale" ? "warn" : backup.status === "failed" ? "bad" : "neutral";
  return (
    <dl className="kv">
      <div><dt>{t("backup.status")}</dt><dd><Badge tone={tone}>{t(`backup.${backup.status}`)}</Badge></dd></div>
      <div><dt>{t("backup.age")}</dt><dd>{backup.ageSeconds != null ? formatDuration(backup.ageSeconds) : "—"}</dd></div>
      <div><dt>{t("backup.last")}</dt><dd>{backup.lastBackupAt ? formatRelative(backup.lastBackupAt) : "—"}</dd></div>
      <div><dt>{t("backup.size")}</dt><dd>{formatBytes(backup.sizeBytes)}</dd></div>
    </dl>
  );
}

function RecentReleases({ apps }: { apps: CatalogApplication[] }) {
  const ids = useMemo(() => apps.flatMap(app => app.deployments.map(deployment => deployment.id)).slice(0, 12), [apps]);
  const results = useQueries({ queries: ids.map(id => ({ queryKey: [...keys.releases(id), "recent"], queryFn: () => api.listReleases({ id, limit: 3 }), retry: false })) });
  if (ids.length === 0) return <EmptyState title={t("overview.noDeployments")} />;
  if (results.some(result => result.isPending)) return <div className="stack"><Skeleton height="2.2rem" /><Skeleton height="2.2rem" /><Skeleton height="2.2rem" /></div>;
  const releases: Release[] = results.flatMap(result => result.data?.items ?? []).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8);
  const failed = results.find(result => result.isError);
  if (releases.length === 0) return failed ? <ErrorState error={failed.error} compact /> : <EmptyState title={t("deploy.empty")} />;
  return (
    <ul className="plain-list">
      {releases.map(release => {
        const { app, environment } = splitDeploymentId(release.deploymentId);
        return (
          <li key={release.id}>
            <StateBadge state={release.status} />
            <div>
              <Link to={`/apps/${app}`}><strong>{app}</strong></Link> <EnvBadge env={environment} />
              <span className="muted mono">{shortDigest(release.image)}</span>
            </div>
            <time dateTime={release.createdAt} className="muted">{formatRelative(release.createdAt)}</time>
          </li>
        );
      })}
    </ul>
  );
}

export default function Overview() {
  const host = useHostMetrics();
  const environments = useEnvironments();
  const catalog = useCatalog();
  const alerts = useAlerts("firing", "", 5);
  const backup = useBackup();
  const apps = catalog.data?.pages.flatMap(page => page.items) ?? [];

  return (
    <>
      <PageHeader title={t("nav.overview")} subtitle={t("overview.subtitle")} />
      <section aria-labelledby="host-h" className="section">
        <h2 id="host-h">{t("overview.host")}</h2>
        <Async query={host} skeleton={<div className="stat-grid">{Array.from({ length: 6 }, (_, index) => <div className="stat" key={index}><Skeleton width="40%" /><Skeleton height="1.6rem" width="60%" /><Skeleton /></div>)}</div>}>
          {data => <HostCards host={data} />}
        </Async>
      </section>
      <section aria-labelledby="env-h" className="section">
        <h2 id="env-h">{t("overview.environments")}</h2>
        <Async query={environments} isEmpty={data => data.length === 0} empty={<EmptyState title={t("env.none")} />} skeleton={<Skeleton height="7rem" />}>
          {data => <EnvironmentCards environments={data} apps={apps} />}
        </Async>
      </section>
      <div className="grid-2">
        <Card title={t("overview.alerts")} actions={<Link to="/alerts">{t("common.viewAll")}</Link>}>
          <Async query={alerts} isEmpty={data => data.pages[0]?.items.length === 0} empty={<EmptyState icon="✓" title={t("alerts.noneFiring")} hint={t("alerts.noneFiringHint")} />}>
            {data => <AlertList alerts={data.pages[0]!.items} />}
          </Async>
        </Card>
        <Card title={t("overview.backup")} actions={<Link to="/server">{t("nav.server")}</Link>}>
          <Async query={backup}>{data => <BackupCard backup={data} />}</Async>
        </Card>
      </div>
      <Card title={t("overview.recent")} actions={<Link to="/deployments">{t("common.viewAll")}</Link>}>
        {catalog.isPending ? <Skeleton height="6rem" /> : catalog.isError ? <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} compact /> : <RecentReleases apps={apps} />}
      </Card>
    </>
  );
}
