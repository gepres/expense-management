import { test, expect, type Page } from '@playwright/test';

/**
 * Tests E2E para funcionalidades que requieren autenticación
 * Cada test hace login inline para máxima confiabilidad
 */

const TEST_EMAIL = process.env.TEST_EMAIL || '';
const TEST_PASSWORD = process.env.TEST_PASSWORD || '';


/**
 * Helper: Login directo en el test
 */
async function doLogin(page: Page) {
  await page.goto('/login');
  await page.fill('input[type="email"]', TEST_EMAIL);
  await page.fill('input[type="password"]', TEST_PASSWORD);
  await page.click('button[type="submit"]');

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: /^Hola,/i })).toBeVisible();
}

test.describe('Dashboard Autenticado', () => {
  test('debe acceder al dashboard con usuario autenticado', async ({ page }) => {
    // Login
    await doLogin(page);

    await page.reload();
    await expect(page.getByRole('heading', { name: /^Hola,/i })).toBeVisible();

    console.log('✅ Usuario autenticado correctamente y accedió al dashboard');
  });

  test('debe mostrar contenido del dashboard', async ({ page }) => {
    // Login
    await doLogin(page);

    await expect(page.getByRole('main')).toContainText(/saldo|cuenta|gasto/i);

    console.log('✅ Dashboard tiene contenido');
  });

  test('debe poder navegar a la página de gastos', async ({ page }) => {
    // Login
    await doLogin(page);

    await page.goto('/gastos');

    // Verificar que NO redirige a login
    await expect(page).toHaveURL(/\/gastos/);

    console.log('✅ Accedió a la página de gastos');
  });

  test('debe poder navegar a presupuestos', async ({ page }) => {
    // Login
    await doLogin(page);

    await page.goto('/presupuestos');

    // Verificar que NO redirige a login
    await expect(page).toHaveURL(/\/presupuestos/);

    console.log('✅ Accedió a la página de presupuestos');
  });

  test('debe poder navegar al asistente IA', async ({ page }) => {
    // Login
    await doLogin(page);

    await page.goto('/asistente');

    // Verificar que NO redirige a login
    await expect(page).toHaveURL(/\/asistente/);

    console.log('✅ Accedió al asistente IA');
  });

  test('debe poder cerrar sesión', async ({ page, isMobile }) => {
    // Login
    await doLogin(page);
    // El aviso del emulador permanece visible, pero no bloquea el menú inferior.
    await page.addStyleTag({ content: '.firebase-emulator-warning { pointer-events: none; }' });
    
    // Determine expected button ID based on viewport
    const logoutBtnId = isMobile ? 'mobile-logout-button' : 'desktop-logout-button';
    const logoutButton = page.getByTestId(logoutBtnId);

    if (!(await logoutButton.isVisible())) {
      console.log('🔘 Logout hidden, opening menu...');
      
      const triggerId = isMobile ? 'mobile-menu-trigger' : 'user-menu-trigger';
      const trigger = page.getByTestId(triggerId);
      
      await expect(trigger).toBeVisible();
      await trigger.click();
    }

    // Wait for the text to definitely be visible
    await expect(logoutButton).toBeVisible();
    await logoutButton.click();

    // Verify redirect
    await expect(page.locator('a[href="/login"]').first()).toBeVisible();
    await page.goto('/cuentas');
    await expect(page).toHaveURL(/\/login$/);
    console.log('✅ Cerró sesión correctamente');
  });
});

test.describe('Funcionalidades Protegidas', () => {
  test('debe acceder a importar/exportar', async ({ page }) => {
    // Login
    await doLogin(page);

    await page.goto('/importar');

    await expect(page).toHaveURL(/\/importar/);
    console.log('✅ Accedió a importar/exportar');
  });

  test('debe acceder a configuración', async ({ page }) => {
    // Login
    await doLogin(page);

    await page.goto('/configuracion');

    await expect(page).toHaveURL(/\/configuracion/);
    console.log('✅ Accedió a configuración');
  });
});
