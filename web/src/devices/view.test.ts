import { describe, expect, it } from 'vitest';

import type { DeviceMap } from '../core';
import {
  bitsHighFirst,
  describeBits,
  describeDisplay,
  hex16,
  litPixels,
  mapNote,
  toggleBit,
} from './view';

const MAP: DeviceMap = {
  leds_address: 0xffff0000,
  led_count: 16,
  switches_address: 0xffff0004,
  switch_count: 16,
  display_address: 0xffff1000,
  display_width: 32,
  display_height: 32,
};

describe('device view', () => {
  it('lists bits from the highest to the lowest', () => {
    const bits = bitsHighFirst(0b1001, 4);
    expect(bits.map((bit) => bit.index)).toEqual([3, 2, 1, 0]);
    expect(bits.map((bit) => bit.on)).toEqual([true, false, false, true]);
    expect(bitsHighFirst(0x8000, 16)[0]).toEqual({ index: 15, on: true });
  });

  it('toggles a single switch within 16 bits', () => {
    expect(toggleBit(0, 0)).toBe(1);
    expect(toggleBit(1, 0)).toBe(0);
    expect(toggleBit(0x00f0, 15)).toBe(0x80f0);
    expect(hex16(0x80f0)).toBe('0x80f0');
  });

  it('describes what is on for screen readers', () => {
    expect(describeBits('LEDs', 0x0005, 16)).toBe('LEDs activos: 0, 2 (0x0005)');
    expect(describeBits('Interruptores', 0, 16)).toBe('Interruptores activos: ninguno (0x0000)');
  });

  it('counts the pixels that are not black', () => {
    const rgba = new Uint8Array([0, 0, 0, 255, 0, 1, 0, 255, 9, 9, 9, 255]);
    expect(litPixels(rgba)).toBe(2);
    expect(describeDisplay(MAP, null)).toBe('Pantalla de 32 × 32 píxeles, sin programa');
    expect(describeDisplay(MAP, new Uint8Array(32 * 32 * 4))).toBe(
      'Pantalla de 32 × 32 píxeles: toda en negro',
    );
    expect(describeDisplay(MAP, rgba)).toBe('Pantalla de 32 × 32 píxeles: 2 con color');
  });

  it('spells out the memory map', () => {
    expect(mapNote(MAP)).toEqual([
      'LEDs 0xffff0000 (bits 0–15)',
      'interruptores 0xffff0004 (solo lectura)',
      'pantalla 0xffff1000–0xffff1fff, 32 × 32, 0x00RRGGBB por píxel',
    ]);
  });
});
