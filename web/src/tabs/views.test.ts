import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VIEW,
  VIEWS,
  isTabKey,
  isViewId,
  shortcutLabel,
  storedView,
  viewAfterKey,
  viewForShortcut,
} from './views';

describe('storedView', () => {
  it('devuelve la vista guardada si existe', () => {
    for (const view of VIEWS) {
      expect(storedView(view)).toBe(view);
    }
  });

  it('cae en la de siempre con nada, basura u otras mayúsculas', () => {
    expect(storedView(null)).toBe(DEFAULT_VIEW);
    expect(storedView('')).toBe(DEFAULT_VIEW);
    expect(storedView('pipeline')).toBe(DEFAULT_VIEW);
    expect(storedView('Memory')).toBe(DEFAULT_VIEW);
  });

  it('isViewId solo acepta las vistas', () => {
    expect(isViewId('cache')).toBe(true);
    expect(isViewId('registers')).toBe(false);
    expect(isViewId(null)).toBe(false);
  });
});

describe('viewAfterKey', () => {
  it('las flechas avanzan y retroceden una', () => {
    expect(viewAfterKey('code', 'ArrowRight')).toBe('processor');
    expect(viewAfterKey('memory', 'ArrowLeft')).toBe('processor');
  });

  it('las flechas dan la vuelta en los extremos', () => {
    expect(viewAfterKey('devices', 'ArrowRight')).toBe('code');
    expect(viewAfterKey('code', 'ArrowLeft')).toBe('devices');
  });

  it('Inicio y Fin van a la primera y la última', () => {
    expect(viewAfterKey('cache', 'Home')).toBe('code');
    expect(viewAfterKey('processor', 'End')).toBe('devices');
  });

  it('isTabKey reconoce solo las teclas de la fila', () => {
    expect(isTabKey('ArrowRight')).toBe(true);
    expect(isTabKey('End')).toBe(true);
    expect(isTabKey('ArrowDown')).toBe(false);
    expect(isTabKey('Tab')).toBe(false);
  });
});

describe('viewForShortcut', () => {
  const press = (
    code: string,
    mods: Partial<Record<'altKey' | 'shiftKey' | 'ctrlKey' | 'metaKey', boolean>>,
  ) => ({
    code,
    altKey: false,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    ...mods,
  });

  it('Alt+Mayús y el número abren la vista en ese orden', () => {
    VIEWS.forEach((view, index) => {
      expect(
        viewForShortcut(press(`Digit${String(index + 1)}`, { altKey: true, shiftKey: true })),
      ).toBe(view);
    });
    expect(viewForShortcut(press('Numpad3', { altKey: true, shiftKey: true }))).toBe('memory');
  });

  it('ignora números sin vista y otras combinaciones', () => {
    expect(viewForShortcut(press('Digit6', { altKey: true, shiftKey: true }))).toBeNull();
    expect(viewForShortcut(press('Digit0', { altKey: true, shiftKey: true }))).toBeNull();
    expect(viewForShortcut(press('Digit1', { altKey: true }))).toBeNull();
    expect(viewForShortcut(press('Digit1', { ctrlKey: true }))).toBeNull();
    expect(
      viewForShortcut(press('Digit1', { altKey: true, shiftKey: true, ctrlKey: true })),
    ).toBeNull();
    expect(
      viewForShortcut(press('Digit1', { altKey: true, shiftKey: true, metaKey: true })),
    ).toBeNull();
    expect(viewForShortcut(press('KeyA', { altKey: true, shiftKey: true }))).toBeNull();
  });

  it('shortcutLabel usa el mismo número', () => {
    expect(shortcutLabel('code')).toBe('Alt+Shift+1');
    expect(shortcutLabel('devices')).toBe('Alt+Shift+5');
  });
});
