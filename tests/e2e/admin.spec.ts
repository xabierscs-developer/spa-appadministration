import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { login, resetMock, watchConsole } from "./helpers";

test.beforeEach(async ({ request }) => { await resetMock(request); });

test("alertas activas, histórico y filtro por severidad", async ({ page }) => {
  await login(page, "admin", "/alerts");
  const table = page.getByRole("table", { name: "Alertas" });
  await expect(table.getByText("DiskAlmostFull")).toBeVisible();
  await expect(table.getByText("AppUnhealthy")).toBeVisible();
  await expect(table.getByText("HighCpu")).toBeHidden();
  await page.getByRole("radio", { name: "Histórico" }).check({ force: true });
  await expect(table.getByText("HighCpu")).toBeVisible();
  await page.getByLabel("Severidad").selectOption("critical");
  await expect(table.getByText("HighCpu")).toBeHidden();
  await expect(table.getByText("AppUnhealthy")).toBeVisible();
});

test("canales de notificación: crear, probar, desactivar y eliminar", async ({ page }) => {
  const problems = watchConsole(page);
  await login(page, "admin", "/alerts");
  await page.getByRole("button", { name: "Añadir canal" }).click();
  const dialog = page.getByRole("dialog", { name: "Añadir canal" });
  await dialog.getByLabel("Nombre").fill("Webhook equipo");
  await dialog.getByLabel("Tipo").selectOption("webhook");
  await dialog.getByLabel("URL").fill("https://hooks.example.ts.net/x");
  await dialog.getByLabel("Secret").fill("s3cr3t");
  await dialog.getByRole("button", { name: "Guardar" }).click();
  const row = page.getByRole("row", { name: /Webhook equipo/ });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Probar" }).click();
  await expect(page.getByText(/La prueba ha fallado/).first()).toBeVisible();
  const mobile = page.getByRole("row", { name: /Móvil/ });
  await mobile.getByRole("button", { name: "Probar" }).click();
  await expect(page.getByText("Notificación de prueba enviada.").first()).toBeVisible();
  await mobile.getByRole("button", { name: "Desactivar" }).click();
  await expect(mobile.getByText("desactivado")).toBeVisible();
  await row.getByRole("button", { name: "Eliminar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Eliminar" }).click();
  await expect(row).toBeHidden();
  expect(problems).toEqual([]);
});

test("un viewer ve alertas pero no administra canales", async ({ page }) => {
  await login(page, "viewer", "/alerts");
  await expect(page.getByText("Solo los administradores gestionan canales.")).toBeVisible();
});

test("auditoría: filtros, paginación por cursor y exportación CSV", async ({ page }) => {
  await login(page, "admin", "/audit");
  const rows = page.getByRole("table", { name: "Auditoría" }).locator("tbody tr");
  await expect(rows).toHaveCount(50);
  await page.getByRole("button", { name: "Cargar más" }).click();
  await expect(rows).toHaveCount(100);
  await page.getByLabel("Resultado").selectOption("denied");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(rows).toHaveCount(19);
  await expect(page.getByText("19 eventos cargados")).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Exportar CSV \(19\)/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/^auditoria-.*\.csv$/);
  const content = (await readFile((await download.path())!, "utf8")).replace(/^\ufeff/, "");
  const lines = content.trim().split("\r\n");
  expect(lines[0]).toBe("id,occurredAt,actor,actorType,action,resource,result,sourceIp,requestId,details");
  expect(lines).toHaveLength(20);
  expect(lines.slice(1).every(line => line.includes(",denied,"))).toBe(true);
});

test("servidor: operación de host exige escribir el nombre y la contraseña", async ({ page }) => {
  const problems = watchConsole(page);
  await login(page, "admin", "/server");
  await expect(page.getByText("Correcto").first()).toBeVisible();
  await page.getByRole("button", { name: "Limpiar Docker" }).click();
  const dialog = page.getByRole("dialog", { name: "Confirmar: Limpiar Docker" });
  const confirm = dialog.getByLabel("Escribe «docker-prune» para confirmar");
  await confirm.fill("docker");
  await dialog.getByLabel("Tu contraseña").fill("x");
  await dialog.getByRole("button", { name: "Ejecutar" }).click();
  expect(await confirm.evaluate((element: HTMLInputElement) => element.validity.valid)).toBe(false);
  await expect(dialog).toBeVisible();
  await confirm.fill("docker-prune");
  await dialog.getByRole("button", { name: "Ejecutar" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Contraseña incorrecta.");
  await dialog.getByLabel("Tu contraseña").fill("administration-test-password");
  await dialog.getByRole("button", { name: "Ejecutar" }).click();
  await expect(dialog).toBeHidden();
  const reboot = page.getByRole("button", { name: "Reiniciar servidor" });
  await expect(reboot).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("Completada: Limpiar Docker").first()).toBeVisible({ timeout: 10_000 });
  await expect(reboot).not.toHaveAttribute("aria-disabled", "true");
  expect(problems).toEqual([]);
});

test("usuarios y tokens CI: el secreto se muestra una sola vez", async ({ page }) => {
  await login(page, "admin", "/access");
  await page.getByRole("button", { name: "Añadir usuario" }).click();
  const user = page.getByRole("dialog", { name: "Añadir usuario" });
  await user.getByLabel("Usuario", { exact: true }).fill("pepe");
  await user.getByLabel("Contraseña", { exact: true }).fill("corta");
  await user.getByRole("button", { name: "Guardar" }).click();
  expect(await user.getByLabel("Contraseña", { exact: true }).evaluate((element: HTMLInputElement) => element.validity.tooShort)).toBe(true);
  await user.getByLabel("Contraseña", { exact: true }).fill("una-contraseña-larga-1");
  await user.getByLabel("Rol global").selectOption("operator");
  await user.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("rowheader", { name: "pepe" })).toBeVisible();

  await page.getByRole("button", { name: "Crear token" }).click();
  const token = page.getByRole("dialog", { name: "Crear token" });
  await token.getByLabel("Nombre").fill("ci-prueba");
  await token.getByRole("button", { name: "Crear", exact: true }).click();
  const secret = page.getByRole("dialog", { name: "Token creado" });
  await expect(secret.getByRole("status")).toHaveText(/cit_[0-9a-f]{32}/);
  await secret.getByRole("button", { name: "Copiar" }).click();
  await expect(secret.getByRole("button", { name: "Copiado", exact: true })).toBeVisible();
  await secret.getByRole("button", { name: "Ya lo he copiado" }).click();
  await expect(page.getByText(/cit_[0-9a-f]{32}/)).toHaveCount(0);
  const row = page.getByRole("row", { name: /ci-prueba/ });
  await row.getByRole("button", { name: "Revocar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revocar" }).click();
  await expect(row.getByText("revocado")).toBeVisible();
});
