import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { MOCK, expectNoHorizontalOverflow, inject, login, resetMock, watchConsole } from "./helpers";

test.beforeEach(async ({ request }) => { await resetMock(request); });

const ROUTES = ["/", "/apps", "/apps/app-b", "/deployments?deployment=app-b:pro", "/logs?deployment=app-b:pro", "/environments", "/metrics", "/alerts", "/audit", "/server", "/access"];

async function settle(page: Page) {
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(500);
}

for (const route of ROUTES) {
  test(`accesibilidad (axe WCAG 2.2 AA), consola limpia y sin desbordamiento: ${route}`, async ({ page }, info) => {
    const problems = watchConsole(page);
    await login(page, "admin", route);
    await settle(page);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    await expectNoHorizontalOverflow(page);
    if (info.project.name === "desktop") {
      for (const width of [768, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(250);
        await expectNoHorizontalOverflow(page);
      }
    }
    expect(problems).toEqual([]);
  });
}

test("objetivos táctiles de al menos 44 px en controles", async ({ page }) => {
  await login(page, "admin", "/apps/app-b");
  await settle(page);
  const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("button, select, input:not([type=checkbox]):not([type=radio]), .btn")]
    .filter(element => element.offsetParent !== null && !element.closest(".sr-only") && getComputedStyle(element).position !== "absolute")
    .map(element => ({ name: (element.textContent || element.getAttribute("aria-label") || element.id).trim().slice(0, 30), h: element.getBoundingClientRect().height, w: element.getBoundingClientRect().width }))
    .filter(item => item.h < 43.5 || item.w < 43.5));
  expect(small).toEqual([]);
});

test("teclado: paleta Ctrl+K, atajos g+letra, ayuda y enlace de salto", async ({ page }) => {
  await login(page, "admin", "/");
  await settle(page);
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Paleta de comandos" });
  await expect(palette).toBeVisible();
  await expect(palette.getByRole("combobox")).toBeFocused();
  await page.keyboard.type("audit");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/audit$/);
  await expect(page.getByRole("heading", { name: "Auditoría", level: 1 })).toBeVisible();

  await page.keyboard.press("Control+k");
  await page.keyboard.type("app b");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/apps\/app-b$/);

  await page.keyboard.press("Control+k");
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();

  await page.keyboard.press("g");
  await page.keyboard.press("e");
  await expect(page).toHaveURL(/\/environments$/);
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Atajos de teclado" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/apps");
  await expect(page.getByRole("heading", { name: "Aplicaciones", level: 1 })).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Saltar al contenido" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
});

test("teclado: menú de tema con flechas, Esc y persistencia del tema oscuro", async ({ page }) => {
  await login(page, "admin", "/");
  await page.getByRole("button", { name: "Tema" }).focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu", { name: "Tema" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitemradio").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Tema" }).click();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(page.getByRole("button", { name: "Tema" })).toBeFocused();
});

test("tiempo real: anuncia eventos en la región aria-live y reconecta tras perder el flujo", async ({ page, request }) => {
  await login(page, "admin", "/");
  await expect(page.getByText("En vivo").first()).toBeVisible();
  await request.post(`${MOCK}/__mock/emit`, { data: { type: "alert.fired", data: { id: "x", name: "DiskAlmostFull", severity: "critical", status: "firing", startsAt: new Date().toISOString() } } });
  await expect(page.locator('[role="status"][aria-live="polite"]').filter({ hasText: "Nueva alerta: DiskAlmostFull" })).toBeAttached();
  const reconnected = page.waitForRequest(req => req.url().endsWith("/events"));
  await request.post(`${MOCK}/__mock/disconnect-streams`, { data: {} });
  await reconnected;
  await expect(page.getByText("En vivo").first()).toBeVisible();
  await request.post(`${MOCK}/__mock/emit`, { data: { type: "alert.fired", data: { id: "y", name: "TrasReconexion", severity: "warning", status: "firing", startsAt: new Date().toISOString() } } });
  await expect(page.locator('[role="status"][aria-live="polite"]').filter({ hasText: "Nueva alerta: TrasReconexion" })).toBeAttached();
});

test("tiempo real: degrada a actualización periódica si /events no responde y se recupera", async ({ page, request }) => {
  test.setTimeout(60_000);
  await inject(request, { path: "^/events", status: 503, times: 3 });
  await login(page, "admin", "/");
  await expect(page.getByText("Actualización periódica").first()).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole("heading", { name: "Resumen", level: 1 })).toBeVisible();
  await expect(page.getByText("En vivo").first()).toBeVisible({ timeout: 25_000 });
});

test("estados de error: el resumen muestra error por tarjeta y permite reintentar", async ({ page, request }) => {
  await inject(request, { path: "^/metrics/host$", status: 503, times: 4, detail: "Motor caído" });
  await login(page, "admin", "/");
  const alert = page.getByRole("alert").filter({ hasText: "No se pudieron cargar los datos" });
  await expect(alert.first()).toBeVisible({ timeout: 15_000 });
  await alert.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByText("Tiempo activo")).toBeVisible({ timeout: 10_000 });
});
