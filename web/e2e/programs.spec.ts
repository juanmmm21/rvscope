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

const FACTORIAL_FIRST = '# Factorial recursivo de N; el resultado queda en a0.';

async function open(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
}

async function edit(page: Page, text = '# cambio mío'): Promise<void> {
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(`\n${text}`);
}

function saved(page: Page, name: string) {
  return page.locator(`.ex-pick[data-program="${name}"]`);
}

async function save(page: Page, name: string): Promise<void> {
  await page.locator('#programs-open').click();
  await page.locator('#programs-name').fill(name);
  await page.locator('#programs-save button[type="submit"]').click();
}

// El borrador se escribe al dejar de teclear; se espera a que esté antes de recargar.
async function draftContains(page: Page, text: string): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('rvscope.draft') ?? ''))
    .toContain(text);
}

async function linkFor(page: Page): Promise<string> {
  await page.locator('#programs-open').click();
  const link = page.locator('#programs-link');
  await expect(link).toHaveValue(/#code=[A-Za-z0-9_-]+&isa=rv32im$/);
  const value = await link.inputValue();
  await page.locator('#programs-close').click();
  return value;
}

test('el borrador sobrevive a recargar y sigue contando como cambios', async ({ page }) => {
  await open(page);
  await edit(page);
  await draftContains(page, 'cambio mío');
  await page.reload();
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
  await expect(page.locator('.cm-content')).toContainText('# cambio mío');
  await page.locator('#examples-open').click();
  await expect(page.locator('.ex-pick[data-example="factorial"]')).toContainText(
    'en el editor, con cambios',
  );
});

test('guardar con nombre, cambiar y volver a abrirlo', async ({ page }) => {
  await open(page);
  await page.locator('#programs-open').click();
  await expect(page.locator('#programs-list')).toContainText('Aún no hay programas guardados');
  await expect(page.locator('#programs-name')).toBeFocused();
  // Con la ventana abierta, F10 no da pasos detrás de ella.
  await page.keyboard.press('F10');
  await page.locator('#programs-save button[type="submit"]').click();
  await expect(page.locator('#programs-status')).toHaveText('Ponle un nombre al programa.');

  await page.locator('#programs-name').fill('  Práctica   3 ');
  await page.keyboard.press('Enter');
  await expect(page.locator('#programs-status')).toHaveText(
    'Guardado como «Práctica 3» en este navegador.',
  );
  await expect(saved(page, 'Práctica 3')).toHaveAttribute('aria-current', 'true');
  await expect(saved(page, 'Práctica 3')).toContainText('en el editor');
  await page.keyboard.press('Escape');
  await expect(page.locator('#programs')).toBeHidden();
  await expect(page.locator('#programs-open')).toBeFocused();
  await expect(page.locator('#run-status')).toContainText('listo');

  // Otro ejemplo encima, sin cambios: el guardado se abre sin preguntar.
  await page.locator('#examples-open').click();
  await page.locator('.ex-pick[data-example="bucles"]').click();
  await page.locator('#programs-open').click();
  await expect(saved(page, 'Práctica 3')).not.toHaveAttribute('aria-current', 'true');
  await saved(page, 'Práctica 3').click();
  await expect(page.locator('#programs')).toBeHidden();
  await expect(page.locator('.cm-line').first()).toHaveText(FACTORIAL_FIRST);
  await expect(page.locator('.cm-content')).toBeFocused();

  // Editado tras guardar: «con cambios», y guardar con el mismo nombre no pregunta.
  await edit(page);
  await page.locator('#programs-open').click();
  await expect(page.locator('#programs-name')).toHaveValue('Práctica 3');
  await expect(saved(page, 'Práctica 3')).toContainText('en el editor, con cambios');
  await page.locator('#programs-save button[type="submit"]').click();
  await expect(page.locator('#programs-confirm')).toBeHidden();
  await expect(saved(page, 'Práctica 3')).not.toContainText('con cambios');
  await expect(saved(page, 'Práctica 3')).toContainText('líneas');
});

test('abrir un guardado con cambios sin guardar pregunta antes', async ({ page }) => {
  await open(page);
  await save(page, 'original');
  await page.locator('#programs-close').click();
  await edit(page);

  await page.locator('#programs-open').click();
  await saved(page, 'original').click();
  const confirm = page.locator('#programs-confirm');
  await expect(confirm).toContainText('Si abres «original», esos cambios se sustituyen');
  await expect(page.locator('#programs-accept')).toBeFocused();
  await page.locator('#programs-back').click();
  await expect(confirm).toBeHidden();
  await expect(page.locator('#programs-main')).toBeVisible();
  await expect(page.locator('.cm-content')).toContainText('# cambio mío');

  await saved(page, 'original').click();
  await page.locator('#programs-accept').click();
  await expect(page.locator('#programs')).toBeHidden();
  await expect(page.locator('.cm-content')).not.toContainText('# cambio mío');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.cm-content')).toContainText('# cambio mío');
});

test('un nombre repetido pide sustituir y borrar pide confirmación', async ({ page }) => {
  await open(page);
  await save(page, 'uno');
  await page.locator('#programs-close').click();
  await page.locator('#examples-open').click();
  await page.locator('.ex-pick[data-example="bucles"]').click();

  await save(page, 'uno');
  await expect(page.locator('#programs-confirm')).toContainText(
    'Ya hay un programa guardado como «uno»',
  );
  await page.locator('#programs-accept').click();
  await expect(page.locator('#programs-status')).toHaveText(
    'Guardado como «uno» en este navegador.',
  );
  await expect(page.locator('#programs .ex-pick')).toHaveCount(1);

  await page.locator('#programs-close').click();
  await page.locator('#examples-open').click();
  await page.locator('.ex-pick[data-example="factorial"]').click();
  await page.locator('#programs-open').click();
  await saved(page, 'uno').click();
  await expect(page.locator('.cm-line').first()).toHaveText(
    '# Bucles: suma de un vector y cuenta atrás.',
  );

  await page.locator('#programs-open').click();
  await page.getByRole('button', { name: 'Borrar «uno»' }).click();
  await expect(page.locator('#programs-confirm')).toContainText('No se puede deshacer');
  await page.locator('#programs-accept').click();
  await expect(page.locator('#programs-status')).toHaveText('«uno» borrado.');
  await expect(page.locator('#programs-list')).toContainText('Aún no hay programas guardados');
  // El editor no cambia al borrar.
  await expect(page.locator('.cm-line').first()).toHaveText(
    '# Bucles: suma de un vector y cuenta atrás.',
  );
});

test('un enlace lleva el código a otro navegador, y se copia', async ({ page, browser }) => {
  await open(page);
  await edit(page, '# desde el enlace ñ');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.locator('#programs-open').click();
  await expect(page.locator('#programs-link')).toHaveValue(/#code=/);
  await page.locator('#programs-copy').click();
  await expect(page.locator('#programs-status')).toHaveText(
    'Enlace copiado. Quien lo abra verá este código en su editor.',
  );
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(await page.locator('#programs-link').inputValue());

  // Otro contexto = otro navegador, sin borrador ni guardados.
  const other = await browser.newContext();
  const visitor = await other.newPage();
  visitor.on('pageerror', (error) => errors.push(error.message));
  await visitor.goto(new URL(link).pathname + new URL(link).hash);
  await expect(visitor.locator('.cm-content')).toContainText('# desde el enlace ñ');
  await expect(visitor.locator('#assembly-status')).toContainText('ensamblado');
  // El fragmento se quita: recargar no vuelve a pisar el borrador.
  await expect.poll(() => visitor.evaluate(() => window.location.hash)).toBe('');
  await visitor
    .locator('#speed')
    .fill((await visitor.locator('#speed').getAttribute('max')) ?? '8');
  await visitor.locator('#run').click();
  await expect(visitor.locator('#run-status')).toContainText('terminado');
  await other.close();
});

test('un enlace con cambios sin guardar pregunta, y se puede quedar con lo suyo', async ({
  page,
}) => {
  await open(page);
  await page.locator('#examples-open').click();
  await page.locator('.ex-pick[data-example="bucles"]').click();
  const link = await linkFor(page);
  const { hash } = new URL(link);

  await page.locator('#examples-open').click();
  await page.locator('.ex-pick[data-example="factorial"]').click();
  await edit(page);
  await draftContains(page, 'cambio mío');

  await open(page, `/${hash}`);
  await expect(page.locator('#programs')).toBeVisible();
  await expect(page.locator('#programs-confirm')).toContainText('Este enlace trae un programa');
  await page.locator('#programs-back').click();
  await expect(page.locator('#programs')).toBeHidden();
  await expect(page.locator('.cm-content')).toContainText('# cambio mío');
  await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('');

  // Pegado en la misma pestaña: solo cambia el fragmento.
  await page.evaluate((fragment) => {
    window.location.hash = fragment;
  }, hash);
  await expect(page.locator('#programs-confirm')).toBeVisible();
  await page.locator('#programs-accept').click();
  await expect(page.locator('.cm-line').first()).toHaveText(
    '# Bucles: suma de un vector y cuenta atrás.',
  );
  await page.keyboard.press('Control+z');
  await expect(page.locator('.cm-content')).toContainText('# cambio mío');
});

test('sin cambios, el enlace se abre sin preguntar', async ({ page }) => {
  await open(page);
  await page.locator('#examples-open').click();
  await page.locator('.ex-pick[data-example="consola"]').click();
  const link = await linkFor(page);
  await page.locator('#examples-open').click();
  await page.locator('.ex-pick[data-example="factorial"]').click();
  await open(page, `/${new URL(link).hash}`);
  await expect(page.locator('#programs')).toBeHidden();
  await expect(page.locator('.cm-content')).toContainText('sumar de 1 a n');
});

test('un enlace roto lo dice y deja el editor como estaba', async ({ page }) => {
  await open(page, '/#code=esto-no-es-un-programa');
  await expect(page.locator('#programs')).toBeVisible();
  await expect(page.locator('#programs-status')).toHaveText(
    'El enlace no trae un programa válido: puede que se haya copiado cortado.',
  );
  await expect(page.locator('.cm-line').first()).toHaveText(FACTORIAL_FIRST);
});

for (const scheme of ['dark', 'light'] as const) {
  test(`la ventana de programas pasa axe en modo ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    const analyze = async (): Promise<string[]> => {
      const result = await new AxeBuilder({ page })
        .include('#programs')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      return result.violations.map(
        (violation) =>
          `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
      );
    };
    await page.locator('#programs-open').click();
    await expect(page.locator('#programs-link')).toHaveValue(/#code=/);
    expect(await analyze(), `${scheme}, vacía`).toEqual([]);
    await page.locator('#programs-name').fill('mío');
    await page.keyboard.press('Enter');
    await expect(saved(page, 'mío')).toBeVisible();
    expect(await analyze(), `${scheme}, con un guardado`).toEqual([]);
    await page.getByRole('button', { name: 'Borrar «mío»' }).click();
    expect(await analyze(), `${scheme}, confirmación`).toEqual([]);
  });
}
