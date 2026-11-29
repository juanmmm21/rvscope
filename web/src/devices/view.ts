import type { DeviceMap } from '../core';

// Modelo de vista de los periféricos (ADR 0005): el núcleo da los bits y los píxeles ya en
// RGBA; aquí solo se decide cómo se enseñan y cómo se leen en voz alta.

export interface BitView {
  readonly index: number;
  readonly on: boolean;
}

// Del bit más alto al más bajo, como se escribe un número: el LED 0 queda a la derecha.
export function bitsHighFirst(value: number, count: number): readonly BitView[] {
  const bits: BitView[] = [];
  for (let index = count - 1; index >= 0; index -= 1) {
    bits.push({ index, on: ((value >>> index) & 1) === 1 });
  }
  return bits;
}

export function toggleBit(value: number, index: number): number {
  return (value ^ (1 << index)) & 0xffff;
}

export function hex16(value: number): string {
  return `0x${(value & 0xffff).toString(16).padStart(4, '0')}`;
}

export function hex32(value: number): string {
  return `0x${(value >>> 0).toString(16).padStart(8, '0')}`;
}

// Resumen para lector de pantalla: qué está encendido y el valor de la palabra.
export function describeBits(noun: string, value: number, count: number): string {
  const on = bitsHighFirst(value, count)
    .filter((bit) => bit.on)
    .map((bit) => bit.index)
    .reverse();
  const list = on.length === 0 ? 'ninguno' : on.join(', ');
  return `${noun} activos: ${list} (${hex16(value)})`;
}

// Píxeles que no son negros; la pantalla empieza a negro, así que es «lo dibujado».
export function litPixels(rgba: Uint8Array): number {
  let lit = 0;
  for (let at = 0; at + 3 < rgba.length; at += 4) {
    if ((rgba[at] ?? 0) !== 0 || (rgba[at + 1] ?? 0) !== 0 || (rgba[at + 2] ?? 0) !== 0) {
      lit += 1;
    }
  }
  return lit;
}

export function describeDisplay(map: DeviceMap, rgba: Uint8Array | null): string {
  const size = `${String(map.display_width)} × ${String(map.display_height)} píxeles`;
  if (rgba === null) {
    return `Pantalla de ${size}, sin programa`;
  }
  const lit = litPixels(rgba);
  const drawn = lit === 0 ? 'toda en negro' : `${String(lit)} con color`;
  return `Pantalla de ${size}: ${drawn}`;
}

// Línea fija con el mapa, para tenerlo a mano al escribir el programa.
export function mapNote(map: DeviceMap): readonly string[] {
  const last = map.display_address + map.display_width * map.display_height * 4 - 1;
  return [
    `LEDs ${hex32(map.leds_address)} (bits 0–${String(map.led_count - 1)})`,
    `interruptores ${hex32(map.switches_address)} (solo lectura)`,
    `pantalla ${hex32(map.display_address)}–${hex32(last)}, ${String(map.display_width)} × ${String(map.display_height)}, 0x00RRGGBB por píxel`,
  ];
}
