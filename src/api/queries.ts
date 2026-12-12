import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { Environment, ListAlertsStatusEnum, ListAuditEventsResultEnum } from "../generated/app-hub";
import { api } from "./http";

export const keys = {
  session: ["session"] as const,
  me: ["me"] as const,
  catalog: (q = "", environment = "") => ["catalog", q, environment] as const,
  app: (app: string) => ["catalog", "app", app] as const,
  dependencies: (app: string, environment: Environment) => ["catalog", "dependencies", app, environment] as const,
  health: (id: string) => ["deployment", id, "health"] as const,
  versions: (id: string) => ["deployment", id, "versions"] as const,
  releases: (id: string) => ["releases", id] as const,
  environments: ["environments"] as const,
  hostMetrics: ["metrics", "host"] as const,
  hostSeries: (metric: string, from: string, to: string, step: number) => ["metrics", "host-series", metric, from, to, step] as const,
  deploymentMetrics: (id: string) => ["metrics", "deployment", id] as const,
  deploymentSeries: (id: string, metric: string, service: string, from: string, to: string, step: number) =>
    ["metrics", "deployment-series", id, metric, service, from, to, step] as const,
  alerts: (status: string, severity: string) => ["alerts", status, severity] as const,
  channels: ["channels"] as const,
  audit: (filters: object) => ["audit", filters] as const,
  backup: ["backup"] as const,
  users: ["users"] as const,
  tokens: ["ci-tokens"] as const,
};

const noRetryOnClientError = (count: number, error: unknown) =>
  count < 2 && !(error instanceof Error && "status" in error && typeof error.status === "number" && error.status >= 400 && error.status < 500);

export const useSession = () => useQuery({ queryKey: keys.session, queryFn: () => api.getAdministratorSession(), retry: false, staleTime: 60_000 });
export const useMe = (enabled = true) => useQuery({ queryKey: keys.me, queryFn: () => api.getCurrentUser(), enabled, retry: false, staleTime: 60_000 });

export const useCatalog = (q = "", environment: Environment | "" = "") =>
  useInfiniteQuery({
    queryKey: keys.catalog(q, environment),
    queryFn: ({ pageParam }) => api.listCatalogApplications({ limit: 100, cursor: pageParam || undefined, q: q || undefined, environment: environment || undefined }),
    initialPageParam: "",
    getNextPageParam: page => page.nextCursor || undefined,
    retry: noRetryOnClientError,
  });

export const useCatalogApp = (app: string) =>
  useQuery({ queryKey: keys.app(app), queryFn: () => api.getCatalogApplication({ app }), retry: noRetryOnClientError });

export const useDependencies = (app: string, environment: Environment) =>
  useQuery({ queryKey: keys.dependencies(app, environment), queryFn: () => api.getApplicationDependencies({ app, environment }), retry: noRetryOnClientError });

export const useHealth = (id: string, enabled = true) =>
  useQuery({ queryKey: keys.health(id), queryFn: () => api.getDeploymentHealth({ id }), enabled, refetchInterval: 20_000, retry: noRetryOnClientError });

export const useVersions = (id: string, enabled = true) =>
  useQuery({ queryKey: keys.versions(id), queryFn: () => api.listDeploymentVersions({ id }), enabled, retry: noRetryOnClientError });

export const useReleases = (id: string, enabled = true, limit = 20) =>
  useInfiniteQuery({
    queryKey: keys.releases(id),
    queryFn: ({ pageParam }) => api.listReleases({ id, limit, cursor: pageParam || undefined }),
    initialPageParam: "",
    getNextPageParam: page => page.nextCursor || undefined,
    enabled,
    retry: noRetryOnClientError,
  });

export const useEnvironments = () => useQuery({ queryKey: keys.environments, queryFn: () => api.listEnvironments(), retry: noRetryOnClientError });

export const useHostMetrics = () =>
  useQuery({ queryKey: keys.hostMetrics, queryFn: () => api.getHostMetrics(), refetchInterval: 15_000, retry: noRetryOnClientError });

export const useHostSeries = (metric: Parameters<typeof api.getHostMetricSeries>[0]["metric"], from: string, to: string, step: number) =>
  useQuery({ queryKey: keys.hostSeries(metric, from, to, step), queryFn: () => api.getHostMetricSeries({ metric, from, to, step }), placeholderData: keepPreviousData, retry: noRetryOnClientError });

export const useDeploymentMetrics = (id: string, enabled = true) =>
  useQuery({ queryKey: keys.deploymentMetrics(id), queryFn: () => api.getDeploymentMetrics({ id }), enabled, refetchInterval: 15_000, retry: noRetryOnClientError });

export const useDeploymentSeries = (
  id: string, metric: Parameters<typeof api.getDeploymentMetricSeries>[0]["metric"], service: string, from: string, to: string, step: number, enabled = true,
) =>
  useQuery({
    queryKey: keys.deploymentSeries(id, metric, service, from, to, step),
    queryFn: () => api.getDeploymentMetricSeries({ id, metric, service: service || undefined, from, to, step }),
    enabled,
    placeholderData: keepPreviousData,
    retry: noRetryOnClientError,
  });

export const useAlerts = (status: ListAlertsStatusEnum, severity: "" | "info" | "warning" | "critical", limit = 50) =>
  useInfiniteQuery({
    queryKey: keys.alerts(status, severity),
    queryFn: ({ pageParam }) => api.listAlerts({ status, severity: severity || undefined, limit, cursor: pageParam || undefined }),
    initialPageParam: "",
    getNextPageParam: page => page.nextCursor || undefined,
    retry: noRetryOnClientError,
  });

export const useChannels = (enabled = true) =>
  useQuery({ queryKey: keys.channels, queryFn: () => api.listNotificationChannels(), enabled, retry: noRetryOnClientError });

export type AuditFilters = { actor: string; action: string; resource: string; result: "" | ListAuditEventsResultEnum; from: string; to: string };

export const useAudit = (filters: AuditFilters, enabled = true) =>
  useInfiniteQuery({
    queryKey: keys.audit(filters),
    queryFn: ({ pageParam }) => api.listAuditEvents({
      actor: filters.actor || undefined,
      action: filters.action || undefined,
      resource: filters.resource || undefined,
      result: filters.result || undefined,
      from: filters.from ? new Date(filters.from).toISOString() : undefined,
      to: filters.to ? new Date(filters.to).toISOString() : undefined,
      limit: 50,
      cursor: pageParam || undefined,
    }),
    initialPageParam: "",
    getNextPageParam: page => page.nextCursor || undefined,
    enabled,
    retry: noRetryOnClientError,
  });

export const useBackup = () => useQuery({ queryKey: keys.backup, queryFn: () => api.getBackupStatus(), retry: noRetryOnClientError });
export const useUsers = (enabled = true) =>
  useInfiniteQuery({
    queryKey: keys.users,
    queryFn: ({ pageParam }) => api.listUsers({ limit: 100, cursor: pageParam || undefined }),
    initialPageParam: "",
    getNextPageParam: page => page.nextCursor || undefined,
    enabled,
    retry: noRetryOnClientError,
  });
export const useCiTokens = (enabled = true) =>
  useQuery({ queryKey: keys.tokens, queryFn: () => api.listCiTokens(), enabled, retry: noRetryOnClientError });
