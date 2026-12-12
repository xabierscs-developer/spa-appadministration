import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api/http";
import { useCatalog } from "../api/queries";
import { createEventStream, parsePanelEvent, type StreamStatus } from "../api/stream";
import { API_BASE } from "../api/http";
import type { LogEntry } from "../generated/app-hub";
import { t } from "../i18n";
import { Badge, EmptyState, PageHeader, Skeleton, type Tone } from "../components/ui";
import { downloadText } from "../lib/csv";
import { formatTime } from "../lib/format";
import { filterInChunks } from "../lib/yield";

const ROW = 22;
const MAX_LINES = 20_000;
const OVERSCAN = 12;
const stream: Record<StreamStatus, Tone> = { live: "ok", connecting: "info", polling: "warn", offline: "bad" };

type Line = LogEntry & { n: number };

function LogViewport({ lines, autoscroll, onAutoscroll, empty }: { lines: Line[]; autoscroll: boolean; onAutoscroll: (value: boolean) => void; empty: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(480);
  const ignore = useRef(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setHeight(element.clientHeight));
    observer.observe(element);
    setHeight(element.clientHeight);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = ref.current;
    if (element && autoscroll) {
      ignore.current = true;
      element.scrollTop = element.scrollHeight;
      setScrollTop(element.scrollTop);
    }
  }, [lines.length, autoscroll]);

  const onScroll = () => {
    const element = ref.current;
    if (!element) return;
    setScrollTop(element.scrollTop);
    if (ignore.current) { ignore.current = false; return; }
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < ROW * 2;
    if (atBottom !== autoscroll) onAutoscroll(atBottom);
  };

  const start = Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN);
  const end = Math.min(lines.length, Math.ceil((scrollTop + height) / ROW) + OVERSCAN);
  const visible = lines.slice(start, end);

  return (
    <div ref={ref} className="log-view" role="log" aria-label={t("logs.output")} aria-live="off" tabIndex={0} onScroll={onScroll}>
      {lines.length === 0 && <div className="log-empty"><EmptyState icon="…" title={empty} /></div>}
      <div className="log-spacer" style={{ blockSize: lines.length * ROW }}>
        <div className="log-window" style={{ transform: `translateY(${start * ROW}px)` }}>
          {visible.map(line => (
            <div key={line.n} className="log-line" data-level={line.level ?? "info"} style={{ blockSize: ROW }}>
              <time dateTime={line.ts}>{formatTime(line.ts)}</time>
              <span className="log-service">{line.service}</span>
              <span className="log-level">{line.level ?? "—"}</span>
              <span className="log-message">{line.message}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Logs() {
  const catalog = useCatalog();
  const [params, setParams] = useSearchParams();
  const deployments = useMemo(() => (catalog.data?.pages.flatMap(page => page.items) ?? []).flatMap(app => app.deployments.map(deployment => ({ id: deployment.id, label: `${app.name} · ${deployment.environment.toUpperCase()}` }))), [catalog.data]);
  const selected = params.get("deployment") && deployments.some(item => item.id === params.get("deployment")) ? params.get("deployment")! : deployments[0]?.id;

  const [service, setService] = useState("");
  const [level, setLevel] = useState("");
  const [search, setSearch] = useState("");
  const [paused, setPaused] = useState(false);
  const [autoscroll, setAutoscroll] = useState(true);
  const [lines, setLines] = useState<Line[]>([]);
  const [status, setStatus] = useState<StreamStatus>("connecting");
  const [pending, setPending] = useState(0);
  const [filtered, setFiltered] = useState<Line[] | undefined>();
  const buffer = useRef<Line[]>([]);
  const counter = useRef(0);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const deferredSearch = useDeferredValue(search.trim().toLowerCase());

  const flush = useCallback(() => {
    if (pausedRef.current || buffer.current.length === 0) { setPending(buffer.current.length); return; }
    const incoming = buffer.current;
    buffer.current = [];
    setPending(0);
    setLines(current => {
      const merged = current.concat(incoming);
      return merged.length > MAX_LINES ? merged.slice(merged.length - MAX_LINES) : merged;
    });
  }, []);

  useEffect(() => {
    if (!selected) return;
    setLines([]);
    buffer.current = [];
    counter.current = 0;
    const query = new URLSearchParams({ tail: "200" });
    if (service) query.set("service", service);
    if (level) query.set("level", level);
    const handle = createEventStream({
      url: `${API_BASE}/deployments/${encodeURIComponent(selected)}/logs?${query}`,
      events: ["log"],
      onStatus: setStatus,
      onEvent: (_type, data) => {
        const entry = parsePanelEvent<LogEntry>(data);
        if (entry) buffer.current.push({ ...entry, n: counter.current++ });
      },
      onPoll: () => {
        void api.getDeploymentLogs({ id: selected, tail: 200, service: service || undefined, level: (level || undefined) as never })
          .then(snapshot => { buffer.current = []; setLines(snapshot.map(entry => ({ ...entry, n: counter.current++ }))); })
          .catch(() => undefined);
      },
    });
    const timer = setInterval(flush, 250);
    return () => { handle.close(); clearInterval(timer); };
  }, [selected, service, level, flush]);

  useEffect(() => { if (!paused) flush(); }, [paused, flush]);

  useEffect(() => {
    if (!deferredSearch) { setFiltered(undefined); return; }
    const token = { cancelled: false };
    void filterInChunks(lines, line => line.message.toLowerCase().includes(deferredSearch) || line.service.toLowerCase().includes(deferredSearch), token)
      .then(result => { if (!token.cancelled) setFiltered(result); });
    return () => { token.cancelled = true; };
  }, [lines, deferredSearch]);

  const shown = filtered ?? lines;
  const services = useMemo(() => [...new Set(lines.map(line => line.service))].sort(), [lines]);
  const errors = useMemo(() => lines.filter(line => line.level === "error").length, [lines]);
  const download = () => downloadText(`logs-${(selected ?? "deployment").replace(":", "-")}.log`, shown.map(line => `${line.ts} ${line.service} ${line.level ?? "-"} ${line.message}`).join("\n") + "\n", "text/plain;charset=utf-8");

  return (
    <>
      <PageHeader title={t("nav.logs")} subtitle={t("logs.subtitle")} actions={<Badge tone={stream[status]}>{t(`stream.${status}`)}</Badge>} />
      {catalog.isPending ? <Skeleton height="30rem" /> : (
        <>
          <form className="toolbar" role="search" onSubmit={event => event.preventDefault()}>
            <div className="field inline">
              <label htmlFor="log-dep">{t("deploy.deployment")}</label>
              <select id="log-dep" value={selected} onChange={event => { setParams({ deployment: event.target.value }, { replace: true }); setService(""); }}>
                {deployments.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </div>
            <div className="field inline">
              <label htmlFor="log-service">{t("logs.service")}</label>
              <input id="log-service" list="log-services" value={service} onChange={event => setService(event.target.value)} placeholder={t("common.all")} />
              <datalist id="log-services">{services.map(name => <option key={name} value={name} />)}</datalist>
            </div>
            <div className="field inline">
              <label htmlFor="log-level">{t("logs.level")}</label>
              <select id="log-level" value={level} onChange={event => setLevel(event.target.value)}>
                <option value="">{t("common.all")}</option>
                {["debug", "info", "warn", "error"].map(name => <option key={name} value={name}>≥ {name}</option>)}
              </select>
            </div>
            <div className="field inline grow">
              <label htmlFor="log-search">{t("logs.search")}</label>
              <input id="log-search" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t("logs.searchPlaceholder")} />
            </div>
          </form>
          <div className="toolbar" role="group" aria-label={t("logs.controls")}>
            <button type="button" className="btn" aria-pressed={paused} onClick={() => setPaused(value => !value)}>{paused ? t("logs.resume") : t("logs.pause")}{paused && pending > 0 ? ` (${pending})` : ""}</button>
            <label className="check"><input type="checkbox" checked={autoscroll} onChange={event => setAutoscroll(event.target.checked)} /> {t("logs.autoscroll")}</label>
            <button type="button" className="btn" onClick={download} disabled={shown.length === 0}>{t("logs.download")}</button>
            <button type="button" className="btn" onClick={() => { setLines([]); buffer.current = []; }} disabled={lines.length === 0}>{t("logs.clear")}</button>
            <span className="muted" aria-live="polite">{t("logs.count", { shown: shown.length, total: lines.length, errors })}</span>
          </div>
          <LogViewport lines={shown} autoscroll={autoscroll && !paused} onAutoscroll={setAutoscroll} empty={deferredSearch ? t("logs.noMatches") : status === "live" ? t("logs.waiting") : t("logs.noLines")} />
        </>
      )}
    </>
  );
}
