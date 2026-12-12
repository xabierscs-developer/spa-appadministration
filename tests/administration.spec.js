import { test, expect } from '@playwright/test';

const appId = 'libreria-punto-aparte';
const base = '/api/administration/v1';
const session = { user: 'admin', csrfToken: 'csrf-test-token' };
const operationId = '78e1298b-8a5c-4246-96bd-e7cf4f15bc4a';

async function setup(page, { loseFirstResponse = false } = {}) {
  let loggedIn = false;
  let operation;
  const requests = [];
  await page.route(`**${base}/**`, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice(base.length);
    if (path === '/session') {
      if (request.method() === 'POST') loggedIn = true;
      if (request.method() === 'DELETE') loggedIn = false;
      return route.fulfill({ status: loggedIn ? 200 : 401, json: loggedIn ? session : { detail: 'Inicia sesión.' } });
    }
    if (!loggedIn) return route.fulfill({ status: 401, json: { detail: 'Inicia sesión.' } });
    if (path === '/apps') {
      return route.fulfill({ json: [{ id: appId, name: 'Librería Punto Aparte', deployments: ['pre', 'pro'].map(environment => ({
        appId, environment, state: 'running', observedAt: new Date().toISOString(),
        services: [{ name: 'app', state: 'running' }, { name: 'mysql', state: 'running' }],
      })) }] });
    }
    if (request.method() === 'POST' && path.endsWith('/operations')) {
      requests.push({ path, key: request.headers()['idempotency-key'], csrf: request.headers()['x-csrf-token'], ...request.postDataJSON() });
      operation = { id: operationId, appId, environment: path.includes('/pro/') ? 'pro' : 'pre',
        action: request.postDataJSON().action, status: 'succeeded', requestedBy: 'admin',
        createdAt: new Date().toISOString(), finishedAt: new Date().toISOString() };
      if (loseFirstResponse && requests.length === 1) return route.abort('failed');
      return route.fulfill({ status: 202, json: operation });
    }
    if (operation && path.endsWith(operation.id)) return route.fulfill({ json: operation });
    return route.fulfill({ status: 404, json: { detail: 'Operación inexistente.' } });
  });
  await page.goto('/');
  await page.getByLabel('Contraseña de administración').fill('administration-test-password');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Librería Punto Aparte' })).toBeVisible();
  return requests;
}

test('PRE executes directly and PRO requires confirmation', async ({ page }) => {
  const requests = await setup(page);
  await page.getByRole('button', { name: 'Parar', exact: true }).click();
  await expect(page.getByText('Parar · Completada')).toBeVisible();
  expect(requests[0].path).toContain('/pre/');
  expect(requests[0].csrf).toBe(session.csrfToken);
  await page.getByRole('button', { name: 'PRO Producción', exact: true }).click();
  await page.getByRole('button', { name: 'Apagar', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  expect(requests).toHaveLength(1);
  await page.getByRole('button', { name: 'Apagar', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.getByText('Apagar · Completada')).toBeVisible();
  expect(requests[1].path).toContain('/pro/');
  expect(requests[1].action).toBe('shutdown');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: `test-results/administration-${test.info().project.name}.png`, fullPage: true });
});

test('lost response can be retried after reload with the same idempotency key', async ({ page }) => {
  const requests = await setup(page, { loseFirstResponse: true });
  await page.getByRole('button', { name: 'Reiniciar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reintentar solicitud' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Reintentar solicitud' }).click();
  await expect(page.getByText('Reiniciar · Completada')).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0].key).toBe(requests[1].key);
});

test('Escape cancels a production confirmation after an earlier confirmed action', async ({ page }) => {
  const requests = await setup(page);
  await page.getByRole('button', { name: 'PRO Producción', exact: true }).click();
  await page.getByRole('button', { name: 'Parar', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.getByText('Parar · Completada')).toBeVisible();
  await page.getByRole('button', { name: 'Apagar', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  expect(requests).toHaveLength(1);
});
