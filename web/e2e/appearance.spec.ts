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

async function expectAccessible(page: Page, context: string): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const found = result.violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  );
  expect(found, context).toEqual([]);
}

function background(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

for (const scheme of ['dark', 'light'] as const) {
  test(`sin fallos de accesibilidad ni de contraste en tema ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    await expectAccessible(page, 'al cargar');

    // Línea en curso, registros cambiados y lo escrito en memoria.
    for (let index = 0; index < 6; index += 1) {
      await page.locator('#step').click();
    }
    await expect(page.locator('#run-status')).toContainText('ciclo 6 ·');
    await expectAccessible(page, 'a mitad de ejecución');
    await openView(page, 'Memoria');
    await expectAccessible(page, 'con la memoria y lo escrito marcado');
    await openView(page, 'Procesador');
    await expectAccessible(page, 'con la ruta de datos del de un ciclo');

    // Ruta de datos de 5 etapas con un salto, un adelantamiento y etapas vaciadas.
    await page.locator('#model').selectOption('5-etapas-forwarding');
    for (let index = 0; index < 6; index += 1) {
      await page.locator('#step').click();
    }
    await expect(page.locator('#datapath-caption')).toContainText('(vaciada)');
    await expectAccessible(page, 'con la ruta de datos de 5 etapas');

    // Doble emisión: las dos vías apiladas, con un operando que llega de la otra vía.
    await page.locator('#model').selectOption('2-vias');
    for (let index = 0; index < 5; index += 1) {
      await page.locator('#step').click();
    }
    await expect(page.locator('#datapath-caption')).toContainText('de la vía 1');
    await expectAccessible(page, 'con la ruta de datos de la doble emisión');

    await page.locator('#model').selectOption('5-etapas-sin-riesgos');
    await expect(page.locator('#model-note')).toHaveAttribute('data-warning', 'true');
    await openView(page, 'Código');
    await page.locator('.cm-content').fill('addi a0, zero, 5000\n');
    await expect(page.locator('#assembly-status')).toHaveAttribute('data-state', 'error');
    await expectAccessible(page, 'con aviso de modelo y error de ensamblado');
  });
}

test('el tema se puede fijar, se recuerda y vuelve al del sistema', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page);
  expect(await background(page)).toBe('rgb(10, 11, 12)');
  await expect(page.getByRole('radio', { name: 'Sistema' })).toBeChecked();

  await page.locator('#theme').getByText('Claro', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await background(page)).toBe('rgb(241, 241, 236)');

  // Se aplica antes de pintar, sin esperar al núcleo.
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('radio', { name: 'Claro' })).toBeChecked();
  expect(await background(page)).toBe('rgb(241, 241, 236)');

  await page.locator('#theme').getByText('Sistema', { exact: true }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  expect(await page.evaluate(() => localStorage.getItem('rvscope.theme'))).toBeNull();
  expect(await background(page)).toBe('rgb(10, 11, 12)');
  await page.emulateMedia({ colorScheme: 'light' });
  expect(await background(page)).toBe('rgb(241, 241, 236)');
});

interface Focused {
  readonly key: string;
  readonly ring: boolean;
}

// Describe el elemento con el foco y si se ve el anillo: en él, en la etiqueta visible de una
// opción (la radio está oculta) o en el marco del editor.
function focused(page: Page): Promise<Focused | null> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body) {
      return null;
    }
    const ringed = (element: Element | null): boolean => {
      if (element === null) {
        return false;
      }
      const style = getComputedStyle(element);
      return style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2;
    };
    const target =
      active instanceof HTMLInputElement && active.type === 'radio'
        ? active.nextElementSibling
        : active.classList.contains('cm-content')
          ? active.closest('.source-body')
          : active;
    const split = active instanceof HTMLElement ? active.dataset.split : undefined;
    const key =
      active.id !== ''
        ? `#${active.id}`
        : split !== undefined
          ? `split=${split}`
          : active instanceof HTMLInputElement && active.type === 'radio'
            ? `${active.name}=${active.value}`
            : active.className;
    return { key, ring: ringed(target) };
  });
}

test('toda la página se recorre con el teclado y el foco siempre se ve', async ({ page }) => {
  await open(page);
  // Un grupo de radios es una sola parada de Tab (las flechas eligen dentro).
  const expected = [
    'skip-link',
    '#cheatsheet-toggle',
    'theme=system',
    '#model',
    '#assemble',
    '#reset',
    '#step',
    '#run',
    '#speed',
    '#tab-code',
    'cm-content',
    'split=listing',
    'split=source',
    'split=side',
    'register-format=hex',
    '#console-output',
    'split=console',
    '#console-input',
    '#console-close',
  ];
  const seen: string[] = [];
  for (let index = 0; index < 40; index += 1) {
    const before = await focused(page);
    // Dentro del editor Tab indenta: se sale con Escape y luego Tab.
    if (before?.key === 'cm-content') {
      await page.keyboard.press('Escape');
    }
    await page.keyboard.press('Tab');
    const now = await focused(page);
    if (now === null) {
      break;
    }
    expect(now.ring, `anillo de foco en ${now.key}`).toBe(true);
    if (seen.includes(now.key)) {
      break;
    }
    seen.push(now.key);
  }
  for (const key of expected) {
    expect(seen, `se llega a ${key}`).toContain(key);
  }
  expect(seen.indexOf('skip-link')).toBe(0);
  // Las vistas cerradas no están en el orden de tabulación: de la pestaña se pasa a su panel.
  expect(seen).not.toContain('#tab-memory');
  expect(seen).not.toContain('#memory-grid');
});

test('las pestañas se manejan con flechas, se recuerdan y el salto vuelve al código', async ({
  page,
}) => {
  await open(page);
  const tab = (id: string) => page.locator(`#tab-${id}`);
  await expect(tab('code')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#view-code')).toBeVisible();

  await tab('code').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tab('processor')).toBeFocused();
  await expect(tab('processor')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#view-processor')).toBeVisible();
  await expect(page.locator('#view-code')).toBeHidden();
  await page.keyboard.press('End');
  await expect(tab('devices')).toBeFocused();
  await expect(page.locator('#view-devices')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(tab('code')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(tab('cache')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(tab('memory')).toHaveAttribute('aria-selected', 'true');
  await expect(tab('memory')).toHaveAttribute('tabindex', '0');
  await expect(tab('code')).toHaveAttribute('tabindex', '-1');

  // Dentro de la vista abierta, Tab sigue por sus controles.
  await page.keyboard.press('Tab');
  await expect(page.locator('#memory-unit input[value="word"]')).toBeFocused();

  // Registros y consola están en todas las vistas, y los atajos funcionan desde cualquiera.
  await expect(page.locator('#registers')).toBeVisible();
  await expect(page.locator('#console-input')).toBeVisible();
  await page.keyboard.press('F10');
  await expect(page.locator('#run-status')).toContainText('ciclo 1 ·');

  await page.reload();
  await expect(page.locator('#run-status')).toContainText('listo');
  await expect(tab('memory')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#view-memory')).toBeVisible();

  // El enlace de salto abre el código aunque se esté en otra vista.
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cm-content')).toBeFocused();
  await expect(tab('code')).toHaveAttribute('aria-selected', 'true');

  // Cargar un ejemplo desde otra vista también lleva al código.
  await tab('cache').click();
  await page.locator('#examples-open').click();
  await page.locator('.ex-pick[data-example="bucles"]').click();
  await expect(tab('code')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.cm-content')).toBeFocused();
});

test('el enlace de salto lleva el foco al editor', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  await expect(page.locator('.skip-link')).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cm-content')).toBeFocused();
  await page.keyboard.press('F10');
  await expect(page.locator('#run-status')).toContainText('ciclo 1 ·');
});

test('en un móvil no hay scroll horizontal y todo sigue a mano', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page);
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.locator('#listing')).toBeHidden();
  for (const id of ['#model', '#step', '#run', '#speed', '#tab-code', '#console-input']) {
    const box = await page.locator(id).boundingBox();
    expect(box, id).not.toBeNull();
    if (box !== null) {
      expect(box.x, id).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, id).toBeLessThanOrEqual(360);
    }
  }
  await page.locator('#step').click();
  await expect(page.locator('#run-status')).toContainText('ciclo 1 ·');
  await expectAccessible(page, 'en pantalla estrecha');
  // Las pestañas se desplazan dentro de su fila, nunca la página.
  await page.locator('#tab-devices').click();
  await expect(page.locator('#view-devices')).toBeVisible();
  await page.locator('#tab-memory').click();
  const goto = await page.locator('#memory-goto-input').boundingBox();
  expect(goto).not.toBeNull();
  if (goto !== null) {
    expect(goto.x + goto.width).toBeLessThanOrEqual(360);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});

test('con movimiento reducido no hay transiciones', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const durations = await page.evaluate(() =>
    [...document.querySelectorAll('*')]
      .map((element) => getComputedStyle(element).transitionDuration)
      .filter((duration) => duration.split(',').some((part) => Number.parseFloat(part) > 0)),
  );
  expect(durations).toEqual([]);
});

test('Alt+Mayús y un número abren cada vista, también desde el editor', async ({ page }) => {
  await page.goto('/');
  const tab = (id: string) => page.locator(`#tab-${id}`);
  const source = await page.locator('.cm-content').textContent();
  await page.locator('.cm-content').click();
  await page.keyboard.press('Alt+Shift+Digit3');
  await expect(tab('memory')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#view-code')).toBeHidden();
  // El foco estaba en el editor, que se ha cerrado: pasa a la pestaña abierta.
  await expect(tab('memory')).toBeFocused();
  await expect(tab('memory')).toHaveAttribute('aria-keyshortcuts', 'Alt+Shift+3');
  await page.keyboard.press('Alt+Shift+Digit5');
  await expect(tab('devices')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Alt+Shift+Digit1');
  await expect(tab('code')).toHaveAttribute('aria-selected', 'true');
  // El editor no recibe el carácter del atajo.
  await expect(page.locator('.cm-content')).toHaveText(source ?? '');
  await page.reload();
  await expect(tab('code')).toHaveAttribute('aria-selected', 'true');
});
