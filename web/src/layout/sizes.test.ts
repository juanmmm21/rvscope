import { describe, expect, it } from 'vitest';
import {
  KEY_STEP,
  KEY_STEP_LARGE,
  SPLIT_SPECS,
  SPLITS,
  clampSize,
  draggedSize,
  maxSize,
  parseLayout,
  sizeAfterKey,
} from './sizes';

const side = SPLIT_SPECS.side;
const source = SPLIT_SPECS.source;

describe('límites', () => {
  it('cada separador tiene su ficha con su id', () => {
    for (const id of SPLITS) {
      expect(SPLIT_SPECS[id].id).toBe(id);
      expect(SPLIT_SPECS[id].label).not.toBe('');
    }
  });

  it('el máximo es una fracción del contenedor y nunca baja del mínimo', () => {
    expect(maxSize(side, 1000)).toBe(550);
    expect(maxSize(side, 100)).toBe(side.min);
  });

  it('clampSize recorta por los dos lados y redondea', () => {
    expect(clampSize(side, 10, 1000)).toBe(240);
    expect(clampSize(side, 900, 1000)).toBe(550);
    expect(clampSize(side, 300.6, 1000)).toBe(301);
  });
});

describe('arrastrar', () => {
  it('la columna lateral crece al llevar el separador a la izquierda', () => {
    expect(draggedSize(side, 352, -50, 1400)).toBe(402);
    expect(draggedSize(side, 352, 50, 1400)).toBe(302);
  });

  it('el editor crece al llevar su separador hacia abajo', () => {
    expect(draggedSize(source, 600, 40, 900)).toBe(640);
  });

  it('nunca se sale de los límites', () => {
    expect(draggedSize(side, 352, 5000, 1400)).toBe(240);
    expect(draggedSize(source, 600, 5000, 900)).toBe(810);
  });
});

describe('teclado', () => {
  it('las flechas del eje mueven un paso, con Mayús uno largo', () => {
    expect(sizeAfterKey(side, 352, 'ArrowLeft', false, 1400)).toBe(352 + KEY_STEP);
    expect(sizeAfterKey(side, 352, 'ArrowRight', true, 1400)).toBe(352 - KEY_STEP_LARGE);
    expect(sizeAfterKey(source, 600, 'ArrowDown', false, 900)).toBe(600 + KEY_STEP);
    expect(sizeAfterKey(source, 600, 'ArrowUp', false, 900)).toBe(600 - KEY_STEP);
  });

  it('las flechas del otro eje no hacen nada', () => {
    expect(sizeAfterKey(side, 352, 'ArrowUp', false, 1400)).toBeNull();
    expect(sizeAfterKey(source, 600, 'ArrowLeft', false, 900)).toBeNull();
    expect(sizeAfterKey(source, 600, 'Enter', false, 900)).toBeNull();
  });

  it('Inicio y Fin van al mínimo y al máximo', () => {
    expect(sizeAfterKey(side, 352, 'Home', false, 1400)).toBe(side.min);
    expect(sizeAfterKey(side, 352, 'End', false, 1400)).toBe(770);
  });
});

describe('parseLayout', () => {
  it('lee los tamaños válidos', () => {
    expect(parseLayout('{"side":400,"console":120.4}')).toEqual({ side: 400, console: 120 });
  });

  it('ignora claves desconocidas y valores raros sin perder lo demás', () => {
    expect(parseLayout('{"side":"400","foo":3,"memory":-5,"source":500,"pipeline":null}')).toEqual({
      source: 500,
    });
  });

  it('nada, JSON roto o algo que no es un objeto dan un diseño vacío', () => {
    expect(parseLayout(null)).toEqual({});
    expect(parseLayout('{roto')).toEqual({});
    expect(parseLayout('[1,2]')).toEqual({});
    expect(parseLayout('7')).toEqual({});
  });
});
