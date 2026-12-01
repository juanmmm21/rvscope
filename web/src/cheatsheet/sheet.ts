import type {
  CheatCompressed,
  CheatInstruction,
  EncodedField,
  CheatSheet,
  DirectiveInfo,
  PseudoInfo,
  RegisterInfo,
  SyscallInfo,
} from '../core';

// Secciones de la chuleta en el orden en que se leen: primero las instrucciones reales por
// grupo (las de la extensión M al final, como en la tabla) y las comprimidas de la C, luego lo que el ensamblador añade
// encima (pseudoinstrucciones y directivas), las ecalls y los registros. El contenido es el
// que manda el núcleo; aquí solo se ordena y se pone nombre a cada sección.

export type SheetSection =
  | {
      readonly kind: 'instructions';
      readonly id: string;
      readonly title: string;
      readonly entries: readonly CheatInstruction[];
    }
  | {
      readonly kind: 'compressed';
      readonly id: string;
      readonly title: string;
      readonly entries: readonly CheatCompressed[];
    }
  | {
      readonly kind: 'pseudo';
      readonly id: string;
      readonly title: string;
      readonly entries: readonly PseudoInfo[];
    }
  | {
      readonly kind: 'directives';
      readonly id: string;
      readonly title: string;
      readonly entries: readonly DirectiveInfo[];
    }
  | {
      readonly kind: 'syscalls';
      readonly id: string;
      readonly title: string;
      readonly entries: readonly SyscallInfo[];
    }
  | {
      readonly kind: 'registers';
      readonly id: string;
      readonly title: string;
      readonly entries: readonly RegisterInfo[];
    };

// Prefijo de los `id` del DOM, para no chocar con los del resto de la página.
const ID_PREFIX = 'cs-';

export function sheetSections(sheet: CheatSheet): SheetSection[] {
  const groups: SheetSection[] = sheet.groups.map((group) => ({
    kind: 'instructions',
    id: `${ID_PREFIX}${group.id}`,
    title: group.title,
    entries: group.instructions,
  }));
  return [
    ...groups,
    {
      kind: 'compressed',
      id: `${ID_PREFIX}compressed`,
      title: 'Comprimidas (extensión C)',
      entries: sheet.compressed,
    },
    {
      kind: 'pseudo',
      id: `${ID_PREFIX}pseudo`,
      title: 'Pseudoinstrucciones',
      entries: sheet.pseudo_instructions,
    },
    {
      kind: 'directives',
      id: `${ID_PREFIX}directives`,
      title: 'Directivas',
      entries: sheet.directives,
    },
    {
      kind: 'syscalls',
      id: `${ID_PREFIX}syscalls`,
      title: 'Llamadas al sistema (ecall)',
      entries: sheet.syscalls,
    },
    {
      kind: 'registers',
      id: `${ID_PREFIX}registers`,
      title: 'Registros y convenio ABI',
      entries: sheet.registers,
    },
  ];
}

// Quién conserva el registro a través de una llamada, como se dice en clase.
export function saverLabel(saver: RegisterInfo['saver']): string {
  switch (saver) {
    case 'caller':
      return 'lo guarda quien llama';
    case 'callee':
      return 'lo guarda la función';
    case 'none':
      return '—';
  }
}

// Una ecall en una línea: número en a7 y qué entra y sale por los registros.
export function syscallSignature(info: SyscallInfo): string {
  const parts = [`a7 = ${String(info.number)}`];
  if (info.arguments !== '') {
    parts.push(info.arguments);
  }
  if (info.result !== '') {
    parts.push(`→ ${info.result}`);
  }
  return parts.join(' · ');
}

// De dónde viene una instrucción, para el pie de su ficha: las de la base de 32 bits también
// existen en RV64, así que solo se avisa de lo que no es de las dos.
export function instructionOrigin(instruction: CheatInstruction): string {
  if (instruction.base === 'rv64') {
    return instruction.extension === 'M' ? 'extensión M, solo RV64' : 'base RV64I, solo RV64';
  }
  return instruction.extension === 'M' ? 'extensión M' : 'base RV32I';
}

// Con qué ISA se ensambla una comprimida.
export function compressedIsas(instruction: CheatCompressed): string {
  switch (instruction.bases) {
    case 'both':
      return 'con la ISA RV32IMC o RV64IMC';
    case 'rv32_only':
      return 'solo con la ISA RV32IMC';
    case 'rv64_only':
      return 'solo con la ISA RV64IMC';
  }
}

// Marca corta junto al formato en la lista: nada si vale en las dos bases.
export function compressedBaseTag(instruction: CheatCompressed): string | null {
  switch (instruction.bases) {
    case 'both':
      return null;
    case 'rv32_only':
      return 'RV32';
    case 'rv64_only':
      return 'RV64';
  }
}

// Las expansiones con alternativas vienen separadas por « · o bien · »: cada alternativa en su
// línea se lee mejor que una sola línea larga.
export function expansionLines(pseudo: PseudoInfo): string[] {
  return pseudo.expansion.split(/\s+·\s+o bien\s+·\s+/u);
}

// Un campo de la ficha tal como se pinta: su tramo de bits, si es fijo y sus bits en el ejemplo.
export interface FieldCell {
  readonly name: string;
  readonly range: string;
  readonly width: number;
  readonly fixed: boolean;
  // Bits del campo en la palabra del ejemplo; si no la hay, los del valor fijo o `null`.
  readonly bits: string | null;
}

// Lo que hace falta para pintar los campos: las instrucciones de 32 bits y las comprimidas.
export interface FieldSource {
  readonly fields: readonly EncodedField[];
  readonly example_word: number | null;
}

// Bits de la palabra: 32, o 16 en las comprimidas. Los campos van sin huecos desde el bit alto.
export function wordBits(source: FieldSource): number {
  return (source.fields[0]?.high ?? 31) + 1;
}

export function fieldCells(instruction: FieldSource): FieldCell[] {
  return instruction.fields.map((field) => {
    const width = field.high - field.low + 1;
    return {
      name: field.name,
      range:
        field.high === field.low
          ? String(field.high)
          : `${String(field.high)}–${String(field.low)}`,
      width,
      fixed: field.value !== null,
      bits: fieldBits(field, width, instruction.example_word),
    };
  });
}

function fieldBits(field: EncodedField, width: number, word: number | null): string | null {
  // Con desplazamiento sin signo: la palabra llega como número de 32 bits sin signo y un `>>`
  // arrastraría el bit 31 como signo.
  const value = word !== null ? (word >>> field.low) % 2 ** width : field.value;
  return value === null ? null : value.toString(2).padStart(width, '0');
}

// Una cifra por cada 4 bits: 8 en las de 32 bits y 4 en las comprimidas.
export function hexWord(word: number, bits = 32): string {
  return `0x${(word >>> 0).toString(16).padStart(bits / 4, '0')}`;
}

// Buscador: el texto se compara sin mayúsculas ni tildes («division» encuentra «División») y
// con todas las palabras de la búsqueda, en cualquier orden y en cualquier parte de la entrada.
export function foldText(content: string): string {
  return content.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function queryTerms(query: string): string[] {
  return foldText(query)
    .split(/\s+/u)
    .filter((term) => term !== '');
}

export function matchesTerms(searchText: string, terms: readonly string[]): boolean {
  return terms.every((term) => searchText.includes(term));
}

// Lo que el buscador mira de cada entrada, ya plegado: mnemónico, sintaxis, qué hace y la
// operación o expansión (el panel añade el título de la sección). El formato va como «formato r» para poder filtrar por formato sin que
// una «r» suelta encuentre media chuleta.
export function instructionSearchText(instruction: CheatInstruction): string {
  return foldText(
    [
      instruction.name,
      instruction.syntax,
      instruction.summary,
      instruction.operation,
      `formato ${instruction.format}`,
      instruction.extension === 'M' ? 'extension m' : '',
      instruction.base === 'rv64' ? 'rv64' : '',
    ].join('\n'),
  );
}

// «comprimida» y «extension c» para poder pedir el grupo entero; el formato, como en las de 32.
export function compressedSearchText(instruction: CheatCompressed): string {
  return foldText(
    [
      instruction.name,
      instruction.syntax,
      instruction.summary,
      instruction.expansion,
      ...instruction.constraints,
      `formato ${instruction.format}`,
      'comprimida extension c',
      instruction.bases === 'rv32_only' ? 'rv32' : '',
      instruction.bases === 'rv64_only' ? 'rv64' : '',
    ].join('\n'),
  );
}

export function pseudoSearchText(pseudo: PseudoInfo): string {
  return foldText(
    [
      pseudo.name,
      pseudo.syntax,
      pseudo.summary,
      pseudo.expansion,
      pseudo.base === 'rv64' ? 'rv64' : '',
    ].join('\n'),
  );
}

export function directiveSearchText(directive: DirectiveInfo): string {
  return foldText([directive.name, directive.syntax, directive.summary].join('\n'));
}

export function syscallSearchText(info: SyscallInfo): string {
  return foldText([syscallSignature(info), info.name, info.description].join('\n'));
}

export function registerSearchText(register: RegisterInfo): string {
  return foldText(
    [register.name, register.abi, register.role, saverLabel(register.saver)].join('\n'),
  );
}

// Frase del resultado para lectores de pantalla y para la línea bajo el buscador.
export function searchSummary(query: string, matches: number): string {
  if (queryTerms(query).length === 0) {
    return '';
  }
  if (matches === 0) {
    return `Nada coincide con «${query.trim()}»`;
  }
  return matches === 1 ? '1 coincidencia' : `${String(matches)} coincidencias`;
}
