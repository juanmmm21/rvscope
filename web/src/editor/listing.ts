import type { ListingLine } from '../core';
import { hexCode } from '../inspect/format';

// Lo que se ve a la derecha de cada línea del editor: dirección, código máquina e instrucción
// real. Una pseudoinstrucción puede dar varias, que comparten fila. Una comprimida enseña su
// media palabra (4 cifras) y, en el detalle, la instrucción de 32 bits a la que equivale.
// Un `li` de 64 bits llega a 8 instrucciones: sus palabras no caben en la fila y empujarían la
// instrucción fuera, así que pasadas dos se enseña la primera y cuántas faltan; el detalle las
// lleva todas.

// Palabras que caben en la fila sin quitarle sitio a la instrucción (`la`, `call`, un `li` de 32).
export const MAX_ROW_WORDS = 2;

export interface ListingRow {
  readonly address: string;
  readonly code: string;
  readonly text: string;
  // Detalle completo, una instrucción por línea, para el título de la fila.
  readonly detail: string;
}

export function hex32(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0');
}

export function listingRows(listing: readonly ListingLine[]): Map<number, ListingRow> {
  const byLine = new Map<number, ListingLine[]>();
  for (const entry of listing) {
    const group = byLine.get(entry.line);
    if (group === undefined) {
      byLine.set(entry.line, [entry]);
    } else {
      group.push(entry);
    }
  }
  const rows = new Map<number, ListingRow>();
  for (const [line, entries] of byLine) {
    const [first] = entries;
    if (first === undefined) {
      continue;
    }
    const pseudo = first.pseudo === null ? '' : ` (de ${first.pseudo})`;
    rows.set(line, {
      address: `0x${hex32(first.address)}`,
      code: rowCode(entries),
      text: entries.map((entry) => entry.text).join('; '),
      detail: entries
        .map((entry) => {
          const code = hexCode(entry.word, entry.size).padStart(8, ' ');
          const expansion = entry.expansion === null ? '' : `  = ${entry.expansion}`;
          return `0x${hex32(entry.address)}  ${code}  ${entry.text}${expansion}`;
        })
        .join('\n')
        .concat(pseudo),
    });
  }
  return rows;
}

function rowCode(entries: readonly ListingLine[]): string {
  const words = entries.map((entry) => hexCode(entry.word, entry.size));
  if (words.length <= MAX_ROW_WORDS) {
    return words.join(' ');
  }
  return `${words[0] ?? ''} +${String(words.length - 1)}`;
}
