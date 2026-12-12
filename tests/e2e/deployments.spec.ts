import { expect, test, type Page } from "@playwright/test";
import { MOCK, login, resetMock, watchConsole } from "./helpers";

test.beforeEach(async ({ request }) => { await resetMock(request); });

const IMAGE = `ghcr.io/acme/libreria@sha256:${"a".repeat(64)}`;
const SHA = "b".repeat(40);
const mockState = async (page: Page) => (await page.request.get(`${MOCK}/__mock/state`)).json();

test("historial paginado por cursor", async ({ page }) => {
  const problems = watchConsole(page);
  await login(page, "admin", "/deployments?deployment=libreria-punto-aparte:pro");
  const rows = page.getByRole("table", { name: "Historial" }).locator("tbody tr");
  await expect(rows).toHaveCount(20);
  await page.getByRole("button", { name: "Cargar más" }).click();
  await expect(rows).toHaveCount(40);
  await page.getByRole("button", { name: "Cargar más" }).click();
  await expect(rows).toHaveCount(45);
  await expect(page.getByRole("button", { name: "Cargar más" })).toBeHidden();
  expect(problems).toEqual([]);
});

test("valida el formulario de release y despliega por digest con confirmación en PRO", async ({ page }) => {
  await login(page, "admin", "/deployments?deployment=libreria-punto-aparte:pro");
  const image = page.getByLabel("Imagen (por digest)");
  await image.fill("ghcr.io/acme/libreria:latest");
  await page.getByLabel("Commit SHA").fill(SHA);
  await page.getByRole("button", { name: "Desplegar", exact: true }).click();
  expect(await image.evaluate((element: HTMLInputElement) => element.validity.valid)).toBe(false);
  expect(await image.evaluate(element => getComputedStyle(element).borderColor)).not.toBe("");
  await expect(page.getByRole("dialog")).toBeHidden();

  await image.fill(IMAGE);
  await page.getByRole("button", { name: "Desplegar", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /Desplegar en Librería Punto Aparte · PRO/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Desplegar", exact: true }).click();
  await expect(page.getByText("Completada: Release · Librería Punto Aparte PRO").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("table", { name: "Historial" }).locator("tbody tr").first()).toContainText("sha256:aaaaaaaaaaaa");
  await expect(page.getByText("vigente")).toBeVisible();
});

test("rollback con comparación de versiones", async ({ page }) => {
  await login(page, "admin", "/deployments?deployment=libreria-punto-aparte:pre");
  await page.getByRole("button", { name: "Revertir a esta" }).first().click();
  const dialog = page.getByRole("dialog", { name: /Rollback de Librería Punto Aparte · PRE/ });
  await expect(dialog).toBeVisible();
  const compare = dialog.getByRole("table", { name: "Comparación de versiones" });
  await expect(compare.getByRole("columnheader", { name: "Vigente" })).toBeVisible();
  await expect(compare.getByRole("columnheader", { name: "Destino" })).toBeVisible();
  await expect(compare.getByRole("rowheader", { name: "Digest" })).toBeVisible();
  await dialog.getByLabel("Motivo (opcional)").fill("regresión en producción");
  await dialog.getByRole("button", { name: "Revertir", exact: true }).click();
  await expect(page.getByText("Completada: Rollback · Librería Punto Aparte PRE").first()).toBeVisible({ timeout: 10_000 });
  expect((await mockState(page)).operations.some((op: { action: string }) => op.action === "rollback")).toBe(true);
});

test("PRE: ruta de PRE sin confirmación y viewer no puede desplegar", async ({ page }) => {
  await login(page, "viewer", "/deployments?deployment=app-b:pre");
  const submit = page.getByRole("button", { name: "Desplegar", exact: true });
  await expect(submit).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("Requiere rol desplegador en PRE").first()).toBeAttached();
});
