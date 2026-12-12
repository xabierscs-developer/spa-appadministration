import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatDateTime, formatTime } from "../lib/format";
import { t } from "../i18n";

export type Point = { t: number; v: number | null };
export type Series = { name: string; points: Point[] };

export function useElementWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(entries => setWidth(Math.round(entries[0]?.contentRect.width ?? 0)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref as React.RefObject<T>, width];
}

export function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  const fraction = value / base;
  const step = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return step * base;
}

/** Ruta SVG con huecos (v = null corta la línea). */
export function linePath(points: Point[], x: (t: number) => number, y: (v: number) => number): string {
  let path = "";
  let pen = false;
  for (const point of points) {
    if (point.v == null || !Number.isFinite(point.v)) { pen = false; continue; }
    path += `${pen ? "L" : "M"}${x(point.t).toFixed(1)} ${y(point.v).toFixed(1)}`;
    pen = true;
  }
  return path;
}

export function summarize(points: Point[]) {
  const values = points.map(point => point.v).filter((value): value is number => value != null && Number.isFinite(value));
  if (values.length === 0) return undefined;
  return { min: Math.min(...values), max: Math.max(...values), avg: values.reduce((a, b) => a + b, 0) / values.length, last: values[values.length - 1]! };
}

type LineChartProps = {
  series: Series[];
  format: (value: number) => string;
  label: string;
  height?: number;
  fixedMax?: number;
};

export function LineChart({ series, format, label, height = 180, fixedMax }: LineChartProps) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [cursor, setCursor] = useState<number | undefined>();
  const margin = { top: 8, right: 8, bottom: 22, left: 56 };
  const innerWidth = Math.max(10, width - margin.left - margin.right);
  const innerHeight = height - margin.top - margin.bottom;

  const model = useMemo(() => {
    const all = series.flatMap(item => item.points);
    const times = all.map(point => point.t);
    const values = all.map(point => point.v).filter((value): value is number => value != null);
    const minT = times.length ? Math.min(...times) : 0;
    const maxT = times.length ? Math.max(...times) : 1;
    return { minT, maxT: maxT === minT ? minT + 1 : maxT, max: fixedMax ?? niceMax(values.length ? Math.max(...values) * 1.05 : 1), hasData: values.length > 0 };
  }, [series, fixedMax]);

  const x = (time: number) => margin.left + ((time - model.minT) / (model.maxT - model.minT)) * innerWidth;
  const y = (value: number) => margin.top + innerHeight - (value / model.max) * innerHeight;
  const reference = series[0]?.points ?? [];

  const select = (clientX: number, rect: DOMRect) => {
    if (reference.length === 0) return;
    const time = model.minT + ((clientX - rect.left - margin.left) / innerWidth) * (model.maxT - model.minT);
    let best = 0;
    reference.forEach((point, index) => { if (Math.abs(point.t - time) < Math.abs(reference[best]!.t - time)) best = index; });
    setCursor(best);
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => select(event.clientX, event.currentTarget.getBoundingClientRect());
  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const next = (cursor ?? reference.length - 1) + (event.key === "ArrowLeft" ? -1 : 1);
      setCursor(Math.min(reference.length - 1, Math.max(0, next)));
    } else if (event.key === "Escape") setCursor(undefined);
  };

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const xTicks = [0, 1 / 3, 2 / 3, 1].map(fraction => model.minT + fraction * (model.maxT - model.minT));
  const cursorPoint = cursor != null ? reference[cursor] : undefined;
  const ariaLabel = `${label}. ` + series.map(item => {
    const stat = summarize(item.points);
    return stat ? `${item.name}: ${t("chart.summary", { last: format(stat.last), min: format(stat.min), max: format(stat.max) })}` : `${item.name}: ${t("common.noData")}`;
  }).join(". ");

  return (
    <div ref={ref} className="chart">
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel} tabIndex={0} onPointerMove={onPointerMove} onPointerLeave={() => setCursor(undefined)} onKeyDown={onKeyDown} onBlur={() => setCursor(undefined)}>
          {ticks.map(fraction => (
            <g key={fraction} className="chart-grid">
              <line x1={margin.left} x2={width - margin.right} y1={y(fraction * model.max)} y2={y(fraction * model.max)} />
              <text x={margin.left - 6} y={y(fraction * model.max)} textAnchor="end" dominantBaseline="middle">{format(fraction * model.max)}</text>
            </g>
          ))}
          {xTicks.map((time, index) => (
            <text key={index} className="chart-axis" x={x(time)} y={height - 6} textAnchor={index === 0 ? "start" : index === xTicks.length - 1 ? "end" : "middle"}>{formatTime(new Date(time))}</text>
          ))}
          {model.hasData && series.map((item, index) => {
            const d = linePath(item.points, x, y);
            return (
              <g key={item.name} className="chart-series" data-index={index % 4}>
                {index === 0 && d && <path className="chart-area" d={`${d}L${x(model.maxT).toFixed(1)} ${y(0)}L${x(model.minT).toFixed(1)} ${y(0)}Z`} />}
                <path className="chart-line" d={d} />
              </g>
            );
          })}
          {cursorPoint && (
            <g className="chart-cursor">
              <line x1={x(cursorPoint.t)} x2={x(cursorPoint.t)} y1={margin.top} y2={margin.top + innerHeight} />
              {series.map((item, index) => {
                const point = item.points[cursor!];
                return point?.v != null ? <circle key={item.name} data-index={index % 4} cx={x(point.t)} cy={y(point.v)} r={4} /> : null;
              })}
            </g>
          )}
        </svg>
      )}
      {!model.hasData && <p className="chart-empty">{t("common.noData")}</p>}
      <div className="chart-legend">
        {cursorPoint
          ? <output>{formatDateTime(new Date(cursorPoint.t))} · {series.map(item => `${item.name}: ${item.points[cursor!]?.v != null ? format(item.points[cursor!]!.v!) : "—"}`).join(" · ")}</output>
          : series.map((item, index) => <span key={item.name} className="legend-item" data-index={index % 4}><i aria-hidden="true" />{item.name}</span>)}
      </div>
    </div>
  );
}

export function Sparkline({ values, label }: { values: number[]; label?: string }) {
  if (values.length < 2) return null;
  const width = 96;
  const height = 28;
  const max = Math.max(...values, 1);
  const x = (index: number) => (index / (values.length - 1)) * width;
  const y = (value: number) => height - 2 - (value / max) * (height - 4);
  const path = values.map((value, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join("");
  return (
    <svg className="sparkline" viewBox={`0 0 ${width} ${height}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : "true"}>
      <path d={path} />
    </svg>
  );
}
