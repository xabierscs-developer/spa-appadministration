import type {
  CiTokenCreate, Environment, HostOperationRequest, NotificationChannelInput, NotificationChannelPatch, Operation, ReleaseRequest, UserCreate, UserPatch,
} from "../generated/app-hub";
import type { DeploymentAction } from "../lib/permissions";
import { ApiError, api, getCsrfToken } from "./http";

/**
 * Una clave de idempotencia identifica un intento lógico: si la respuesta se pierde (red/5xx)
 * el reintento del usuario reutiliza la misma clave y recupera la misma operación.
 */
const STORAGE_KEY = "console.idempotency";
const memory = new Map<string, string>();

const load = (): Record<string, string> => {
  try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, string>; } catch { return Object.fromEntries(memory); }
};
const save = (value: Record<string, string>) => {
  memory.clear();
  for (const [scope, key] of Object.entries(value)) memory.set(scope, key);
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* solo memoria */ }
};

/** La clave sobrevive a una recarga de la página (sessionStorage) para poder reintentar con la misma. */
export async function withIdempotency<T>(scope: string, run: (key: string) => Promise<T>): Promise<T> {
  const stored = load();
  const key = stored[scope] ?? crypto.randomUUID();
  save({ ...stored, [scope]: key });
  const release = () => { const current = load(); delete current[scope]; save(current); };
  try {
    const result = await run(key);
    release();
    return result;
  } catch (error) {
    const retryable = error instanceof ApiError && (error.status === 0 || error.status >= 500);
    if (!retryable) release();
    throw error;
  }
}

export const pendingKeyCount = () => Object.keys(load()).length;

const csrf = () => getCsrfToken();

export function runDeploymentAction(app: string, environment: Environment, action: DeploymentAction): Promise<Operation> {
  const id = `${app}:${environment}`;
  return withIdempotency(`${id}:${action}`, idempotencyKey => {
    if (action === "pause") return api.pauseDeployment({ id, idempotencyKey, xCSRFToken: csrf() });
    if (action === "unpause") return api.unpauseDeployment({ id, idempotencyKey, xCSRFToken: csrf() });
    return api.createDeploymentOperation({ appId: app, environment, idempotencyKey, xCSRFToken: csrf(), operationRequest: { action } });
  });
}

export const createRelease = (id: string, body: ReleaseRequest) =>
  withIdempotency(`${id}:release:${body.image}`, idempotencyKey => api.createRelease({ id, idempotencyKey, xCSRFToken: csrf(), releaseRequest: body }));

export const rollback = (id: string, releaseId?: string, reason?: string) =>
  withIdempotency(`${id}:rollback:${releaseId ?? "previous"}`, idempotencyKey =>
    api.rollbackDeployment({ id, idempotencyKey, xCSRFToken: csrf(), rollbackRequest: { releaseId, reason: reason || undefined } }));

export const activatePre = (ttlMinutes?: number) =>
  withIdempotency(`pre:activate:${ttlMinutes ?? 0}`, idempotencyKey =>
    api.activatePreEnvironment({ idempotencyKey, xCSRFToken: csrf(), activateEnvironmentRequest: ttlMinutes ? { ttlMinutes } : undefined }));

export const deactivatePre = () =>
  withIdempotency("pre:deactivate", idempotencyKey => api.deactivatePreEnvironment({ idempotencyKey, xCSRFToken: csrf() }));

export const hostOperation = (body: HostOperationRequest) =>
  withIdempotency(`host:${body.operation}`, idempotencyKey => api.createHostOperation({ idempotencyKey, xCSRFToken: csrf(), hostOperationRequest: body }));

export const channels = {
  create: (body: NotificationChannelInput) => api.createNotificationChannel({ xCSRFToken: csrf(), notificationChannelInput: body }),
  update: (channelId: string, body: NotificationChannelPatch) => api.updateNotificationChannel({ channelId, xCSRFToken: csrf(), notificationChannelPatch: body }),
  remove: (channelId: string) => api.deleteNotificationChannel({ channelId, xCSRFToken: csrf() }),
  test: (channelId: string) => api.testNotificationChannel({ channelId, xCSRFToken: csrf() }),
};

export const users = {
  create: (body: UserCreate) => api.createUser({ xCSRFToken: csrf(), userCreate: body }),
  update: (userId: string, body: UserPatch) => api.updateUser({ userId, xCSRFToken: csrf(), userPatch: body }),
};

export const tokens = {
  create: (body: CiTokenCreate) => api.createCiToken({ xCSRFToken: csrf(), ciTokenCreate: body }),
  revoke: (tokenId: string) => api.revokeCiToken({ tokenId, xCSRFToken: csrf() }),
};
