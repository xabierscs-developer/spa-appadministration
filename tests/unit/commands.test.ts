import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  createDeploymentOperation: vi.fn(), pauseDeployment: vi.fn(), createHostOperation: vi.fn(),
}));
vi.mock("../../src/api/http", () => {
  class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }
  return { api, ApiError, getCsrfToken: () => "csrf-1" };
});

import { ApiError } from "../../src/api/http";
import { hostOperation, pendingKeyCount, runDeploymentAction } from "../../src/api/commands";

const operation = { id: "op", appId: "app", environment: "pre", action: "start", status: "queued", requestedBy: "admin", createdAt: "2026-01-01T00:00:00Z" };

beforeEach(() => { vi.clearAllMocks(); });

describe("claves de idempotencia", () => {
  it("reutiliza la clave al reintentar tras un fallo de red y la libera al éxito", async () => {
    api.createDeploymentOperation.mockRejectedValueOnce(new ApiError(0, "red")).mockResolvedValueOnce(operation);
    await expect(runDeploymentAction("app", "pre", "start")).rejects.toThrow("red");
    expect(pendingKeyCount()).toBe(1);
    await runDeploymentAction("app", "pre", "start");
    const [first, second] = api.createDeploymentOperation.mock.calls.map(call => call[0].idempotencyKey);
    expect(first).toBe(second);
    expect(pendingKeyCount()).toBe(0);
  });

  it("genera una clave nueva tras un rechazo del servidor (409)", async () => {
    api.createDeploymentOperation.mockRejectedValueOnce(new ApiError(409, "activa")).mockResolvedValueOnce(operation);
    await expect(runDeploymentAction("app", "pre", "stop")).rejects.toThrow("activa");
    expect(pendingKeyCount()).toBe(0);
    await runDeploymentAction("app", "pre", "stop");
    const [first, second] = api.createDeploymentOperation.mock.calls.map(call => call[0].idempotencyKey);
    expect(first).not.toBe(second);
  });

  it("envía el CSRF y usa el endpoint de pausa para pause/unpause", async () => {
    api.pauseDeployment.mockResolvedValue({ ...operation, action: "pause" });
    await runDeploymentAction("app", "pro", "pause");
    expect(api.pauseDeployment).toHaveBeenCalledWith(expect.objectContaining({ id: "app:pro", xCSRFToken: "csrf-1" }));
    expect(api.createDeploymentOperation).not.toHaveBeenCalled();
  });

  it("las operaciones de host llevan confirm y reautenticación", async () => {
    api.createHostOperation.mockResolvedValue({ id: "h", operation: "docker-prune", status: "queued", requestedBy: "admin", createdAt: "x" });
    await hostOperation({ operation: "docker-prune", confirm: "docker-prune", reauthPassword: "pw" });
    expect(api.createHostOperation).toHaveBeenCalledWith(expect.objectContaining({ hostOperationRequest: { operation: "docker-prune", confirm: "docker-prune", reauthPassword: "pw" } }));
  });
});
