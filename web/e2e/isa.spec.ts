import { expect, test, type Page } from '@playwright/test';
import { openView } from './views';

// La ISA se elige como el procesador (ADR 0007): RV32IM por defecto y RV32IMC con las
// comprimidas de la extensión C.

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

// Longitudes mezcladas: la `addi` de 4 bytes empieza en la dirección 2.
const MIXED = ['c.li a0, 5', 'addi a1, a0, 1', 'c.add a0, a1', 'c.mv a2, a0', 'li a7, 10', 'ecall'];

async function open(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
}

async function typeSource(page: Page, lines: readonly string[]): Promise<void> {
  await page.locator('.cm-content').fill(lines.join('\n'));
}

function listingRow(page: Page, index: number) {
  return page.locator('.listing-row').nth(index);
}

test('sin C una comprimida es un error; con RV32IMC se ensambla y se ejecuta', async ({ page }) => {
  await open(page);
  const isa = page.locator('#isa');
  const status = page.locator('#assembly-status');
  await expect(isa).toHaveValue('rv32im');
  await typeSource(page, MIXED);
  await expect(status).toContainText('línea 1, columna 1');
  await expect(status).toContainText('extensión C');
  await expect(page.locator('#run')).toBeDisabled();

  await isa.selectOption('rv32imc');
  await expect(status).toHaveText('ensamblado · 6 instrucciones · 18 bytes');
  await expect(listingRow(page, 0).locator('.listing-code')).toHaveText('4515');
  await expect(listingRow(page, 0).locator('.listing-text')).toHaveText('c.li a0, 5');
  await expect(listingRow(page, 0)).toHaveAttribute('title', /= addi a0, zero, 5/);
  await expect(listingRow(page, 1).locator('.listing-address')).toHaveText('0x00000002');
  await expect(listingRow(page, 1).locator('.listing-code')).toHaveText(/^[0-9a-f]{8}$/);

  await page.locator('#run').click();
  await expect(page.locator('#run-status')).toContainText('terminado con código 0');
  const a2 = page.locator('.register', {
    has: page.locator('.register-name', { hasText: 'a2' }),
  });
  await expect(a2.locator('.register-value')).toHaveText('0x0000000b');

  // Se recuerda al volver; volver a RV32IM descarta el programa porque deja de ser válido.
  await page.reload();
  await expect(isa).toHaveValue('rv32imc');
  await expect(status).toContainText('ensamblado');
  await isa.selectOption('rv32im');
  await expect(status).toContainText('extensión C');
  await expect(page.locator('#run-status')).toHaveText('sin programa ensamblado');
});

test('la ruta de datos suma 2 tras una comprimida y enseña su expansión', async ({ page }) => {
  await open(page);
  await page.locator('#isa').selectOption('rv32imc');
  await typeSource(page, MIXED);
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
  await openView(page, 'Procesador');
  const diagram = page.locator('#datapath svg');
  await page.locator('#step').click();
  await expect(diagram.getByText('+2', { exact: true })).toBeVisible();
  await expect(diagram.getByText('0x4515', { exact: true })).toBeVisible();
  await expect(diagram.locator('.dp-expansion')).toHaveText('= addi a0, zero, 5');
  await page.locator('#step').click();
  await expect(diagram.getByText('+4', { exact: true })).toBeVisible();
  await expect(diagram.locator('.dp-expansion')).toHaveText('');

  // En el segmentado lo que cuenta es lo que hay en IF.
  await page.locator('#model').selectOption('5-etapas-forwarding');
  await page.locator('#step').click();
  await expect(diagram.getByText('+2', { exact: true })).toBeVisible();
  await expect(diagram.locator('.dp-expansion')).toHaveText('= addi a0, zero, 5');
  await page.locator('#step').click();
  await expect(diagram.getByText('+4', { exact: true })).toBeVisible();
});

test('el enlace lleva la ISA, y uno de antes abre en RV32IM', async ({ page, browser }) => {
  await open(page);
  await page.locator('#isa').selectOption('rv32imc');
  await typeSource(page, MIXED);
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
  await page.locator('#programs-open').click();
  const field = page.locator('#programs-link');
  await expect(field).toHaveValue(/#code=[A-Za-z0-9_-]+&isa=rv32imc$/);
  const link = new URL(await field.inputValue());
  await page.locator('#programs-close').click();

  const other = await browser.newContext();
  const visitor = await other.newPage();
  visitor.on('pageerror', (error) => errors.push(error.message));
  await visitor.goto(link.pathname + link.hash);
  await expect(visitor.locator('#isa')).toHaveValue('rv32imc');
  await expect(visitor.locator('.cm-content')).toContainText('c.add a0, a1');
  await expect(visitor.locator('#assembly-status')).toHaveText(
    'ensamblado · 6 instrucciones · 18 bytes',
  );

  // Un enlace sin `isa` es de antes de poder elegirla: vuelve a RV32IM.
  const old = link.hash.replace(/&isa=.*$/, '').replace('#', '');
  await visitor.evaluate((fragment) => {
    window.location.hash = fragment;
  }, old);
  await expect(visitor.locator('#isa')).toHaveValue('rv32im');
  await expect(visitor.locator('#assembly-status')).toContainText('extensión C');
  await other.close();
});
