import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCatalog, useDeploymentMetrics, useDeploymentSeries, useHostSeries } from "../api/queries";
import type { MetricSeries } from "../generated/app-hub";
import { t } from "../i18n";
import { LineChart, type Series } from "../components/charts";
import { Card, EmptyState, ErrorState, PageHeader, Skeleton } from "../components/ui";
import { formatBytes, formatNumber, formatPercent, formatRate } from "../lib/format";

const RANGES = [
  { id: "15m", seconds: 900 }, { id: "1h", seconds: 3600 }, { id: "6h", seconds: 21_600 }, { id: "24h", seconds: 86_400 }, { id: "7d", seconds: 604_800 },
];
const STEPS = [5, 15, 60, 300, 900, 3600];
const MAX_POINTS = 11_000;
const HOST_METRICS = ["cpu", "memory", "disk", "temperature", "network-rx", "network-tx", "power"] as const;
const DEPLOYMENT_METRICS = ["cpu", "memory", "network-rx", "network-tx"] as const;

export const autoStep = (rangeSeconds: number) => STEPS.find(step => rangeSeconds / step <= 240) ?? 3600;

function formatterFor(metric: string, unit?: string | null): (value: number) => string {
  const u = (unit ?? "").toLowerCase();
  if (u === "%" || u === "percent" || metric === "cpu" || metric === "disk") return value => formatPercent(value, 0);
  if (u.includes("byte") && u.includes("/s")) return formatRate;
  if (u.includes("byte") || (metric === "memory" && u !== "%")) return value => formatBytes(value, 0);
  if (metric.startsWith("network")) return formatRate;
  if (metric === "temperature") return value => `${formatNumber(value, 0)} °C`;
  if (metric === "power") return value => `${formatNumber(value, 0)} W`;
  return value => formatNumber(value, 1);
}

const toSeries = (name: string, data: MetricSeries): Series => ({ name, points: data.points.map(point => ({ t: new Date(point.t).getTime(), v: point.v ?? null })) });

function ChartCard({ metric, name, query }: {
  metric: string; name: string;
  query: { isPending: boolean; isError: boolean; error: unknown; data?: MetricSeries; refetch: () => unknown };
}) {
  const body = () => {
    if (query.isPending) return <Skeleton height="11rem" />;
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} compact />;
    if (!query.data || query.data.available === false) return <EmptyState icon="–" title={t("metrics.unavailable")} hint={t("metrics.unavailableHint")} />;
    if (query.data.points.length === 0) return <EmptyState icon="–" title={t("common.noData")} />;
    return <LineChart series={[toSeries(name, query.data)]} format={formatterFor(metric, query.data.unit)} label={name} fixedMax={metric === "cpu" || metric === "disk" ? 100 : undefined} />;
  };
  return <Card title={name} headingLevel={3}>{body()}</Card>;
}

function HostChart({ metric, from, to, step }: { metric: (typeof HOST_METRICS)[number]; from: string; to: string; step: number }) {
  const query = useHostSeries(metric, from, to, step);
  return <ChartCard metric={metric} name={t(`metric.${metric}`)} query={query} />;
}

function DeploymentChart({ id, metric, service, from, to, step }: { id: string; metric: (typeof DEPLOYMENT_METRICS)[number]; service: string; from: string; to: string; step: number }) {
  const query = useDeploymentSeries(id, metric, service, from, to, step);
  return <ChartCard metric={metric} name={t(`metric.${metric}`)} query={query} />;
}

export default function Metrics() {
  const catalog = useCatalog();
  const [params, setParams] = useSearchParams();
  const target = params.get("deployment") ?? "host";
  const [range, setRange] = useState("1h");
  const [stepChoice, setStepChoice] = useState("auto");
  const [service, setService] = useState("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(timer); }, []);

  const seconds = RANGES.find(item => item.id === range)?.seconds ?? 3600;
  const step = stepChoice === "auto" ? autoStep(seconds) : Number(stepChoice);
  const tooMany = seconds / step > MAX_POINTS;
  const { from, to } = useMemo(() => {
    const end = Math.floor(now / (step * 1000)) * step * 1000;
    return { from: new Date(end - seconds * 1000).toISOString(), to: new Date(end).toISOString() };
  }, [now, seconds, step]);

  const deployments = useMemo(() => (catalog.data?.pages.flatMap(page => page.items) ?? []).flatMap(app => app.deployments.map(deployment => ({ id: deployment.id, label: `${app.name} · ${deployment.environment.toUpperCase()}` }))), [catalog.data]);
  const isHost = target === "host";
  const containers = useDeploymentMetrics(target, !isHost);
  const services = containers.data?.containers.map(container => container.service) ?? [];

  return (
    <>
      <PageHeader title={t("nav.metrics")} subtitle={t("metrics.subtitle")} />
      <form className="toolbar" onSubmit={event => event.preventDefault()}>
        <div className="field inline">
          <label htmlFor="m-target">{t("metrics.target")}</label>
          <select id="m-target" value={target} onChange={event => { setParams(event.target.value === "host" ? {} : { deployment: event.target.value }, { replace: true }); setService(""); }}>
            <option value="host">{t("metrics.host")}</option>
            {deployments.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </div>
        <fieldset className="segmented">
          <legend className="sr-only">{t("metrics.range")}</legend>
          {RANGES.map(item => (
            <label key={item.id}><input type="radio" name="range" value={item.id} checked={range === item.id} onChange={() => setRange(item.id)} /><span>{item.id}</span></label>
          ))}
        </fieldset>
        <div className="field inline">
          <label htmlFor="m-step">{t("metrics.step")}</label>
          <select id="m-step" value={stepChoice} onChange={event => setStepChoice(event.target.value)}>
            <option value="auto">{t("metrics.stepAuto")} ({step} s)</option>
            {STEPS.map(value => <option key={value} value={value}>{value >= 60 ? `${value / 60} min` : `${value} s`}</option>)}
          </select>
        </div>
        {!isHost && services.length > 0 && (
          <div className="field inline">
            <label htmlFor="m-service">{t("logs.service")}</label>
            <select id="m-service" value={service} onChange={event => setService(event.target.value)}>
              <option value="">{t("common.all")}</option>
              {services.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </div>
        )}
      </form>
      {tooMany && <p className="callout" data-tone="warn" role="alert">{t("metrics.tooMany", { max: MAX_POINTS })}</p>}
      {!tooMany && (
        <div className="chart-grid">
          {isHost
            ? HOST_METRICS.map(metric => <HostChart key={metric} metric={metric} from={from} to={to} step={step} />)
            : DEPLOYMENT_METRICS.map(metric => <DeploymentChart key={`${target}-${metric}-${service}`} id={target} metric={metric} service={service} from={from} to={to} step={step} />)}
        </div>
      )}
    </>
  );
}
