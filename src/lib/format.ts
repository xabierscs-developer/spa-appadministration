import { getLocale } from "../i18n";

const n = (options?: Intl.NumberFormatOptions) => new Intl.NumberFormat(getLocale(), options);

export function formatBytes(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  let size = Math.abs(value);
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
  return `${n({ maximumFractionDigits: unit === 0 ? 0 : digits }).format(value < 0 ? -size : size)} ${units[unit]}`;
}

export const formatRate = (value: number | null | undefined) => (value == null ? "—" : `${formatBytes(value)}/s`);

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${n({ maximumFractionDigits: digits }).format(value)} %`;
}

export function formatNumber(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return n({ maximumFractionDigits: digits }).format(value);
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min`;
  return `${s} s`;
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", timeStyle: "medium" }).format(date);
}

export function formatTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(getLocale(), { timeStyle: "medium" }).format(date);
}

export function formatRelative(value: string | Date | null | undefined, now = Date.now()): string {
  if (!value) return "—";
  const time = (typeof value === "string" ? new Date(value) : value).getTime();
  if (Number.isNaN(time)) return "—";
  const diff = Math.round((time - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(getLocale(), { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(diff, "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  return rtf.format(Math.round(diff / 86400), "day");
}

export const shortDigest = (image: string | null | undefined): string => {
  if (!image) return "—";
  const digest = image.includes("@") ? image.split("@")[1] : image;
  return digest.startsWith("sha256:") ? `sha256:${digest.slice(7, 19)}` : digest.slice(0, 19);
};

export const shortSha = (sha: string | null | undefined) => (sha ? sha.slice(0, 7) : "—");

export const deploymentId = (app: string, environment: string) => `${app}:${environment}`;

export function splitDeploymentId(id: string): { app: string; environment: "pre" | "pro" } {
  const index = id.lastIndexOf(":");
  const environment = id.slice(index + 1) === "pre" ? "pre" : "pro";
  return { app: id.slice(0, index), environment };
}
