import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Environment, EnvironmentStatus, HostOperation, Operation, PanelEvent } from "../generated/app-hub";
import { t } from "../i18n";
import { API_BASE, api } from "./http";
import { createEventStream, parsePanelEvent, type StreamStatus } from "./stream";
import { keys } from "./queries";

export type OpStatus = "queued" | "running" | "succeeded" | "failed";
export type TrackedOperation = {
  id: string;
  kind: "deployment" | "host" | "environment";
  label: string;
  status: OpStatus;
  appId?: string;
  environment?: Environment;
  expected?: "active" | "inactive";
  detail?: string;
  startedAt: number;
};
export type Toast = { id: number; tone: "ok" | "error" | "info"; message: string };

type LiveContextValue = {
  status: StreamStatus;
  operations: TrackedOperation[];
  track: (op: Omit<TrackedOperation, "startedAt" | "status"> & { status?: OpStatus }) => void;
  dismissOperation: (id: string) => void;
  toasts: Toast[];
  notify: (tone: Toast["tone"], message: string) => void;
  dismissToast: (id: number) => void;
  announcement: string;
  announce: (message: string) => void;
};

const LiveContext = createContext<LiveContextValue | undefined>(undefined);

export const useLive = () => {
  const value = useContext(LiveContext);
  if (!value) throw new Error("LiveProvider ausente");
  return value;
};

const isFinal = (status: OpStatus) => status === "succeeded" || status === "failed";
const isHostOperation = (data: unknown): data is HostOperation => !!data && typeof data === "object" && "operation" in data && "status" in data;
const isOperation = (data: unknown): data is Operation => !!data && typeof data === "object" && "action" in data && "status" in data;

export function LiveProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [status, setStatus] = useState<StreamStatus>("connecting");
  const [operations, setOperations] = useState<TrackedOperation[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const toastId = useRef(0);
  const operationsRef = useRef(operations);
  operationsRef.current = operations;

  const announce = useCallback((message: string) => setAnnouncement(message), []);
  const dismissToast = useCallback((id: number) => setToasts(list => list.filter(toast => toast.id !== id)), []);
  const notify = useCallback((tone: Toast["tone"], message: string) => {
    const id = ++toastId.current;
    setToasts(list => [...list.slice(-3), { id, tone, message }]);
    setAnnouncement(message);
    if (tone !== "error") setTimeout(() => dismissToast(id), 6000);
  }, [dismissToast]);

  const refreshAll = useCallback(() => {
    for (const key of ["catalog", "alerts", "environments", "releases", "backup", "deployment"]) void client.invalidateQueries({ queryKey: [key] });
  }, [client]);

  const settle = useCallback((id: string, next: OpStatus, detail?: string) => {
    const previous = operationsRef.current.find(op => op.id === id);
    if (!previous || isFinal(previous.status)) return;
    setOperations(list => list.map(op => (op.id === id ? { ...op, status: next, detail: detail ?? op.detail } : op)));
    if (isFinal(next)) {
      notify(next === "succeeded" ? "ok" : "error", t(next === "succeeded" ? "ops.succeeded" : "ops.failed", { label: previous.label }) + (detail && next === "failed" ? `: ${detail}` : ""));
      refreshAll();
      void client.invalidateQueries({ queryKey: ["host-operation"] });
    }
  }, [client, notify, refreshAll]);

  const track = useCallback<LiveContextValue["track"]>(op => {
    setOperations(list => (list.some(item => item.id === op.id) ? list : [{ ...op, status: op.status ?? "queued", startedAt: Date.now() }, ...list].slice(0, 8)));
    setAnnouncement(t("ops.started", { label: op.label }));
  }, []);
  const dismissOperation = useCallback((id: string) => setOperations(list => list.filter(op => op.id !== id)), []);

  useEffect(() => {
    const stream = createEventStream({
      url: `${API_BASE}/events`,
      events: ["operation.updated", "deployment.status", "alert.fired", "alert.resolved", "environment.changed"],
      onStatus: setStatus,
      onPoll: refreshAll,
      onEvent: (type, raw) => {
        const event = parsePanelEvent<PanelEvent>(raw);
        const data = (event?.data ?? undefined) as unknown;
        if (type === "operation.updated" && (isOperation(data) || isHostOperation(data))) {
          settle(data.id, data.status, data.error?.detail ?? undefined);
          void client.invalidateQueries({ queryKey: ["catalog"] });
          void client.invalidateQueries({ queryKey: keys.environments });
        } else if (type === "deployment.status") {
          void client.invalidateQueries({ queryKey: ["catalog"] });
          void client.invalidateQueries({ queryKey: ["deployment"] });
        } else if (type === "alert.fired" || type === "alert.resolved") {
          void client.invalidateQueries({ queryKey: ["alerts"] });
          const alert = data as { name?: string; severity?: string } | undefined;
          setAnnouncement(t(type === "alert.fired" ? "alerts.firedLive" : "alerts.resolvedLive", { name: alert?.name ?? "" }));
        } else if (type === "environment.changed") {
          void client.invalidateQueries({ queryKey: keys.environments });
          void client.invalidateQueries({ queryKey: ["catalog"] });
          const env = data as EnvironmentStatus | undefined;
          if (env?.environment) setAnnouncement(t("env.changedLive", { env: env.environment.toUpperCase(), state: t(`envstate.${env.state}`) }));
        }
      },
    });
    return () => stream.close();
  }, [client, refreshAll, settle]);

  const activeSignature = operations.filter(op => !isFinal(op.status)).map(op => op.id).join(",");
  useEffect(() => {
    if (!activeSignature) return;
    const timer = setInterval(async () => {
      for (const op of operationsRef.current.filter(item => !isFinal(item.status))) {
        try {
          if (op.kind === "deployment" && op.appId && op.environment) {
            const result = await api.getDeploymentOperation({ appId: op.appId, environment: op.environment, operationId: op.id });
            settle(op.id, result.status, result.error?.detail);
            if (result.status !== op.status) setOperations(list => list.map(item => (item.id === op.id && !isFinal(item.status) ? { ...item, status: result.status } : item)));
          } else if (op.kind === "host") {
            const result = await api.getHostOperation({ operationId: op.id });
            settle(op.id, result.status, result.error?.detail ?? result.output ?? undefined);
            if (result.status !== op.status) setOperations(list => list.map(item => (item.id === op.id && !isFinal(item.status) ? { ...item, status: result.status } : item)));
          } else if (op.kind === "environment" && op.environment) {
            const list = await api.listEnvironments();
            const env = list.find(item => item.environment === op.environment);
            client.setQueryData(keys.environments, list);
            if (env && env.state !== "activating" && env.state !== "deactivating" && env.activeOperationId !== op.id) {
              settle(op.id, env.state === op.expected ? "succeeded" : "failed");
            } else if (env) {
              setOperations(items => items.map(item => (item.id === op.id && item.status === "queued" ? { ...item, status: "running" } : item)));
            }
          }
        } catch { /* se reintenta en el siguiente ciclo */ }
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [activeSignature, client, settle]);

  const value = useMemo<LiveContextValue>(() => ({
    status, operations, track, dismissOperation, toasts, notify, dismissToast, announcement, announce,
  }), [status, operations, track, dismissOperation, toasts, notify, dismissToast, announcement, announce]);

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}
