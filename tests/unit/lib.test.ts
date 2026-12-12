import { describe, expect, it } from "vitest";
import { formatBytes, formatDuration, formatPercent, formatRelative, shortDigest, shortSha, splitDeploymentId } from "../../src/lib/format";
import { csvCell, toCsv } from "../../src/lib/csv";
import { effectiveRole, gate, requiredRoleForAction, roleAtLeast } from "../../src/lib/permissions";
import { linePath, niceMax, summarize } from "../../src/components/charts";
import { t } from "../../src/i18n";
import { es } from "../../src/i18n/es";
import type { User } from "../../src/generated/app-hub";

describe("formato", () => {
  it("formatea bytes con unidades binarias y valores nulos", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toMatch(/^1,5 KiB$/);
    expect(formatBytes(17179869184)).toMatch(/^16 GiB$/);
    expect(formatBytes(null)).toBe("—");
  });
  it("formatea duraciones y porcentajes", () => {
    expect(formatDuration(864000)).toBe("10 d 0 h");
    expect(formatDuration(3700)).toBe("1 h 1 min");
    expect(formatDuration(42)).toBe("42 s");
    expect(formatPercent(12.54)).toMatch(/^12,5\s?%$/);
    expect(formatPercent(undefined)).toBe("—");
  });
  it("abrevia digests y SHAs y separa el id de despliegue", () => {
    expect(shortDigest(`ghcr.io/acme/app@sha256:${"ab".repeat(32)}`)).toBe("sha256:abababababab");
    expect(shortSha("9fceb02d0ae598e95dc970b74767f19372d61af8")).toBe("9fceb02");
    expect(splitDeploymentId("libreria-punto-aparte:pre")).toEqual({ app: "libreria-punto-aparte", environment: "pre" });
  });
  it("expresa tiempos relativos en español", () => {
    expect(formatRelative(new Date(Date.now() - 3 * 3600_000).toISOString())).toMatch(/hace 3 horas/);
  });
});

describe("csv", () => {
  it("escapa comillas, comas y saltos de línea", () => {
    expect(csvCell('di "hola", adiós')).toBe('"di ""hola"", adiós"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell(null)).toBe("");
  });
  it("neutraliza fórmulas (CSV injection) y serializa objetos", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
  });
  it("construye filas con CRLF", () => {
    expect(toCsv(["a", "b"], [[1, "x,y"]])).toBe('a,b\r\n1,"x,y"\r\n');
  });
});

const user = (role: User["role"], pre: User["role"], pro: User["role"]): User => ({ id: "1", username: "u", role, permissions: { pre, pro }, active: true });

describe("permisos", () => {
  it("compara roles por jerarquía", () => {
    expect(roleAtLeast("deployer", "operator")).toBe(true);
    expect(roleAtLeast("viewer", "operator")).toBe(false);
    expect(roleAtLeast(undefined, "viewer")).toBe(false);
  });
  it("el rol por entorno solo puede reducir el global", () => {
    expect(effectiveRole(user("admin", "operator", "viewer"), "pro")).toBe("viewer");
    expect(effectiveRole(user("operator", "admin", "admin"), "pre")).toBe("operator");
    expect(effectiveRole(user("operator", "admin", "admin"))).toBe("operator");
  });
  it("gate indica el rol requerido y el efectivo", () => {
    expect(gate(user("admin", "viewer", "admin"), "operator", "pre")).toEqual({ allowed: false, required: "operator", actual: "viewer" });
  });
  it("pausa en PRO exige admin; el resto operador", () => {
    expect(requiredRoleForAction("pause", "pro")).toBe("admin");
    expect(requiredRoleForAction("pause", "pre")).toBe("operator");
    expect(requiredRoleForAction("restart", "pro")).toBe("operator");
  });
});

describe("gráficos", () => {
  it("calcula un máximo redondeado", () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(63)).toBe(100);
    expect(niceMax(1.3)).toBe(2);
    expect(niceMax(4200)).toBe(5000);
  });
  it("corta la línea en los huecos (null)", () => {
    const d = linePath([{ t: 0, v: 1 }, { t: 1, v: 2 }, { t: 2, v: null }, { t: 3, v: 4 }], x => x * 10, y => y);
    expect(d).toBe("M0.0 1.0L10.0 2.0M30.0 4.0");
  });
  it("resume mín/máx/último ignorando huecos", () => {
    expect(summarize([{ t: 0, v: 3 }, { t: 1, v: null }, { t: 2, v: 9 }])).toEqual({ min: 3, max: 9, avg: 6, last: 9 });
    expect(summarize([{ t: 0, v: null }])).toBeUndefined();
  });
});

describe("i18n", () => {
  it("interpola parámetros y conserva los desconocidos", () => {
    expect(t("action.confirmTitle", { action: "Parar", app: "App B", env: "PRO" })).toBe("Parar App B en PRO");
    expect(t("perm.required", { role: "x", env: "PRE" })).toContain("{actual}");
  });
  it("no tiene textos vacíos", () => {
    for (const [key, value] of Object.entries(es)) expect(value.length, key).toBeGreaterThan(0);
  });
});
