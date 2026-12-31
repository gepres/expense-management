import { test as setup, expect } from '@playwright/test';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Setup global de autenticación. Se ejecuta UNA vez antes de cualquier
 * suite y guarda la sesión de Firebase, incluido IndexedDB, en
 * `e2e/.auth/user.json`. Solo Cuentas y Presupuestos la reutilizan.
 *
 * Requiere `TEST_EMAIL` y `TEST_PASSWORD` en `.env.test`.
 *
 * Si las variables no están seteadas, el setup queda en skip (los tests
 * que dependan de auth fallarán con un mensaje claro).
 */

const authFile = path.resolve(__dirname, '.auth/user.json');

setup('authenticate', async ({ page }) => {
  const email = process.env.TEST_EMAIL;
  const password = process.env.TEST_PASSWORD;

  if (!email || !password) {
    setup.skip(true, 'TEST_EMAIL/TEST_PASSWORD no configurados en .env.test');
  }

  // Asegurar que la carpeta .auth/ exista
  fs.mkdirSync(path.dirname(authFile), { recursive: true });

  await page.goto('/login');

  // Login con email/password
  await page.locator('input[type="email"]').fill(email!);
  await page.locator('input[type="password"]').fill(password!);
  await page.locator('button[type="submit"]').click();

  // Esperar redirect al dashboard
  await expect(page).toHaveURL('/', { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: /^Hola,/i })).toBeVisible();

  // Guardar el state autenticado
  await page.context().storageState({ path: authFile, indexedDB: true });
});
