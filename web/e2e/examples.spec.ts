import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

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
  // A la máxima velocidad: lo que se prueba es el resultado, no la animación.
  await page.locator('#speed').fill((await page.locator('#speed').getAttribute('max')) ?? '8');
}

function pick(page: Page, id: string) {
  return page.locator(`.ex-pick[data-example="${id}"]`);
}

async function edit(page: Page): Promise<void> {
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n# cambio mío');
}

test('la lista enseña los ocho ejemplos y marca el que está en el editor', async ({ page }) => {
  await open(page);
  await page.locator('#examples-open').click();
  const dialog = page.locator('#examples');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#examples-open')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.ex-title')).toHaveText([
    'Bucles',
    'Funciones y pila',
    'Consola',
    'Riesgos de datos',
    'Caché',
    'Periféricos',
    'Comprimidas',
    '64 bits',
  ]);
  const factorial = pick(page, 'factorial');
  await expect(factorial).toHaveAttribute('aria-current', 'true');
  await expect(factorial).toContainText('en el editor');
  await expect(factorial).toBeFocused();

  // Con la ventana abierta, F10 no da pasos detrás de ella.
  await page.keyboard.press('F10');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#examples-open')).toBeFocused();
  await expect(page.locator('#examples-open')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#run-status')).toContainText('listo');
});

test('sin cambios, el ejemplo se carga al elegirlo, ensamblado y listo', async ({ page }) => {
  await open(page);
  await page.locator('.cm-line').nth(6).click();
  await page.keyboard.press('F9');
  await expect(page.locator('.cm-breakpoint').filter({ visible: true })).toHaveCount(1);

  await page.locator('#examples-open').click();
  await pick(page, 'bucles').click();
  await expect(page.locator('#examples')).toBeHidden();
  await expect(page.locator('.cm-line').first()).toHaveText(
    '# Bucles: suma de un vector y cuenta atrás.',
  );
  await expect(page.locator('.cm-content')).toBeFocused();
  // Los puntos de parada eran del programa anterior.
  await expect(page.locator('.cm-breakpoint').filter({ visible: true })).toHaveCount(0);
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');

  await page.locator('#run').click();
  await expect(page.locator('#run-status')).toContainText('terminado con código 0');
  await expect(page.locator('#console-output')).toHaveText('41\n5 4 3 2 1 ');

  await page.locator('#examples-open').click();
  await expect(pick(page, 'bucles')).toHaveAttribute('aria-current', 'true');
  await expect(pick(page, 'factorial')).not.toHaveAttribute('aria-current', 'true');
});

test('con cambios, pide confirmación y Ctrl+Z los recupera', async ({ page }) => {
  await open(page);
  await edit(page);
  await page.locator('#examples-open').click();
  await expect(pick(page, 'factorial')).toContainText('en el editor, con cambios');

  await pick(page, 'cache').click();
  const confirm = page.locator('#examples-confirm');
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('Si cargas «Caché», esos cambios se sustituyen');
  await expect(page.locator('#examples-list')).toBeHidden();
  await expect(page.locator('#examples-replace')).toBeFocused();

  await page.locator('#examples-back').click();
  await expect(confirm).toBeHidden();
  await expect(pick(page, 'cache')).toBeFocused();
  await expect(page.locator('.cm-content')).toContainText('# cambio mío');

  await pick(page, 'cache').click();
  await page.locator('#examples-replace').click();
  await expect(page.locator('#examples')).toBeHidden();
  await expect(page.locator('.cm-line').first()).toHaveText(
    '# Caché: recorrer una matriz por filas o por columnas.',
  );
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');

  await page.keyboard.press('Control+z');
  await expect(page.locator('.cm-content')).toContainText('# cambio mío');
  await expect(page.locator('.cm-line').first()).toHaveText(
    '# Factorial recursivo de N; el resultado queda en a0.',
  );
});

test('el ejemplo de riesgos sale mal sin detección de riesgos', async ({ page }) => {
  await open(page);
  await page.locator('#examples-open').click();
  await pick(page, 'riesgos').click();
  await page.locator('#model').selectOption('5-etapas-forwarding');
  await page.locator('#run').click();
  await expect(page.locator('#console-output')).toHaveText('22');
  await page.locator('#model').selectOption('5-etapas-sin-riesgos');
  await page.locator('#run').click();
  await expect(page.locator('#run-status')).toContainText('terminado con código 0');
  await expect(page.locator('#console-output')).toHaveText('-1');
});

test('el ejemplo de comprimidas cambia la ISA a RV32IMC y se ejecuta en todos los modelos', async ({
  page,
}) => {
  await open(page);
  await expect(page.locator('#isa')).toHaveValue('rv32im');
  await page.locator('#examples-open').click();
  await pick(page, 'comprimidas').click();
  await expect(page.locator('#isa')).toHaveValue('rv32imc');
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
  // Una comprimida en el listado con 4 cifras y su expansión, a 2 bytes de la anterior.
  await expect(page.locator('.listing-row', { hasText: '45a1' })).toContainText('0x00000008');
  for (const model of ['un-ciclo', '5-etapas-forwarding', '2-vias']) {
    await page.locator('#model').selectOption(model);
    await page.locator('#run').click();
    await expect(page.locator('#run-status')).toContainText('terminado con código 0');
    await expect(page.locator('#console-output')).toHaveText('41\n82');
  }

  // Se recuerda, y un ejemplo sin ISA propia la deja como está.
  await page.reload();
  await expect(page.locator('#isa')).toHaveValue('rv32imc');
  await page.locator('#examples-open').click();
  await pick(page, 'bucles').click();
  await expect(page.locator('#isa')).toHaveValue('rv32imc');
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
});

test('el ejemplo de 64 bits cambia la ISA a RV64IM y escribe fib(90) entero', async ({ page }) => {
  await open(page);
  await page.locator('#examples-open').click();
  await pick(page, 'rv64').click();
  await expect(page.locator('#isa')).toHaveValue('rv64im');
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
  for (const model of ['un-ciclo', '5-etapas-forwarding', '2-vias']) {
    await page.locator('#model').selectOption(model);
    await page.locator('#run').click();
    await expect(page.locator('#run-status')).toContainText('terminado con código 0');
    // fib(90) pasa de 2^53: si algo lo convirtiera a `number` en el camino, saldría redondeado.
    await expect(page.locator('#console-output')).toHaveText(
      '2880067194370816120\n0x27f80ddaa1ba7878\n-1581614984\n2713352312',
    );
  }
});

for (const scheme of ['dark', 'light'] as const) {
  test(`la ventana de ejemplos pasa axe en modo ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    await edit(page);
    await page.locator('#examples-open').click();
    const analyze = async (): Promise<string[]> => {
      const result = await new AxeBuilder({ page })
        .include('#examples')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      return result.violations.map(
        (violation) =>
          `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
      );
    };
    expect(await analyze(), `${scheme}, lista`).toEqual([]);
    await pick(page, 'perifericos').click();
    await expect(page.locator('#examples-confirm')).toBeVisible();
    expect(await analyze(), `${scheme}, confirmación`).toEqual([]);
  });
}
