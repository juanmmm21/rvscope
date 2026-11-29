import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW, VIEWS, isTabKey, isViewId, storedView, viewAfterKey } from './views';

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
