import type { Label, Region, RegisterInfo, Snapshot } from '../core';
import { asciiChar, hexByte, hexValue, hexWord, type Xlen } from './format';

// Lógica de la vista de memoria sin DOM: qué página se ve, cómo se parte en celdas y qué se
// resalta. Los bytes los da siempre el núcleo (`readMemory`).

export type MemoryUnit = 'double' | 'word' | 'byte';

const UNIT_BYTES: Record<MemoryUnit, number> = { double: 8, word: 4, byte: 1 };

// Las dobles palabras solo tienen sentido en RV64, donde las mueven `ld` y `sd`.
export function unitsFor(xlen: Xlen): readonly MemoryUnit[] {
  return xlen === 64 ? ['double', 'word', 'byte'] : ['word', 'byte'];
}

export const ROW_BYTES = 16;
export const PAGE_ROWS = 16;
export const PAGE_BYTES = ROW_BYTES * PAGE_ROWS;

const LAST_PAGE = 2 ** 32 - PAGE_BYTES;

export interface AccessMark {
  readonly kind: 'load' | 'store';
  readonly address: number;
  readonly size: number;
}

const WIDTH_BYTES = { byte: 1, half: 2, word: 4, double: 8 } as const;

// Dirección física del mapa que corresponde a una del programa: sus 32 bits bajos. En RV64 las
// únicas direcciones con memoria detrás son la extensión de signo de una de 32 bits (la E/S en
// 0xFFFF_FFFF_FFFF_0000), así que esto es exactamente lo que hace el núcleo con las válidas
// (ADR 0007, punto 8). En RV32 es el mismo número.
export function physicalAddress(address: bigint): number {
  return Number(BigInt.asUintN(32, address));
}

// Lo contrario: la dirección con la que el programa llega a una física. En RV64 es la extensión
// de signo (la E/S se ve en 0xFFFF_FFFF_FFFF_0000, como la escribe el programa).
export function programAddress(physical: number, xlen: Xlen): bigint {
  const address = BigInt(physical >>> 0);
  return xlen === 64 ? BigInt.asUintN(64, BigInt.asIntN(32, address)) : address;
}

export function addressText(physical: number, xlen: Xlen): string {
  return xlen === 64 ? hexValue(programAddress(physical, 64), 64) : hexWord(physical);
}

// Accesos a datos del último ciclo: los de la etapa MEM en los segmentados y el de la única
// etapa en el de un ciclo. Los de WB ya se vieron el ciclo anterior.
export function lastDataAccesses(snapshot: Snapshot): AccessMark[] {
  const stage = snapshot.stages.find((s) => s.stage === 'mem' || s.stage === 'single');
  if (stage === undefined) {
    return [];
  }
  const marks: AccessMark[] = [];
  for (const slot of stage.lanes) {
    if (slot === null || slot.state !== 'active' || slot.data_access === null) {
      continue;
    }
    const access = slot.data_access;
    if (access.kind === 'load' || access.kind === 'store') {
      marks.push({
        kind: access.kind,
        address: physicalAddress(access.address),
        size: WIDTH_BYTES[access.width],
      });
    }
  }
  return marks;
}

export function regionAt(address: number, regions: readonly Region[]): Region | null {
  return regions.find((region) => address >= region.base && address < region.end) ?? null;
}

function alignRow(address: number): number {
  return Math.floor(address / ROW_BYTES) * ROW_BYTES;
}

// Página que enseña `address`, sin salirse de su segmento si cabe en él: así el final de la
// pila o un segmento de datos corto no se ven rodeados de memoria que no existe.
export function pageFor(address: number, region: Region | null): number {
  let start = alignRow(address);
  if (region !== null) {
    const lastInRegion = alignRow(Math.max(region.base, region.end - PAGE_BYTES));
    start = Math.max(alignRow(region.base), Math.min(start, lastInRegion));
  }
  return clampPage(start);
}

export function clampPage(start: number): number {
  return Math.min(Math.max(alignRow(start), 0), LAST_PAGE);
}

export interface CellMarks {
  readonly accesses: readonly AccessMark[];
  readonly xlen: Xlen;
  // Dirección pedida con «Ir a», hasta la siguiente navegación.
  readonly target: number | null;
  readonly sp: number | null;
}

export interface MemoryCell {
  readonly address: number;
  readonly size: number;
  readonly text: string;
  readonly access: 'load' | 'store' | null;
  readonly target: boolean;
  readonly sp: boolean;
}

export interface MemoryRow {
  readonly address: number;
  readonly addressText: string;
  readonly cells: readonly MemoryCell[];
  readonly ascii: string;
}

function overlaps(start: number, size: number, other: number, otherSize: number): boolean {
  return start < other + otherSize && other < start + size;
}

export function memoryRows(
  bytes: Uint8Array,
  start: number,
  unit: MemoryUnit,
  marks: CellMarks,
): MemoryRow[] {
  const size = UNIT_BYTES[unit];
  const rows: MemoryRow[] = [];
  for (let offset = 0; offset + ROW_BYTES <= bytes.length; offset += ROW_BYTES) {
    const rowAddress = start + offset;
    const cells: MemoryCell[] = [];
    let ascii = '';
    for (let i = 0; i < ROW_BYTES; i += size) {
      const address = rowAddress + i;
      let text: string;
      if (size === 1) {
        text = hexByte(bytes[offset + i] ?? 0);
      } else {
        // Little-endian: el byte de la dirección más baja es el de menos peso.
        let value = 0n;
        for (let b = size - 1; b >= 0; b -= 1) {
          value = (value << 8n) | BigInt(bytes[offset + i + b] ?? 0);
        }
        text = hexValue(value, size === 8 ? 64 : 32);
      }
      const access = marks.accesses.find((mark) =>
        overlaps(address, size, mark.address, mark.size),
      );
      cells.push({
        address,
        size,
        text,
        access: access?.kind ?? null,
        target: marks.target !== null && overlaps(address, size, marks.target, 1),
        sp: marks.sp !== null && overlaps(address, size, marks.sp, 1),
      });
    }
    for (let i = 0; i < ROW_BYTES; i += 1) {
      ascii += asciiChar(bytes[offset + i] ?? 0);
    }
    rows.push({
      address: rowAddress,
      addressText: addressText(rowAddress, marks.xlen),
      cells,
      ascii,
    });
  }
  return rows;
}

export interface AddressContext {
  readonly labels: readonly Label[];
  readonly registers: readonly RegisterInfo[];
  readonly values: readonly bigint[];
  readonly xlen: Xlen;
}

export type ParsedAddress =
  | { readonly ok: true; readonly address: number }
  | { readonly ok: false; readonly message: string };

const TOKEN = /\s*(?:([+-])|(0x[0-9a-f_]+|0b[01_]+|[0-9][0-9_]*)|([A-Za-z_.$][\w.$]*))/iy;

function parseNumber(text: string): bigint {
  const digits = text.replaceAll('_', '');
  // `BigInt` entiende `0x`, `0b` y decimal tal cual, sin perder cifras por encima de 2^53.
  return BigInt(digits.toLowerCase());
}

function resolveName(name: string, context: AddressContext): bigint | null {
  const lower = name.toLowerCase();
  // `fp` es otro nombre de `s0`, como en el ensamblador.
  const register =
    lower === 'fp'
      ? context.registers.find((info) => info.index === 8)
      : context.registers.find((info) => info.abi === lower || info.name === lower);
  if (register !== undefined) {
    return BigInt.asUintN(context.xlen, context.values[register.index] ?? 0n);
  }
  const label = context.labels.find((candidate) => candidate.name === name);
  return label === undefined ? null : programAddress(label.address, context.xlen);
}

// «Ir a»: un número (hex, binario o decimal), una etiqueta o un registro, sumando o restando
// más términos: `0x10000000`, `n`, `sp`, `sp + 8`, `array + 0x10`. Se calcula con el ancho de
// la ISA, como el procesador, y se traduce a la dirección física que se enseña.
export function parseAddress(input: string, context: AddressContext): ParsedAddress {
  const text = input.trim();
  if (text === '') {
    return { ok: false, message: 'escribe una dirección, una etiqueta o un registro' };
  }
  const xlen = context.xlen;
  const limit = 1n << BigInt(xlen);
  let total = 0n;
  let sign: 1n | -1n | null = 1n;
  let position = 0;
  while (position < text.length) {
    TOKEN.lastIndex = position;
    const match = TOKEN.exec(text);
    if (match === null) {
      return { ok: false, message: `no entiendo «${text.slice(position).trim()}»` };
    }
    position = TOKEN.lastIndex;
    const [, operator, number, name] = match;
    if (operator !== undefined) {
      if (sign !== null) {
        return { ok: false, message: `sobra «${operator}»` };
      }
      sign = operator === '-' ? -1n : 1n;
      continue;
    }
    if (sign === null) {
      return { ok: false, message: 'falta un + o un - entre dos términos' };
    }
    let value: bigint;
    if (number !== undefined) {
      value = parseNumber(number);
      if (value >= limit) {
        return { ok: false, message: `${number} no cabe en ${String(xlen)} bits` };
      }
    } else if (name !== undefined) {
      const resolved = resolveName(name, context);
      if (resolved === null) {
        return { ok: false, message: `no hay ninguna etiqueta ni registro «${name}»` };
      }
      value = resolved;
    } else {
      return { ok: false, message: `no entiendo «${text.slice(position).trim()}»` };
    }
    total += sign * value;
    sign = null;
  }
  if (sign !== null) {
    return { ok: false, message: 'la expresión termina en un operador' };
  }
  // Como en el procesador, las direcciones dan la vuelta en el ancho de la ISA.
  const address = BigInt.asUintN(xlen, total);
  const physical = physicalAddress(address);
  // En RV64 solo hay memoria detrás de la extensión de signo de una dirección de 32 bits
  // (ADR 0007): cualquier otra sería un acceso fuera del mapa.
  if (programAddress(physical, xlen) !== address) {
    return {
      ok: false,
      message: `${hexValue(address, xlen)} no tiene memoria detrás: en RV64 los 32 bits altos repiten el bit 31`,
    };
  }
  return { ok: true, address: physical };
}
