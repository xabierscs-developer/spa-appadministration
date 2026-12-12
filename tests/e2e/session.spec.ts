import { expect, test } from "@playwright/test";
import { inject, login, resetMock, watchConsole } from "./helpers";

test.beforeEach(async ({ request }) => { await resetMock(request); });

test("rechaza contraseñas incorrectas, abre sesión y la cierra", async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Consola de infraestructura" })).toBeVisible();
  await page.getByLabel("Contraseña de administración").fill("mala");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Usuario o contraseña incorrectos.");
  await page.getByLabel("Contraseña de administración").fill("administration-test-password");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Resumen", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Cuenta" }).click();
  await page.getByRole("menuitem", { name: "Cerrar sesión" }).click();
  await expect(page.getByLabel("Contraseña de administración")).toBeVisible();
  expect(problems).toEqual([]);
});

test("una sesión caducada pide reautenticación en un modal sin perder la página", async ({ page, request }) => {
  await login(page, "admin", "/apps");
  await expect(page.getByRole("heading", { name: "Aplicaciones", level: 1 })).toBeVisible();
  await inject(request, { path: "^/applications", status: 401, times: 1 });
  await page.getByLabel("Buscar").fill("app");
  const dialog = page.getByRole("dialog", { name: "Sesión caducada" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Contraseña de administración").fill("administration-test-password");
  await dialog.getByRole("button", { name: "Entrar" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "Aplicaciones", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "App B" })).toBeVisible();
});

test("el usuario por defecto es admin y se puede entrar con otro usuario de /users", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByLabel("Usuario")).toHaveValue("admin");
  await page.getByLabel("Usuario").fill("operator");
  await page.getByLabel("Contraseña de administración").fill("administration-test-password");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Usuario o contraseña incorrectos.");
  await page.getByLabel("Contraseña de administración").fill("operator-test-password");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Resumen", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cuenta: operator" })).toBeVisible();
});
