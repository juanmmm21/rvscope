// Cómo se enseñan los valores: registros, cables y celdas de memoria comparten estas reglas.

export type ValueFormat = 'hex' | 'signed' | 'unsigned' | 'ascii';

export interface FormatOption {
  readonly id: ValueFormat;
  readonly label: string;
  readonly description: string;
}

export const VALUE_FORMATS: readonly FormatOption[] = [
  { id: 'hex', label: 'Hex', description: 'Hexadecimal' },
  { id: 'signed', label: 'Dec', description: 'Decimal con signo' },
  { id: 'unsigned', label: 'Sin signo', description: 'Decimal sin signo' },
  { id: 'ascii', label: 'ASCII', description: 'Caracteres ASCII' },
];

export function isValueFormat(value: string): value is ValueFormat {
  return VALUE_FORMATS.some((option) => option.id === value);
}

// Lo que no es ASCII imprimible se enseña con un punto medio, que no se confunde con un `.`.
const NON_PRINTABLE = '·';

export function asciiChar(byte: number): string {
  return byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : NON_PRINTABLE;
}

// Ancho de los valores de la máquina: el de la base de la ISA (ADR 0007).
export type Xlen = 32 | 64;

// Sin programa cargado (`undefined`), el de la ISA por defecto, RV32.
export function xlenOf(isa: string | undefined): Xlen {
  return isa?.startsWith('rv64') === true ? 64 : 32;
}

// Un valor de la máquina en hexadecimal con todas sus cifras: 8 en RV32 y 16 en RV64.
export function hexValue(value: bigint, xlen: Xlen): string {
  return `0x${BigInt.asUintN(xlen, value)
    .toString(16)
    .padStart(xlen / 4, '0')}`;
}

// Una dirección física del mapa (listado, memoria, caché), que siempre cabe en 32 bits.
export function hexWord(value: number): string {
  return `0x${(value >>> 0).toString(16).padStart(8, '0')}`;
}

// Código de una instrucción: 4 cifras una comprimida (2 bytes) y 8 el resto.
export function hexCode(word: number, length: 2 | 4): string {
  return (word >>> 0).toString(16).padStart(length * 2, '0');
}

export function hexByte(value: number): string {
  return (value & 0xff).toString(16).padStart(2, '0');
}

export function formatValue(value: bigint, format: ValueFormat, xlen: Xlen): string {
  switch (format) {
    case 'hex':
      return hexValue(value, xlen);
    case 'signed':
      return BigInt.asIntN(xlen, value).toString();
    case 'unsigned':
      return BigInt.asUintN(xlen, value).toString();
    case 'ascii': {
      // En el orden en que quedan en memoria (little-endian): un `lw` de la cadena "hola" se
      // lee «hola», igual que en la vista de memoria.
      let text = '';
      for (let shift = 0n; shift < BigInt(xlen); shift += 8n) {
        text += asciiChar(Number((value >> shift) & 0xffn));
      }
      return text;
    }
  }
}
