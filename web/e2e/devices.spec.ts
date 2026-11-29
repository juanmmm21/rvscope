import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openView } from './views';

// La pantalla solo se pide a la vista: con una ventana alta cabe entero junto a los controles.
test.use({ viewport: { width: 1280, height: 3600 } });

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

// Copia los interruptores a los LEDs y pinta tantos píxeles en pistacho como vale el byte bajo;
// acaba al subir el interruptor 15.
const MIRROR = `    li   t0, 0xffff0000
    li   t3, 0x8000
    li   t6, 0x00c4f27e
poll:
    lw   t1, 4(t0)
    sw   t1, 0(t0)
    andi t2, t1, 0xff
    li   t4, 0xffff1000
draw:
    beqz t2, check
    sw   t6, 0(t4)
    addi t4, t4, 4
    addi t2, t2, -1
    j    draw
check:
    and  t5, t1, t3
    beqz t5, poll
    li   a7, 10
    ecall
`;

async function load(page: Page, source: string): Promise<void> {
  await page.goto('/');
  await expect(page.locator('#run-status')).toContainText('listo');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(source);
  await expect(page.locator('#assembly-status')).toContainText('ensamblado');
  await openView(page, 'E/S');
}

function sw(page: Page, index: number) {
  return page.getByRole('button', { name: `Interruptor ${String(index)}`, exact: true });
}

test('los LEDs siguen a los interruptores y la pantalla dibuja', async ({ page }) => {
  await load(page, MIRROR);
  await expect(page.locator('#devices-map li')).toHaveText([
    'LEDs 0xffff0000 (bits 0–15)',
    'interruptores 0xffff0004 (solo lectura)',
    'pantalla 0xffff1000–0xffff1fff, 32 × 32, 0x00RRGGBB por píxel',
  ]);
  await expect(page.locator('#devices-leds-value')).toHaveText('0x0000');
  await expect(page.locator('#devices-display')).toHaveAttribute(
    'aria-label',
    'Pantalla de 32 × 32 píxeles: toda en negro',
  );

  await sw(page, 0).click();
  await sw(page, 2).click();
  await expect(sw(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#devices-switches-value')).toHaveText('0x0005');
  for (let index = 0; index < 8; index += 1) {
    await page.locator('#step').click();
  }
  await expect(page.locator('#devices-leds-value')).toHaveText('0x0005');
  await expect(page.locator('#devices-leds')).toHaveAttribute(
    'aria-label',
    'LEDs activos: 0, 2 (0x0005)',
  );
  await expect(page.locator('.led[data-on="true"]')).toHaveCount(2);

  // Ejecutando a toda velocidad: subir el 15 lo termina, con cinco píxeles dibujados.
  await page.locator('#speed').fill((await page.locator('#speed').getAttribute('max')) ?? '8');
  await page.locator('#run').click();
  await expect(page.locator('#run-status')).toContainText('ejecutando');
  await sw(page, 15).click();
  await expect(page.locator('#run-status')).toContainText('terminado con código 0');
  await expect(page.locator('#devices-leds-value')).toHaveText('0x8005');
  await expect(page.locator('#devices-display')).toHaveAttribute(
    'aria-label',
    'Pantalla de 32 × 32 píxeles: 5 con color',
  );
  const pixel = await page.locator('#devices-display').evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) {
      return [];
    }
    return [...(canvas.getContext('2d')?.getImageData(4, 0, 1, 1).data ?? [])];
  });
  expect(pixel).toEqual([0xc4, 0xf2, 0x7e, 0xff]);
});

test('paso atrás y reinicio no mueven los interruptores', async ({ page }) => {
  await load(page, MIRROR);
  await sw(page, 1).click();
  for (let index = 0; index < 6; index += 1) {
    await page.locator('#step').click();
  }
  await expect(page.locator('#devices-leds-value')).toHaveText('0x0002');
  await page.keyboard.press('Shift+F10');
  await page.keyboard.press('Shift+F10');
  await expect(page.locator('#devices-leds-value')).toHaveText('0x0000');
  await expect(page.locator('#devices-switches-value')).toHaveText('0x0002');
  await page.locator('#reset').click();
  await expect(sw(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#devices-leds-value')).toHaveText('0x0000');
});

test('escribir en los interruptores para el programa con su línea', async ({ page }) => {
  await load(page, 'li t0, 0xffff0000\nsw zero, 4(t0)\n');
  await page.locator('#run').click();
  await expect(page.locator('#run-status')).toContainText('los interruptores son de solo lectura');
  await expect(page.locator('#run-status')).toContainText('línea 2');
});

for (const scheme of ['dark', 'light'] as const) {
  test(`el panel de periféricos pasa axe en modo ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await load(page, MIRROR);
    await sw(page, 3).click();
    for (let index = 0; index < 8; index += 1) {
      await page.locator('#step').click();
    }
    await expect(page.locator('.led[data-on="true"]')).toHaveCount(1);
    const result = await new AxeBuilder({ page })
      .include('#devices')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const found = result.violations.map(
      (violation) =>
        `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
    );
    expect(found, scheme).toEqual([]);
  });
}
