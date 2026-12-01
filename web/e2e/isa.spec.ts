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

// RV64: un valor por encima de 2^53 tiene que verse con todas sus cifras, sin redondear, y la
// memoria con las direcciones como las escribe el programa.
const RV64 = [
  'li a0, 0x123456789abcdef1',
  'lui t0, 0xffff1',
  'sd a0, 0(t0)',
  'ld a1, 0(t0)',
  'li a7, 10',
  'ecall',
];

test('en RV64 los registros y la memoria guardan los 64 bits exactos', async ({ page }) => {
  await open(page);
  const isa = page.locator('#isa');
  await expect(isa.locator('option')).toHaveText(['RV32IM', 'RV32IMC', 'RV64IM', 'RV64IMC']);
  await isa.selectOption('rv64im');
  await typeSource(page, RV64);
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
  // El `li` de 64 bits son varias instrucciones: la fila resume sus palabras para que la
  // instrucción no se salga por la derecha, y el título las lleva todas.
  const liRow = page.locator('.listing-row').first();
  await expect(liRow.locator('.listing-code')).toHaveText(/^[0-9a-f]{8} \+\d$/);
  await expect(liRow).toHaveAttribute('title', /\(de li\)$/);
  const listingBox = await page.locator('.listing').boundingBox();
  const textBox = await liRow.locator('.listing-text').boundingBox();
  expect(listingBox).not.toBeNull();
  expect(textBox).not.toBeNull();
  if (listingBox !== null && textBox !== null) {
    expect(textBox.x).toBeLessThan(listingBox.x + listingBox.width - 40);
  }
  await page.locator('#run').click();
  await expect(page.locator('#run-status')).toContainText('terminado con código 0');

  const value = (abi: string) =>
    page
      .locator('.register', { has: page.locator('.register-name', { hasText: abi }) })
      .locator('.register-value');
  await expect(value('a0')).toHaveText('0x123456789abcdef1');
  await expect(value('a1')).toHaveText('0x123456789abcdef1');
  await expect(value('t0')).toHaveText('0xffffffffffff1000');
  await page.locator('#register-format input[value="unsigned"]').check({ force: true });
  // 2^53 es 9007199254740992: un `number` lo habría redondeado.
  await expect(value('a0')).toHaveText('1311768467463790321');

  await openView(page, 'Memoria');
  await page.locator('#memory-goto-input').fill('t0');
  await page.locator('#memory-goto-button').click();
  await expect(page.locator('#memory-status')).toContainText('0xffffffffffff1000');
  await page.locator('#memory-unit input[value="double"]').check({ force: true });
  await expect(page.locator('.memory-cell[data-target="true"]')).toHaveText('0x123456789abcdef1');
  // Sin la extensión de signo no hay memoria detrás.
  await page.locator('#memory-goto-input').fill('0xffff1000');
  await page.locator('#memory-goto-button').click();
  await expect(page.locator('#memory-status')).toContainText('no tiene memoria detrás');

  // Volver a RV32 quita las dobles palabras y deja la vista en palabras.
  await isa.selectOption('rv32im');
  await openView(page, 'Código');
  await typeSource(page, ['li a0, 1', 'li a7, 10', 'ecall']);
  await openView(page, 'Memoria');
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
  await expect(page.locator('#memory-unit input[value="double"]')).toHaveCount(0);
  await expect(page.locator('#memory-unit input[value="word"]')).toBeChecked();
});
