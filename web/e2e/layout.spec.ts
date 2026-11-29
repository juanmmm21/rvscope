import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openView } from './views';

// Ningún flujo puede dejar errores en la consola del navegador.
let errors: string[] = [];

test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
  });
});

test.afterEach(() => {
  expect(errors).toEqual([]);
});

async function open(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
  await expect(page.locator('#run-status')).toContainText('listo');
}

function handle(page: Page, id: string) {
  return page.locator(`[data-split="${id}"]`);
}

async function size(page: Page, selector: string, axis: 'x' | 'y'): Promise<number> {
  return page.locator(selector).evaluate((element, which) => {
    const box = element.getBoundingClientRect();
    return Math.round(which === 'x' ? box.width : box.height);
  }, axis);
}

// Arrastra el separador `dx`/`dy` píxeles con el ratón, en dos tramos como lo haría una mano.
async function drag(page: Page, id: string, dx: number, dy: number): Promise<void> {
  await handle(page, id).scrollIntoViewIfNeeded();
  const box = await handle(page, id).boundingBox();
  if (box === null) {
    throw new Error(`el separador ${id} no está a la vista`);
  }
  const x = box.x + box.width / 2;
  const y = box.y + Math.min(box.height / 2, 300);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2);
  await page.mouse.move(x + dx, y + dy);
  await page.mouse.up();
}

test('arrastrar cambia los tamaños, se recuerdan y el doble clic los devuelve', async ({
  page,
}) => {
  await open(page);
  const side = await size(page, '#side-column', 'x');
  const listing = await size(page, '#listing', 'x');
  const source = await size(page, '#source-body', 'y');
  const consoleHeight = await size(page, '#console-output', 'y');

  await drag(page, 'side', -100, 0);
  await drag(page, 'listing', 80, 0);
  await drag(page, 'source', 0, -120);
  await drag(page, 'console', 0, 90);
  expect(await size(page, '#side-column', 'x')).toBe(side + 100);
  expect(await size(page, '#listing', 'x')).toBe(listing - 80);
  expect(await size(page, '#source-body', 'y')).toBe(source - 120);
  expect(await size(page, '#console-output', 'y')).toBe(consoleHeight + 90);

  // El código máquina sigue alineado con su línea del editor tras cambiar los tamaños.
  await page.locator('#step').click();
  const line = await page.locator('.cm-exec-line').boundingBox();
  const row = await page.locator('.listing-row[data-kind="next"]').boundingBox();
  expect(line).not.toBeNull();
  expect(row).not.toBeNull();
  if (line !== null && row !== null) {
    expect(Math.abs(line.y - row.y)).toBeLessThanOrEqual(1);
  }

  await page.reload();
  await expect(page.locator('#run-status')).toContainText('listo');
  expect(await size(page, '#side-column', 'x')).toBe(side + 100);
  expect(await size(page, '#source-body', 'y')).toBe(source - 120);
  expect(await size(page, '#console-output', 'y')).toBe(consoleHeight + 90);

  await handle(page, 'side').dblclick();
  expect(await size(page, '#side-column', 'x')).toBe(side);
  const stored = await page.evaluate(() => localStorage.getItem('rvscope.layout'));
  expect(JSON.parse(stored ?? '{}')).toEqual({
    listing: listing - 80,
    source: source - 120,
    console: consoleHeight + 90,
  });
});

test('los separadores no se salen de sus límites', async ({ page }) => {
  await open(page);
  await drag(page, 'side', 2000, 0);
  expect(await size(page, '#side-column', 'x')).toBe(240);
  await drag(page, 'source', 0, -2000);
  expect(await size(page, '#source-body', 'y')).toBe(160);
  await expect(handle(page, 'source')).toHaveAttribute('aria-valuenow', '160');
  await expect(handle(page, 'source')).toHaveAttribute('aria-valuemin', '160');
});

test('con el teclado: flechas, Mayús, Inicio y Fin', async ({ page }) => {
  await open(page);
  const separator = handle(page, 'console');
  await expect(separator).toHaveAttribute('role', 'separator');
  await expect(separator).toHaveAttribute('aria-orientation', 'horizontal');
  await expect(separator).toHaveAttribute('aria-label', 'Alto de la consola');
  await expect(separator).toHaveAttribute('aria-controls', 'console-output');
  const start = await size(page, '#console-output', 'y');

  await separator.focus();
  await page.keyboard.press('ArrowDown');
  expect(await size(page, '#console-output', 'y')).toBe(start + 16);
  await page.keyboard.press('Shift+ArrowDown');
  expect(await size(page, '#console-output', 'y')).toBe(start + 16 + 64);
  await page.keyboard.press('Shift+ArrowUp');
  expect(await size(page, '#console-output', 'y')).toBe(start + 16);
  // Las flechas del otro eje no lo mueven.
  await page.keyboard.press('ArrowLeft');
  expect(await size(page, '#console-output', 'y')).toBe(start + 16);
  await page.keyboard.press('Home');
  expect(await size(page, '#console-output', 'y')).toBe(48);
  await expect(separator).toHaveAttribute('aria-valuenow', '48');
  await page.keyboard.press('End');
  const max = Number(await separator.getAttribute('aria-valuemax'));
  expect(await size(page, '#console-output', 'y')).toBe(max);

  const side = handle(page, 'side');
  await expect(side).toHaveAttribute('aria-orientation', 'vertical');
  const width = await size(page, '#side-column', 'x');
  await side.focus();
  await page.keyboard.press('ArrowLeft');
  expect(await size(page, '#side-column', 'x')).toBe(width + 16);
});

test('memoria y pipeline cambian de alto en su pestaña', async ({ page }) => {
  await open(page);
  await openView(page, 'Memoria');
  const memory = await size(page, '#memory-scroll', 'y');
  await drag(page, 'memory', 0, 100);
  expect(await size(page, '#memory-scroll', 'y')).toBe(memory + 100);

  await page.locator('#model').selectOption('5-etapas-forwarding');
  await openView(page, 'Procesador');
  for (let index = 0; index < 8; index += 1) {
    await page.locator('#step').click();
  }
  await expect(page.locator('#run-status')).toContainText('ciclo 8 ·');
  const pipeline = await size(page, '#pipeline-scroll', 'y');
  await drag(page, 'pipeline', 0, -60);
  expect(await size(page, '#pipeline-scroll', 'y')).toBe(pipeline - 60);
});

test('un diseño guardado roto o enorme no rompe la página', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('rvscope.layout', '{"side":99999,"source":"alto","foo":1}');
  });
  await open(page);
  const app = await size(page, '#app', 'x');
  expect(await size(page, '#side-column', 'x')).toBe(Math.floor(app * 0.55));
});

test('en un móvil no hay separador de columnas y los demás siguen a mano', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page);
  await expect(handle(page, 'side')).toBeHidden();
  await expect(handle(page, 'listing')).toBeHidden();
  await expect(handle(page, 'source')).toBeVisible();
  await expect(handle(page, 'console')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const scheme of ['dark', 'light'] as const) {
  test(`los separadores pasan axe en tema ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    await drag(page, 'console', 0, 40);
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(result.violations.map((violation) => violation.id)).toEqual([]);
  });
}
