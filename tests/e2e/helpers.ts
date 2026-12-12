import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const MOCK = `http://127.0.0.1:${process.env.E2E_MOCK_PORT ?? 8183}`;
export const PASSWORDS = { admin: "administration-test-password", viewer: "viewer-test-password", operator: "operator-test-password" };

export async function resetMock(request: APIRequestContext) {
  const response = await request.post(`${MOCK}/__mock/reset`, { data: {} });
  expect(response.ok()).toBeTruthy();
}

export const inject = (request: APIRequestContext, rule: { path: string; status: number; method?: string; times?: number; detail?: string }) =>
  request.post(`${MOCK}/__mock/inject`, { data: rule });

export async function login(page: Page, role: keyof typeof PASSWORDS = "admin", path = "/") {
  await page.goto(path);
  if (role !== "admin") await page.getByLabel("Usuario").fill(role);
  await page.getByLabel("Contraseña de administración").fill(PASSWORDS[role]);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
}

/** Registra errores de consola y excepciones de página; se comprueban al final de cada test. */
export function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", message => {
    if (message.type() !== "error") return;
    const text = message.text();
    // Respuestas HTTP de error provocadas a propósito por los tests (401/4xx/5xx) se registran como "Failed to load resource".
    if (/Failed to load resource/.test(text)) return;
    problems.push(text);
  });
  page.on("pageerror", error => problems.push(error.message));
  return problems;
}

export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(overflow.scroll, `desborda horizontalmente (${overflow.scroll} > ${overflow.client})`).toBeLessThanOrEqual(overflow.client);
}

