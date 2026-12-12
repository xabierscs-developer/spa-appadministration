// Servidor mock del contrato app-hub/platform/openapi.yaml v1.3.0 para E2E y desarrollo sin backend.
// Sin dependencias: solo node:http. Uso: node tests/mock-server/server.mjs  (PORT, MOCK_SPEED, MOCK_HEARTBEAT_MS)
import { createServer } from "node:http";
import { randomUUID, createHash } from "node:crypto";

const PORT = Number(process.env.PORT ?? 8099);
const SPEED = Number(process.env.MOCK_SPEED ?? 1);
const HEARTBEAT = Number(process.env.MOCK_HEARTBEAT_MS ?? 15000);
const BASE = "/api/administration/v1";
const ACCOUNTS = {
  admin: { password: "administration-test-password", role: "admin" },
  viewer: { password: "viewer-test-password", role: "viewer" },
  operator: { password: "operator-test-password", role: "operator" },
};
const sha = seed => createHash("sha256").update(seed).digest("hex");
const iso = (ms = Date.now()) => new Date(ms).toISOString();

let state;
const sessions = new Map();
const sse = new Set();
let injected = [];
let eventId = 0;
let timers = [];

function seedState() {
  const now = Date.now();
  const caps = { start: true, stop: true, restart: true, pause: true, rollback: true };
  const dep = (app, environment, props = {}) => ({
    id: `${app}:${environment}`, environment, state: "running", health: "healthy", version: "1.4.2",
    imageDigest: `sha256:${sha(`${app}${environment}`)}`, deployedAt: iso(now - 86400000), capabilities: { ...caps }, observedAt: iso(now), ...props,
  });
  const apps = [
    { id: "libreria-punto-aparte", name: "Librería Punto Aparte", repository: "https://github.com/acme/libreria", dependsOn: [{ app: "shared-postgres", environment: "pro", required: true }], deployments: [dep("libreria-punto-aparte", "pro"), dep("libreria-punto-aparte", "pre", { version: "1.5.0-rc1", state: "stopped", health: "unknown" })] },
    { id: "app-b", name: "App B", repository: null, dependsOn: [{ app: "shared-postgres", environment: "pro", required: true }], deployments: [dep("app-b", "pro", { health: "degraded", state: "degraded" }), dep("app-b", "pre", { state: "stopped", health: "unknown" })] },
    { id: "shared-postgres", name: "Postgres compartido", repository: null, dependsOn: [], deployments: [dep("shared-postgres", "pro", { capabilities: { ...caps, pause: false } }), dep("shared-postgres", "pre", { state: "stopped", health: "unknown", capabilities: { ...caps, pause: false } })] },
    { id: "blog-tecnico", name: "Blog técnico", repository: "https://github.com/acme/blog", dependsOn: [], deployments: [dep("blog-tecnico", "pro", { version: null })] },
    { id: "panel-interno", name: "Panel interno", repository: null, dependsOn: [{ app: "app-b", environment: "pro", required: false }], deployments: [dep("panel-interno", "pro", { state: "paused", health: "unknown" })] },
  ];
  const releases = {};
  for (const app of apps) for (const d of app.deployments) {
    releases[d.id] = Array.from({ length: d.id === "libreria-punto-aparte:pro" ? 45 : 3 }, (_, i) => ({
      id: randomUUID(), deploymentId: d.id, image: `ghcr.io/acme/${app.id}@sha256:${sha(`${d.id}${i}`)}`, previousImage: i < 44 ? `ghcr.io/acme/${app.id}@sha256:${sha(`${d.id}${i + 1}`)}` : null,
      gitSha: sha(`git${d.id}${i}`).slice(0, 40), ref: "refs/heads/main", runUrl: `https://github.com/acme/${app.id}/actions/runs/${1000 + i}`, kind: "release",
      status: "succeeded", requestedBy: i % 2 ? "token:github-actions" : "admin", createdAt: iso(now - (i + 1) * 3600000 * 5), finishedAt: iso(now - (i + 1) * 3600000 * 5 + 60000),
    }));
    d.imageDigest = `sha256:${releases[d.id][0].image.split("sha256:")[1]}`;
  }
  return {
    apps, releases, operations: new Map(), idem: new Map(), hostOps: new Map(),
    environments: { pre: { environment: "pre", state: "inactive", activeServices: 0, cpuPercent: 0, memoryBytes: 0, activatedAt: null, expiresAt: null }, pro: { environment: "pro", state: "active", activeServices: 12, cpuPercent: 14.2, memoryBytes: 3221225472, activatedAt: iso(now - 864000000), expiresAt: null } },
    alerts: [
      { id: "a1", name: "DiskAlmostFull", severity: "warning", status: "firing", summary: "El disco / supera el 85 %", deploymentId: null, labels: { mount: "/" }, startsAt: iso(now - 7200000), endsAt: null },
      { id: "a2", name: "AppUnhealthy", severity: "critical", status: "firing", summary: "app-b no responde al health check", deploymentId: "app-b:pro", labels: {}, startsAt: iso(now - 600000), endsAt: null },
      { id: "a3", name: "HighCpu", severity: "info", status: "resolved", summary: "CPU alta durante 5 min", deploymentId: null, labels: {}, startsAt: iso(now - 86400000), endsAt: iso(now - 80000000) },
    ],
    channels: [{ id: randomUUID(), name: "Móvil", type: "ntfy", enabled: true, minSeverity: "warning", config: { url: "https://ntfy.example.ts.net", topic: "appadmin", token: "********" }, createdAt: iso(now - 9e8), lastTestAt: null, lastTestOk: null }],
    users: [
      { id: randomUUID(), username: "admin", role: "admin", permissions: { pre: "admin", pro: "admin" }, active: true, createdAt: iso(now - 9e9), lastLoginAt: iso(now - 3600000) },
      { id: randomUUID(), username: "ana", role: "operator", permissions: { pre: "operator", pro: "viewer" }, active: true, createdAt: iso(now - 5e9), lastLoginAt: null },
    ],
    tokens: [{ id: randomUUID(), name: "github-actions-libreria", prefix: "ci_9f3a", scopes: ["release:pre"], deploymentIds: ["libreria-punto-aparte:pre"], createdBy: "admin", createdAt: iso(now - 3e9), expiresAt: iso(now + 2e10), lastUsedAt: null, revoked: false }],
    audit: Array.from({ length: 130 }, (_, i) => ({
      id: `au${i}`, occurredAt: iso(now - i * 600000), actor: i % 3 ? "admin" : "token:github-actions", actorType: i % 3 ? "user" : "ci-token",
      action: ["deployment.release", "deployment.start", "host.operation.docker-prune", "user.create"][i % 4], resource: `deployment:${["app-b", "libreria-punto-aparte"][i % 2]}:pro`,
      result: i % 7 === 0 ? "denied" : i % 5 === 0 ? "failure" : "success", sourceIp: "100.64.0.7", requestId: randomUUID(), details: i % 2 ? { note: "=SUM(A1:A2)" } : {},
    })),
    backup: { configured: true, status: "ok", lastBackupAt: iso(now - 4 * 3600000), ageSeconds: 4 * 3600, sizeBytes: 5368709120, lastRestoreTestAt: iso(now - 7 * 86400000), lastOperationId: null },
  };
}

function reset() {
  for (const t of timers) clearTimeout(t);
  timers = [];
  sessions.clear();
  injected = [];
  state = seedState();
}
reset();

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
  res.end(body === undefined ? undefined : JSON.stringify(body));
};
const problem = (res, status, detail, title = detail) => {
  res.writeHead(status, { "content-type": "application/problem+json" });
  res.end(JSON.stringify({ type: "about:blank", title, status, detail }));
};
const readBody = req => new Promise(resolve => {
  let data = "";
  req.on("data", chunk => { data += chunk; });
  req.on("end", () => { try { resolve(data ? JSON.parse(data) : {}); } catch { resolve(undefined); } });
});
const cookie = req => Object.fromEntries((req.headers.cookie ?? "").split(/;\s*/).filter(Boolean).map(c => c.split("=")));
const rank = { viewer: 0, operator: 1, deployer: 2, admin: 3 };

function broadcast(type, data) {
  const id = ++eventId;
  const payload = `id: ${id}\nevent: ${type}\ndata: ${JSON.stringify({ type, occurredAt: iso(), data })}\n\n`;
  for (const client of sse) if (client.kind === "events") client.res.write(payload);
}

const findDeployment = id => state.apps.flatMap(app => app.deployments.map(d => ({ app, d }))).find(item => item.d.id === id);
const later = (ms, fn) => timers.push(setTimeout(fn, ms / SPEED));

function startOperation({ appId, environment, action, deploymentId, effect, fail }) {
  const operation = { id: randomUUID(), appId, environment, action, status: "queued", requestedBy: "admin", createdAt: iso() };
  state.operations.set(operation.id, operation);
  const found = deploymentId ? findDeployment(deploymentId) : undefined;
  if (found) found.d.activeOperationId = operation.id;
  broadcast("operation.updated", { ...operation });
  later(400, () => { operation.status = "running"; broadcast("operation.updated", { ...operation }); });
  later(1500, () => {
    if (fail) { operation.status = "failed"; operation.error = { type: "about:blank", title: "Fallo", status: 500, detail: fail }; }
    else { operation.status = "succeeded"; effect?.(); }
    operation.finishedAt = iso();
    if (found) { delete found.d.activeOperationId; found.d.observedAt = iso(); broadcast("deployment.status", { deploymentId: found.d.id, state: found.d.state, health: found.d.health }); }
    broadcast("operation.updated", { ...operation });
  });
  return operation;
}

function idempotent(req, res, scope, body, create) {
  const key = req.headers["idempotency-key"];
  if (!key || !/^[0-9a-f-]{36}$/.test(String(key))) return problem(res, 400, "Idempotency-Key obligatorio y con formato UUID");
  state.lastKeys = [...(state.lastKeys ?? []), String(key)];
  if (state.dropNext) { state.dropNext = false; return res.destroy(); }
  const fingerprint = JSON.stringify(body ?? {});
  const stored = state.idem.get(`${scope}:${key}`);
  if (stored) {
    if (stored.fingerprint !== fingerprint) return problem(res, 409, "Idempotency-Key reutilizada con otro cuerpo");
    return json(res, 202, stored.operation, { location: `${BASE}/operations/${stored.operation.id}` });
  }
  const operation = create();
  if (!operation) return;
  state.idem.set(`${scope}:${key}`, { fingerprint, operation });
  return json(res, 202, operation, { location: `${BASE}/operations/${operation.id}` });
}

function series(url, metric, host) {
  const from = new Date(url.searchParams.get("from")).getTime();
  const to = new Date(url.searchParams.get("to")).getTime();
  const step = Number(url.searchParams.get("step"));
  if (!Number.isFinite(from) || !Number.isFinite(to) || !step || (to - from) / 1000 / step > 11000) return { error: "Rango o paso inválido" };
  if (host && metric === "power") return { metric, unit: null, from: iso(from), to: iso(to), step, available: false, points: [] };
  const points = [];
  for (let t = from, i = 0; t <= to; t += step * 1000, i++) {
    const wave = (Math.sin(t / 600000) + 1) / 2;
    const value = { cpu: 10 + wave * 50, memory: 6e9 + wave * 2e9, disk: 62 + wave * 2, temperature: 48 + wave * 14, "network-rx": 1e5 + wave * 9e5, "network-tx": 5e4 + wave * 3e5, power: 30 }[metric] ?? 0;
    points.push({ t: iso(t), v: i % 37 === 36 ? null : Math.round(value * 10) / 10 });
  }
  const unit = { cpu: "%", memory: "bytes", disk: "%", temperature: "celsius", "network-rx": "bytes/s", "network-tx": "bytes/s", power: "W" }[metric];
  return { metric, unit, from: iso(from), to: iso(to), step, available: true, points };
}

function paginate(items, url, defaultLimit = 50) {
  const limit = Math.min(200, Number(url.searchParams.get("limit") ?? defaultLimit));
  const offset = url.searchParams.get("cursor") ? Number(Buffer.from(url.searchParams.get("cursor"), "base64url").toString()) : 0;
  const page = items.slice(offset, offset + limit);
  const next = offset + limit < items.length ? Buffer.from(String(offset + limit)).toString("base64url") : null;
  return { items: page, nextCursor: next };
}

function openStream(req, res, kind, extra = {}) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive", "x-accel-buffering": "no" });
  res.write(": ok\n\n");
  const client = { res, kind, ...extra };
  sse.add(client);
  const beat = setInterval(() => res.write(`event: heartbeat\ndata: {}\n\n`), HEARTBEAT);
  req.on("close", () => { clearInterval(beat); clearInterval(client.timer); sse.delete(client); });
  return client;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const method = req.method;

  if (url.pathname.startsWith("/__mock/")) {
    const body = method === "POST" ? await readBody(req) : {};
    if (url.pathname === "/__mock/reset") { reset(); return json(res, 200, { ok: true }); }
    if (url.pathname === "/__mock/inject") { injected.push({ ...body, remaining: body.times ?? Infinity }); return json(res, 200, { ok: true }); }
    if (url.pathname === "/__mock/drop-next-operation") { state.dropNext = true; return json(res, 200, { ok: true }); }
    if (url.pathname === "/__mock/state") return json(res, 200, { keys: state.lastKeys ?? [], operations: [...state.operations.values()], hostOps: [...state.hostOps.values()] });
    if (url.pathname === "/__mock/disconnect-streams") { for (const c of sse) c.res.destroy(); return json(res, 200, { closed: true }); }
    if (url.pathname === "/__mock/emit") { broadcast(body.type, body.data); return json(res, 200, { ok: true }); }
    return json(res, 404, {});
  }
  if (!url.pathname.startsWith(BASE)) return problem(res, 404, "No encontrado");
  const path = url.pathname.slice(BASE.length) || "/";

  for (const rule of injected) {
    if (rule.remaining > 0 && (!rule.method || rule.method === method) && new RegExp(rule.path).test(path)) {
      rule.remaining -= 1;
      return rule.status === 0 ? res.destroy() : problem(res, rule.status, rule.detail ?? "Error inyectado");
    }
  }

  if (path === "/session" && method === "POST") {
    const body = await readBody(req);
    const username = body?.username ?? "admin";
    const account = Object.hasOwn(ACCOUNTS, username) ? ACCOUNTS[username] : undefined;
    const role = account && account.password === body?.password ? account.role : undefined;
    if (!role) return problem(res, 401, "Contraseña incorrecta.");
    const sid = randomUUID();
    sessions.set(sid, { user: role === "admin" ? "admin" : role, role, csrf: randomUUID() });
    return json(res, 200, { user: sessions.get(sid).user, csrfToken: sessions.get(sid).csrf }, { "set-cookie": `admin_session=${sid}; HttpOnly; SameSite=Strict; Path=/` });
  }
  const session = sessions.get(cookie(req).admin_session);
  if (!session) return problem(res, 401, "Inicia sesión.");
  if (path === "/session" && method === "GET") return json(res, 200, { user: session.user, csrfToken: session.csrf });
  if (!["GET", "HEAD"].includes(method) && req.headers["x-csrf-token"] !== session.csrf && !(path === "/session")) return problem(res, 403, "Protección CSRF rechazada.");
  if (path === "/session" && method === "DELETE") { sessions.delete(cookie(req).admin_session); res.writeHead(204, { "set-cookie": "admin_session=; Max-Age=0; Path=/" }); return res.end(); }

  const need = role => rank[session.role] >= rank[role];
  const forbid = role => problem(res, 403, `Requiere rol ${role}.`);
  const user = { id: randomUUID(), username: session.user, role: session.role, permissions: { pre: session.role, pro: session.role === "operator" ? "viewer" : session.role }, active: true };
  let m;

  if (path === "/me") return json(res, 200, user);
  if (path === "/applications") {
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const env = url.searchParams.get("environment");
    const items = state.apps.filter(a => (!q || a.id.includes(q) || a.name.toLowerCase().includes(q)) && (!env || a.deployments.some(d => d.environment === env)));
    return json(res, 200, paginate(items, url, 50));
  }
  if ((m = path.match(/^\/applications\/([^/]+)$/))) {
    const app = state.apps.find(a => a.id === m[1]);
    return app ? json(res, 200, app) : problem(res, 404, "Aplicación inexistente.");
  }
  if ((m = path.match(/^\/applications\/([^/]+)\/dependencies$/))) {
    const app = state.apps.find(a => a.id === m[1]);
    const environment = url.searchParams.get("environment");
    if (!app) return problem(res, 404, "Aplicación inexistente.");
    if (!["pre", "pro"].includes(environment)) return problem(res, 400, "environment inválido");
    const dependsOn = app.dependsOn.map(d => ({ ...d }));
    const dependents = state.apps.filter(a => a.dependsOn.some(d => d.app === app.id)).map(a => ({ app: a.id, environment: "pro", required: true }));
    const level0 = dependsOn.map(d => `${d.app}:${d.environment}`);
    const start = level0.length ? [level0, [`${app.id}:${environment}`]] : [[`${app.id}:${environment}`]];
    return json(res, 200, { app: app.id, environment, dependsOn, dependents, startOrder: start, stopOrder: [...start].reverse() });
  }
  if (path === "/apps") return json(res, 200, state.apps.map(a => ({ id: a.id, name: a.name, deployments: [] })));

  if ((m = path.match(/^\/apps\/([^/]+)\/environments\/(pre|pro)\/operations$/)) && method === "POST") {
    if (!need("operator")) return forbid("operator");
    const body = await readBody(req);
    const found = findDeployment(`${m[1]}:${m[2]}`);
    if (!found) return problem(res, 404, "Despliegue inexistente.");
    if (!["start", "stop", "restart", "shutdown"].includes(body?.action)) return problem(res, 400, "Acción inválida.");
    return idempotent(req, res, found.d.id, body, () => {
      if (found.d.activeOperationId) { problem(res, 409, "Ya hay una operación activa en este despliegue."); return; }
      if (body.action === "restart" && found.d.state === "stopped") { problem(res, 409, "restart exige que la aplicación esté arrancada."); return; }
      const fail = found.d.id === "app-b:pro" && body.action === "restart" ? "Tiempo agotado esperando la salud" : undefined;
      return startOperation({ appId: m[1], environment: m[2], action: body.action, deploymentId: found.d.id, fail, effect: () => {
        const next = { start: "running", restart: "running", stop: "stopped", shutdown: "stopped" }[body.action];
        found.d.state = next; found.d.health = next === "running" ? "healthy" : "unknown";
      } });
    });
  }
  if ((m = path.match(/^\/apps\/([^/]+)\/environments\/(pre|pro)\/operations\/([0-9a-f-]{36})$/))) {
    const op = state.operations.get(m[3]);
    return op && op.appId === m[1] ? json(res, 200, op) : problem(res, 404, "Operación inexistente.");
  }
  if ((m = path.match(/^\/deployments\/([^/]+)\/(pause|unpause)$/)) && method === "POST") {
    const id = decodeURIComponent(m[1]);
    const found = findDeployment(id);
    if (!found) return problem(res, 404, "Despliegue inexistente.");
    if (!need(id.endsWith(":pro") ? "admin" : "operator")) return forbid(id.endsWith(":pro") ? "admin" : "operator");
    return idempotent(req, res, id, { action: m[2] }, () => {
      if (!found.d.capabilities.pause) { problem(res, 409, "El despliegue no admite pausa."); return; }
      if (found.d.activeOperationId) { problem(res, 409, "Operación activa."); return; }
      return startOperation({ appId: found.app.id, environment: found.d.environment, action: m[2], deploymentId: id, effect: () => { found.d.state = m[2] === "pause" ? "paused" : "running"; found.d.health = m[2] === "pause" ? "unknown" : "healthy"; } });
    });
  }
  if ((m = path.match(/^\/deployments\/([^/]+)\/(releases|rollback|health|versions|logs|logs\/snapshot)$/))) {
    const id = decodeURIComponent(m[1]);
    const found = findDeployment(id);
    if (!found) return problem(res, 404, "Despliegue inexistente.");
    const list = state.releases[id];
    if (m[2] === "releases" && method === "GET") return json(res, 200, paginate(list, url, 20));
    if (m[2] === "releases" && method === "POST") {
      if (!need("deployer")) return forbid("deployer");
      const body = await readBody(req);
      if (!/^[a-z0-9][a-z0-9./_-]*@sha256:[a-f0-9]{64}$/.test(body?.image ?? "")) return problem(res, 400, "La imagen debe ir fijada por digest sha256.");
      return idempotent(req, res, id, body, () => {
        if (found.d.activeOperationId) { problem(res, 409, "Operación activa."); return; }
        const release = { id: randomUUID(), deploymentId: id, image: body.image, previousImage: list[0]?.image ?? null, gitSha: body.gitSha, ref: body.ref, runUrl: body.runUrl ?? null, kind: "release", status: "running", requestedBy: session.user, createdAt: iso() };
        list.unshift(release);
        const op = startOperation({ appId: found.app.id, environment: found.d.environment, action: "release", deploymentId: id, effect: () => { release.status = "succeeded"; release.finishedAt = iso(); found.d.imageDigest = body.image.split("@")[1]; found.d.deployedAt = iso(); } });
        op.releaseId = release.id; release.operationId = op.id;
        return op;
      });
    }
    if (m[2] === "rollback") {
      if (!need("deployer")) return forbid("deployer");
      const body = await readBody(req);
      const target = body?.releaseId ? list.find(r => r.id === body.releaseId) : list.find(r => r.image !== found.d.imageDigest && `sha256:${r.image.split("sha256:")[1]}` !== found.d.imageDigest);
      return idempotent(req, res, id, body, () => {
        if (!target) { problem(res, 409, "No hay release anterior."); return; }
        if (found.d.activeOperationId) { problem(res, 409, "Operación activa."); return; }
        return startOperation({ appId: found.app.id, environment: found.d.environment, action: "rollback", deploymentId: id, effect: () => { found.d.imageDigest = `sha256:${target.image.split("sha256:")[1]}`; found.d.deployedAt = iso(); list.unshift({ ...target, id: randomUUID(), kind: "rollback", status: "succeeded", createdAt: iso(), requestedBy: session.user }); } });
      });
    }
    if (m[2] === "health") {
      const bad = found.d.health === "degraded";
      return json(res, 200, { deploymentId: id, status: found.d.health, observedAt: iso(), checks: [
        { name: "http-ready", service: "app", status: bad ? "unhealthy" : found.d.health === "unknown" ? "unknown" : "healthy", detail: bad ? "HTTP 503" : null, latencyMs: 42, checkedAt: iso() },
        { name: "db-connect", service: "mysql", status: "healthy", detail: null, latencyMs: 8, checkedAt: iso() },
      ] });
    }
    if (m[2] === "versions") {
      return json(res, 200, list.slice(0, 6).map((r, i) => ({ image: r.image, version: i === 0 ? found.d.version : `1.4.${10 - i}`, gitSha: r.gitSha, firstDeployedAt: r.createdAt, lastDeployedAt: r.createdAt, releaseId: r.id, current: `sha256:${r.image.split("sha256:")[1]}` === found.d.imageDigest })));
    }
    if (m[2] === "logs/snapshot") return json(res, 200, Array.from({ length: 5 }, (_, i) => ({ ts: iso(Date.now() - (5 - i) * 1000), service: "app", level: "info", message: `Línea de snapshot ${i}` })));
    if (m[2] === "logs") {
      const rate = Number(url.searchParams.get("__rate") ?? 1);
      const levelsOrder = ["debug", "info", "warn", "error"];
      const min = levelsOrder.indexOf(url.searchParams.get("level") ?? "debug");
      const serviceFilter = url.searchParams.get("service");
      const client = openStream(req, res, "logs");
      let n = 0;
      const emit = () => {
        const service = ["app", "mysql", "proxy"][n % 3];
        const level = ["info", "info", "warn", "error", "debug"][n % 5];
        n += 1;
        if (levelsOrder.indexOf(level) < min || (serviceFilter && service !== serviceFilter)) return;
        res.write(`id: ${Date.now()}-${n}\nevent: log\ndata: ${JSON.stringify({ ts: iso(), service, level, message: `Mensaje ${n} de ${id} <b>no es html</b>` })}\n\n`);
      };
      for (let i = 0; i < 5; i++) emit();
      client.timer = setInterval(() => { for (let i = 0; i < rate; i++) emit(); }, 300);
      return;
    }
  }
  if (path === "/events") { openStream(req, res, "events"); return; }

  if (path === "/environments") return json(res, 200, [state.environments.pre, state.environments.pro]);
  if ((m = path.match(/^\/environments\/pre\/(activate|deactivate)$/)) && method === "POST") {
    if (!need("operator")) return forbid("operator");
    const body = await readBody(req);
    const env = state.environments.pre;
    return idempotent(req, res, `pre-${m[1]}`, body, () => {
      if (body?.ttlMinutes != null && (body.ttlMinutes < 5 || body.ttlMinutes > 10080)) { problem(res, 400, "ttlMinutes fuera de rango."); return; }
      if (m[1] === "activate" && env.state === "active") { problem(res, 409, "PRE ya está activo."); return; }
      env.state = m[1] === "activate" ? "activating" : "deactivating";
      const op = startOperation({ appId: "pre", environment: "pre", action: m[1], effect: () => {
        const active = m[1] === "activate";
        delete env.activeOperationId; env.state = active ? "active" : "inactive"; env.activeServices = active ? 4 : 0; env.cpuPercent = active ? 6.5 : 0; env.memoryBytes = active ? 805306368 : 0;
        env.activatedAt = active ? iso() : null; env.expiresAt = active && body?.ttlMinutes ? iso(Date.now() + body.ttlMinutes * 60000) : null;
        broadcast("environment.changed", { ...env });
      } });
      env.activeOperationId = op.id;
      later(1600, () => { delete env.activeOperationId; });
      return op;
    });
  }

  if (path === "/metrics/host") return json(res, 200, { collectedAt: iso(), uptimeSeconds: 864000, loadAverage: [0.4, 0.5, 0.6], cpu: { usagePercent: 12.5 + Math.round(Math.random() * 10), cores: 4 }, memory: { totalBytes: 17179869184, usedBytes: 6442450944, swapUsedBytes: null }, disks: [{ mount: "/", totalBytes: 500107862016, usedBytes: 120000000000 }], network: [{ interface: "eth0", rxBytesPerSec: 1200, txBytesPerSec: 800 }], temperatures: { available: true, sensors: [{ name: "cpu-package", celsius: 52 }] }, power: { available: false, value: null, unit: null } });
  if (path === "/metrics/host/series") {
    const result = series(url, url.searchParams.get("metric"), true);
    return result.error ? problem(res, 400, result.error) : json(res, 200, result);
  }
  if ((m = path.match(/^\/metrics\/deployments\/([^/]+)(\/series)?$/))) {
    const id = decodeURIComponent(m[1]);
    if (!findDeployment(id)) return problem(res, 404, "Despliegue inexistente.");
    if (m[2]) { const result = series(url, url.searchParams.get("metric"), false); return result.error ? problem(res, 400, result.error) : json(res, 200, result); }
    return json(res, 200, { deploymentId: id, collectedAt: iso(), containers: [{ service: "app", container: `${id}-app-1`, cpuPercent: 3.2, memoryBytes: 268435456, memoryLimitBytes: 536870912, networkRxBytesPerSec: 1200, networkTxBytesPerSec: 800 }, { service: "mysql", container: `${id}-mysql-1`, cpuPercent: 1.1, memoryBytes: 402653184, memoryLimitBytes: null, networkRxBytesPerSec: null, networkTxBytesPerSec: null }] });
  }

  if (path === "/alerts") {
    const status = url.searchParams.get("status") ?? "firing";
    const severity = url.searchParams.get("severity");
    return json(res, 200, paginate(state.alerts.filter(a => (status === "all" || a.status === status) && (!severity || a.severity === severity)), url));
  }
  if (path === "/notification-channels" || path.startsWith("/notification-channels/")) {
    if (!need("admin")) return forbid("admin");
    if (path === "/notification-channels") {
      if (method === "GET") return json(res, 200, state.channels);
      const body = await readBody(req);
      if (!body?.name || !body?.type || !body?.config) return problem(res, 400, "Canal inválido.");
      if (state.channels.some(c => c.name === body.name)) return problem(res, 409, "Ya existe un canal con ese nombre.");
      const masked = Object.fromEntries(Object.entries(body.config).map(([k, v]) => [k, /token|secret/i.test(k) ? "********" : v]));
      const channel = { id: randomUUID(), name: body.name, type: body.type, enabled: body.enabled ?? true, minSeverity: body.minSeverity ?? "warning", config: masked, createdAt: iso(), lastTestAt: null, lastTestOk: null };
      state.channels.push(channel);
      return json(res, 201, channel);
    }
    m = path.match(/^\/notification-channels\/([^/]+)(\/test)?$/);
    const channel = state.channels.find(c => c.id === m?.[1]);
    if (!channel) return problem(res, 404, "Canal inexistente.");
    if (m[2]) { channel.lastTestAt = iso(); channel.lastTestOk = channel.type !== "webhook"; return json(res, 200, { ok: channel.lastTestOk, testedAt: iso(), detail: channel.lastTestOk ? null : "HTTP 500 del destino" }); }
    if (method === "GET") return json(res, 200, channel);
    if (method === "DELETE") { state.channels = state.channels.filter(c => c !== channel); res.writeHead(204); return res.end(); }
    if (method === "PATCH") { const body = await readBody(req); Object.assign(channel, { ...body, config: { ...channel.config, ...(body.config ?? {}) } }); return json(res, 200, channel); }
  }

  if (path === "/audit") {
    if (!need("admin")) return forbid("admin");
    const f = k => url.searchParams.get(k);
    const items = state.audit.filter(e => (!f("actor") || e.actor.includes(f("actor"))) && (!f("action") || e.action.includes(f("action"))) && (!f("resource") || e.resource.includes(f("resource"))) && (!f("result") || e.result === f("result")) && (!f("from") || e.occurredAt >= f("from")) && (!f("to") || e.occurredAt <= f("to")));
    return json(res, 200, paginate(items, url));
  }

  if (path === "/host/operations" && method === "POST") {
    if (!need("admin")) return forbid("admin");
    const body = await readBody(req);
    if (body?.confirm !== body?.operation) return problem(res, 400, "confirm debe ser igual a la operación.");
    if (body?.reauthPassword !== "administration-test-password") return problem(res, 401, "Reautenticación incorrecta.");
    return idempotent(req, res, "host", body, () => {
      if ([...state.hostOps.values()].some(o => o.status === "running" || o.status === "queued")) { problem(res, 409, "Ya hay una operación de host activa."); return; }
      const op = { id: randomUUID(), operation: body.operation, status: "queued", requestedBy: session.user, createdAt: iso(), output: null };
      state.hostOps.set(op.id, op);
      broadcast("operation.updated", { ...op });
      later(400, () => { op.status = "running"; broadcast("operation.updated", { ...op }); });
      later(1500, () => { op.status = "succeeded"; op.finishedAt = iso(); op.output = `${body.operation} completada`; if (body.operation === "run-backup") { state.backup.lastBackupAt = iso(); state.backup.ageSeconds = 0; } broadcast("operation.updated", { ...op }); });
      return op;
    });
  }
  if ((m = path.match(/^\/host\/operations\/([0-9a-f-]{36})$/))) {
    if (!need("admin")) return forbid("admin");
    const op = state.hostOps.get(m[1]);
    return op ? json(res, 200, op) : problem(res, 404, "Operación inexistente.");
  }
  if (path === "/backups") return json(res, 200, state.backup);

  if (path === "/users") {
    if (!need("admin")) return forbid("admin");
    if (method === "GET") return json(res, 200, { items: state.users, nextCursor: null });
    const body = await readBody(req);
    if (!/^[a-z0-9._-]{3,40}$/.test(body?.username ?? "") || (body?.password ?? "").length < 12) return problem(res, 400, "Usuario o contraseña inválidos.");
    if (state.users.some(u => u.username === body.username)) return problem(res, 409, "El usuario ya existe.");
    const created = { id: randomUUID(), username: body.username, role: body.role, permissions: body.permissions ?? { pre: body.role, pro: body.role }, active: true, createdAt: iso(), lastLoginAt: null };
    state.users.push(created);
    return json(res, 201, created);
  }
  if ((m = path.match(/^\/users\/([^/]+)$/))) {
    if (!need("admin")) return forbid("admin");
    const target = state.users.find(u => u.id === m[1]);
    if (!target) return problem(res, 404, "Usuario inexistente.");
    if (method === "GET") return json(res, 200, target);
    const body = await readBody(req);
    if (target.role === "admin" && state.users.filter(u => u.role === "admin" && u.active).length === 1 && ((body.role && body.role !== "admin") || body.active === false)) return problem(res, 409, "No se puede degradar al último administrador.");
    const { password, ...rest } = body; void password;
    Object.assign(target, rest);
    return json(res, 200, target);
  }
  if (path === "/ci-tokens") {
    if (!need("admin")) return forbid("admin");
    if (method === "GET") return json(res, 200, state.tokens);
    const body = await readBody(req);
    if (!body?.name || !Array.isArray(body?.scopes) || body.scopes.length === 0) return problem(res, 400, "Token inválido (name y scopes).");
    const token = { id: randomUUID(), name: body.name, prefix: "ci_" + randomUUID().slice(0, 4), scopes: body.scopes, deploymentIds: body.deploymentIds ?? [], createdBy: session.user, createdAt: iso(), expiresAt: body.expiresAt ?? null, lastUsedAt: null, revoked: false };
    state.tokens.push(token);
    return json(res, 201, { ...token, secret: `cit_${randomUUID().replaceAll("-", "")}` });
  }
  if ((m = path.match(/^\/ci-tokens\/([^/]+)$/)) && method === "DELETE") {
    if (!need("admin")) return forbid("admin");
    const token = state.tokens.find(t => t.id === m[1]);
    if (!token) return problem(res, 404, "Token inexistente.");
    token.revoked = true;
    res.writeHead(204);
    return res.end();
  }
  return problem(res, 404, `Ruta no implementada en el mock: ${method} ${path}`);
});

const HOST = process.env.HOST ?? "127.0.0.1";
server.listen(PORT, HOST, () => console.log(`mock app-hub escuchando en http://${HOST}:${PORT}${BASE}`));
