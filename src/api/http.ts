import { Configuration, DefaultApi } from "../generated/app-hub";
import type { Problem } from "../generated/app-hub";

export const API_BASE = "/api/administration/v1";

export class ApiError extends Error {
  readonly status: number;
  readonly problem?: Problem;
  constructor(status: number, message: string, problem?: Problem) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.problem = problem;
  }
}

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();
export const onUnauthorized = (listener: Listener) => {
  unauthorizedListeners.add(listener);
  return () => void unauthorizedListeners.delete(listener);
};

let csrf = "";
export const setCsrfToken = (token: string) => { csrf = token; };
export const getCsrfToken = () => csrf;

export const newIdempotencyKey = () => crypto.randomUUID();

export async function toApiError(response: Response): Promise<ApiError> {
  let problem: Problem | undefined;
  try {
    const body = await response.clone().json();
    if (body && typeof body === "object" && "detail" in body) problem = body as Problem;
  } catch { /* cuerpo no JSON */ }
  return new ApiError(response.status, problem?.detail || problem?.title || `Error ${response.status}`, problem);
}

export const api = new DefaultApi(new Configuration({
  basePath: API_BASE,
  credentials: "same-origin",
  middleware: [{
    // Errores HTTP -> ApiError con el problema+json del contrato.
    async post({ response, url }) {
      if (response.ok) return response;
      const error = await toApiError(response);
      const path = new URL(url, location.origin).pathname;
      // 401 en /session o en la reautenticación de host (contraseña incorrecta) no significa sesión caducada.
      if (error.status === 401 && !path.endsWith("/session") && !path.includes("/host/operations") && !path.endsWith("/backups/run")) unauthorizedListeners.forEach(listener => listener());
      throw error;
    },
    // Fallos de red -> ApiError(0).
    async onError({ error }) {
      if ((error as Error)?.name === "AbortError") throw error;
      throw new ApiError(0, "No se pudo conectar con el servicio.");
    },
  }],
}));
export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError;
