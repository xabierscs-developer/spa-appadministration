import { expect, test } from "@playwright/test";
import { login, resetMock, watchConsole } from "./helpers";

test.beforeEach(async ({ request }) => { await resetMock(request); });

test("logs en tiempo real con filtros, pausa, descarga y texto escapado", async ({ page }) => {
  const problems = watchConsole(page);
  await login(page, "admin", "/logs?deployment=app-b:pro");
  const log = page.getByRole("log", { name: "Salida de logs" });
  await expect(log.locator(".log-line").first()).toBeVisible();
  await expect(log).toContainText("<b>no es html</b>");
  expect(await log.locator("b").count()).toBe(0);
  await expect(page.getByText("En vivo").first()).toBeVisible();

  await page.getByLabel("Buscar en el texto").fill("zzz-sin-resultados");
  await expect(page.getByText("Ninguna línea coincide con la búsqueda")).toBeVisible();
  await page.getByLabel("Buscar en el texto").fill("");

  const pause = page.getByRole("button", { name: /^Pausar/ });
  await pause.click();
  await expect(page.getByRole("button", { name: /^Reanudar/ })).toHaveAttribute("aria-pressed", "true");
  const frozen = await log.locator(".log-line").count();
  await page.waitForTimeout(1200);
  expect(await log.locator(".log-line").count()).toBe(frozen);
  await page.getByRole("button", { name: /^Reanudar/ }).click();

  await page.getByLabel("Servicio").fill("mysql");
  await expect.poll(async () => (await log.locator(".log-service").allTextContents()).every(text => text === "mysql") && (await log.locator(".log-service").count()) > 0, { timeout: 10_000 }).toBe(true);

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar" }).click()]);
  expect(download.suggestedFilename()).toBe("logs-app-b-pro.log");
  expect(problems).toEqual([]);
});

test("volumen alto: la lista está virtualizada y el DOM se mantiene pequeño", async ({ page }) => {
  await page.route("**/deployments/**/logs?*", route => route.continue({ url: route.request().url() + "&__rate=150" }));
  await login(page, "admin", "/logs?deployment=app-b:pro");
  const count = page.getByText(/líneas · \d+ errores/);
  await expect.poll(async () => Number(/de (\d+) líneas/.exec((await count.textContent()) ?? "")?.[1] ?? 0), { timeout: 20_000 }).toBeGreaterThan(1500);
  const rendered = await page.getByRole("log").locator(".log-line").count();
  expect(rendered).toBeLessThan(120);
});

test("entornos: enciende PRE con TTL y lo apaga con confirmación", async ({ page }) => {
  await login(page, "admin", "/environments");
  const pre = page.getByRole("region", { name: /PRE Preproducción/ });
  await expect(pre.getByText("Apagado").first()).toBeVisible();
  await pre.getByRole("radio", { name: "Otro" }).check();
  const minutes = pre.getByLabel("Minutos");
  await minutes.fill("3");
  await pre.getByRole("button", { name: "Encender PRE" }).click();
  expect(await minutes.evaluate((element: HTMLInputElement) => element.validity.rangeUnderflow)).toBe(true);
  await minutes.fill("90");
  await pre.getByRole("button", { name: "Encender PRE" }).click();
  await expect(page.getByText("Completada: Encender PRE").first()).toBeVisible({ timeout: 12_000 });
  await expect(pre.getByText("Activo").first()).toBeVisible();
  await expect(pre.getByText("Se apaga")).toBeVisible();
  await expect(pre.getByRole("button", { name: "Apagar PRE" })).not.toHaveAttribute("aria-disabled", "true");
  await pre.getByRole("button", { name: "Apagar PRE" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Apagar PRE" }).click();
  await expect(page.getByText("Completada: Apagar PRE").first()).toBeVisible({ timeout: 12_000 });
  await expect(pre.getByText("Apagado").first()).toBeVisible();
});

test("métricas del host y de una aplicación con selector de rango", async ({ page }) => {
  const problems = watchConsole(page);
  await login(page, "admin", "/metrics");
  const charts = page.getByRole("img", { name: /^(CPU|Memoria|Disco|Temperatura)\./ });
  await expect(charts.first()).toBeVisible();
  expect(await charts.count()).toBeGreaterThanOrEqual(4);
  await expect(page.getByText("Métrica no disponible")).toBeVisible();
  await page.getByRole("radio", { name: "24h" }).check({ force: true });
  await expect(charts.first()).toBeVisible();
  await page.getByLabel("Paso").selectOption("15");
  await expect(page.getByText(/supera 11000 puntos/)).toBeHidden();
  await page.getByRole("radio", { name: "7d" }).check({ force: true });
  await expect(page.getByText(/supera 11000 puntos/)).toBeVisible();
  await page.getByLabel("Paso").selectOption("auto");
  await page.getByLabel("Origen").selectOption({ label: "App B · PRO" });
  await expect(page.getByRole("img", { name: /^CPU\./ })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Red · recibido\./ })).toBeVisible();
  expect(problems).toEqual([]);
});
