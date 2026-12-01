import { expect, test, type Locator, type Page } from '@playwright/test';
import { openView } from '../e2e/views';

// Cada captura del README sale de un estado fijo del programa (ejemplo, modelo y número de
// pasos), así que volver a sacarlas da las mismas imágenes salvo cambios reales de la interfaz.
const OUT = '../docs/screenshots';
const SCHEMES = ['dark', 'light'] as const;

async function open(page: Page, scheme: (typeof SCHEMES)[number]): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#run-status')).toContainText('listo');
}

async function loadExample(page: Page, id: string): Promise<void> {
  await page.locator('#examples-open').click();
  await page.locator(`.ex-pick[data-example="${id}"]`).click();
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
}

async function step(page: Page, times: number): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await page.locator('#step').click();
  }
  await expect(page.locator('#run-status')).toContainText(`ciclo ${String(times)}`);
}

// Margen alrededor de un panel para que la imagen no quede pegada a sus líneas; siempre menor
// que la separación con lo de al lado (paneles debajo, registros a la derecha) para que no asome.
const MARGIN = 16;
const MARGIN_Y = 12;

async function shoot(page: Page, name: string, panel?: Locator): Promise<void> {
  const options = {
    path: `${OUT}/${name}.png`,
    animations: 'disabled',
    // El cursor del editor parpadea: fuera de la captura para que no salga a medias.
    caret: 'hide',
  } as const;
  if (panel === undefined) {
    await page.screenshot(options);
    return;
  }
  // Recorte en coordenadas del documento sobre la página entera: un panel más alto que la
  // ventana sale completo.
  const box = await panel.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      x: rect.left + window.scrollX,
      y: rect.top + window.scrollY,
      width: rect.width,
      height: rect.height,
    };
  });
  const width = page.viewportSize()?.width ?? box.x + box.width;
  const x = Math.max(0, box.x - MARGIN);
  await page.screenshot({
    ...options,
    fullPage: true,
    clip: {
      x,
      y: Math.max(0, box.y - MARGIN_Y),
      width: Math.min(width, box.x + box.width + MARGIN) - x,
      height: box.height + 2 * MARGIN_Y,
    },
  });
}

for (const scheme of SCHEMES) {
  test(`banco de trabajo (${scheme})`, async ({ page }) => {
    await open(page, scheme);
    await page.locator('#model').selectOption('5-etapas-forwarding');
    await step(page, 14);
    await shoot(page, `workbench-${scheme}`);
  });

  test(`ruta de datos de 5 etapas (${scheme})`, async ({ page }) => {
    await open(page, scheme);
    await page.locator('#model').selectOption('5-etapas-forwarding');
    await step(page, 14);
    await openView(page, 'Procesador');
    await shoot(page, `datapath-${scheme}`, page.locator('#datapath'));
  });
}

test('tabla del pipeline', async ({ page }) => {
  await open(page, 'dark');
  await loadExample(page, 'riesgos');
  await page.locator('#model').selectOption('2-vias');
  await step(page, 8);
  await openView(page, 'Procesador');
  // La tabla sigue al ciclo nuevo desplazándose; a los 8 ciclos cabe entera desde arriba.
  await page.locator('#pipeline-scroll').evaluate((element) => {
    element.scrollTop = 0;
  });
  await shoot(page, 'pipeline-dark', page.locator('#pipeline'));
});

test('caché', async ({ page }) => {
  await open(page, 'dark');
  await loadExample(page, 'cache');
  await openView(page, 'Caché');
  for (const kind of ['instruction', 'data']) {
    await page.locator(`.cache-block[data-kind="${kind}"]`).getByLabel('activar').check();
  }
  await page.locator('#speed').fill('10');
  await page.locator('#run').click();
  await expect(page.locator('#run-status')).toContainText('terminado', { timeout: 20_000 });
  // El panel solo se pinta a la vista: hay que llevarlo ahí antes de esperar a sus detalles.
  await page.locator('#cache').scrollIntoViewIfNeeded();
  await expect(page.locator('.cache-block[data-kind="data"] .cache-details')).toBeVisible();
  await shoot(page, 'cache-dark', page.locator('#cache'));
});

test('periféricos', async ({ page }) => {
  await open(page, 'light');
  await loadExample(page, 'perifericos');
  await openView(page, 'E/S');
  for (const index of [0, 2, 3, 6, 9, 10, 11, 13]) {
    await page.getByRole('button', { name: `Interruptor ${String(index)}`, exact: true }).click();
  }
  await page.locator('#speed').fill('10');
  await page.locator('#run').click();
  await expect(page.locator('#devices-leds-value')).toHaveText('0x2e4d', { timeout: 30_000 });
  await page.locator('#run').click();
  await shoot(page, 'devices-light', page.locator('#devices'));
});

test('comprimidas', async ({ page }) => {
  await open(page, 'light');
  await loadExample(page, 'comprimidas');
  await expect(page.locator('#isa')).toHaveValue('rv32imc');
  // Dentro de `suma`: el listado alterna 2 y 4 bytes y los registros ya tienen el vector.
  await step(page, 9);
  await shoot(page, 'compressed-light');
});

test('64 bits', async ({ page }) => {
  // Más alta que las demás: los registros de 16 cifras van en una columna y la consola, debajo;
  // el editor se estira (como si se arrastrara su asa) para que quepa el programa entero.
  await page.setViewportSize({ width: 1440, height: 1340 });
  await page.addInitScript(() => {
    localStorage.setItem('rvscope.layout', JSON.stringify({ source: 980 }));
  });
  await open(page, 'dark');
  await loadExample(page, 'rv64');
  await expect(page.locator('#isa')).toHaveValue('rv64im');
  await page.locator('#speed').fill('10');
  await page.locator('#run').click();
  await expect(page.locator('#run-status')).toContainText('terminado', { timeout: 20_000 });
  await expect(page.locator('#console-output')).toContainText('2880067194370816120');
  await shoot(page, 'rv64-dark');
});

test('chuleta', async ({ page }) => {
  await open(page, 'dark');
  await page.locator('#cheatsheet-toggle').click();
  await expect(page.locator('#cheatsheet')).toBeVisible();
  await shoot(page, 'cheatsheet-dark');
});

test('ventana de programas', async ({ page }) => {
  await open(page, 'light');
  await page.locator('#programs-open').click();
  await page.locator('#programs-name').fill('Factorial recursivo');
  await page.locator('#programs-save button[type="submit"]').click();
  await page.locator('#programs-name').fill('Práctica 3');
  await page.locator('#programs-save button[type="submit"]').click();
  await expect(page.locator('#programs-status')).toContainText('Práctica 3');
  await shoot(page, 'programs-light');
});
