import { expect, test, type Page } from "@playwright/test";
import { MOCK, login, resetMock, watchConsole } from "./helpers";

test.beforeEach(async ({ request }) => { await resetMock(request); });

const panel = (page: Page, env: "PRE" | "PRO") => page.getByRole("region", { name: `${env} despliegue` });
const mockState = async (page: Page) => (await page.request.get(`${MOCK}/__mock/state`)).json();

test("catálogo con filtro y detalle con ambos entornos", async ({ page }) => {
  const problems = watchConsole(page);
  await login(page, "admin", "/apps");
  await expect(page.getByRole("link", { name: "Librería Punto Aparte" })).toBeVisible();
  await expect(page.getByRole("link", { name: "App B" })).toBeVisible();
  await page.getByLabel("Buscar").fill("postgres");
  await expect(page.getByRole("link", { name: "App B" })).toBeHidden();
  await page.getByRole("link", { name: "Postgres compartido" }).click();
  await expect(page.getByRole("heading", { name: "Postgres compartido", level: 1 })).toBeVisible();
  await expect(panel(page, "PRO")).toBeVisible();
  await expect(panel(page, "PRE")).toBeVisible();
  const pause = panel(page, "PRO").getByRole("button", { name: "Pausar" });
  await expect(pause).toHaveAttribute("aria-disabled", "true");
  const reasonId = await pause.getAttribute("aria-describedby");
  await expect(page.locator(`[id="${reasonId}"]`)).toHaveText(/no admite pausa/);
  await expect(panel(page, "PRO").getByText("Comprobaciones de salud")).toBeVisible();
  await expect(panel(page, "PRO").getByRole("rowheader", { name: "app", exact: true }).first()).toBeVisible();
  expect(problems).toEqual([]);
});

test("PRE se ejecuta directo con estado en vivo y PRO exige confirmación", async ({ page }) => {
  await login(page, "admin", "/apps/libreria-punto-aparte");
  await panel(page, "PRE").getByRole("button", { name: "Iniciar", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Actividad" })).toContainText("Iniciar · Librería Punto Aparte PRE");
  await expect(page.getByText("Completada: Iniciar · Librería Punto Aparte PRE").first()).toBeVisible({ timeout: 10_000 });
  await expect(panel(page, "PRE").getByText("En marcha").first()).toBeVisible();

  await panel(page, "PRO").getByRole("button", { name: "Apagar" }).click();
  const dialog = page.getByRole("dialog", { name: "Apagar Librería Punto Aparte en PRO" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancelar" })).toBeFocused();
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).toBeHidden();
  expect((await mockState(page)).operations).toHaveLength(1);
  await panel(page, "PRO").getByRole("button", { name: "Apagar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirmar" }).click();
  await expect(page.getByText("Completada: Apagar · Librería Punto Aparte PRO").first()).toBeVisible({ timeout: 10_000 });
  await expect(panel(page, "PRO").getByText("Detenido").first()).toBeVisible();
});

test("avisa de dependientes al parar y refleja un fallo de la operación", async ({ page }) => {
  await login(page, "admin", "/apps/shared-postgres");
  await panel(page, "PRO").getByRole("button", { name: "Parar" }).click();
  await expect(page.getByRole("dialog").getByText(/Otras aplicaciones dependen de esta/)).toContainText("libreria-punto-aparte:PRO");
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar" }).click();

  await page.goto("/apps/app-b");
  await panel(page, "PRO").getByRole("button", { name: "Reiniciar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirmar" }).click();
  await expect(page.getByText(/Ha fallado: Reiniciar · App B PRO/).first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("complementary", { name: "Actividad" })).toContainText("Tiempo agotado esperando la salud");
});

test("un reintento tras perder la respuesta reutiliza la clave de idempotencia", async ({ page, request }) => {
  await login(page, "admin", "/apps/app-b");
  await request.post(`${MOCK}/__mock/drop-next-operation`, { data: {} });
  await panel(page, "PRE").getByRole("button", { name: "Iniciar", exact: true }).click();
  await expect(panel(page, "PRE").getByRole("alert")).toContainText(/No se pudo conectar|Error 5/);
  await panel(page, "PRE").getByRole("button", { name: "Iniciar", exact: true }).click();
  await expect(page.getByText("Completada: Iniciar · App B PRE").first()).toBeVisible({ timeout: 10_000 });
  const state = await mockState(page);
  expect(state.operations).toHaveLength(1);
  expect(state.keys).toHaveLength(2);
  expect(state.keys[0]).toBe(state.keys[1]);
});

test("pausa y reanuda donde la capacidad lo permite", async ({ page }) => {
  await login(page, "admin", "/apps/blog-tecnico");
  await panel(page, "PRO").getByRole("button", { name: "Pausar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirmar" }).click();
  await expect(panel(page, "PRO").getByText("Pausado").first()).toBeVisible({ timeout: 10_000 });
  await expect(panel(page, "PRO").getByRole("button", { name: "Reanudar" })).toBeVisible();
});

test("los roles limitan las acciones y explican el motivo", async ({ page }) => {
  await login(page, "viewer", "/apps/app-b");
  const start = panel(page, "PRE").getByRole("button", { name: "Iniciar", exact: true });
  await expect(start).toHaveAttribute("aria-disabled", "true");
  const id = await start.getAttribute("aria-describedby");
  await expect(page.locator(`[id="${id}"]`)).toHaveText("Requiere rol operador en PRE; tu rol efectivo es lector.");
  await start.click({ force: true });
  expect((await mockState(page)).operations).toHaveLength(0);
  await expect(page.getByRole("link", { name: "Auditoría" })).toHaveCount(0);
  await page.goto("/audit");
  await expect(page.getByText("Solo para administradores")).toBeVisible();
});

test("un operador gestiona PRE pero no PRO (pausa requiere admin)", async ({ page }) => {
  await login(page, "operator", "/apps/blog-tecnico");
  const pause = panel(page, "PRO").getByRole("button", { name: "Pausar" });
  await expect(pause).toHaveAttribute("aria-disabled", "true");
  await page.goto("/apps/app-b");
  await expect(panel(page, "PRE").getByRole("button", { name: "Iniciar", exact: true })).not.toHaveAttribute("aria-disabled", "true");
});
