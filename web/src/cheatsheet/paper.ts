import type {
  CheatCompressed,
  CheatInstruction,
  CheatSheet,
  InstructionFormat,
  PseudoInfo,
  RegisterInfo,
} from '../core';
import {
  expansionLines,
  fieldCells,
  saverLabel,
  sheetSections,
  syscallSignature,
  type SheetSection,
} from './sheet';

// La chuleta en papel: una hoja A4 que se lleva a clase. Lo mismo que el panel, pero cada entrada
// cabe en una línea (sintaxis y operación o expansión, sin fichas), los registros consecutivos
// con el mismo uso se juntan en un tramo y arriba van los seis formatos con sus campos de bits,
// que en el panel están repartidos por las fichas.
//
// Lo de RV64 va en una segunda hoja (el anexo): la primera sigue siendo la de clase, RV32IM y C,
// en un solo A4, y lo de 64 bits no se recorta ni la desborda.

export interface PaperRow {
  readonly name: string;
  readonly syntax: string;
  readonly detail: string;
  // Formato de la instrucción (R…J o CR…CJ); `null` en lo que no es una instrucción real.
  readonly format: string | null;
}

export interface PaperBlock {
  readonly kind: SheetSection['kind'];
  readonly id: string;
  readonly title: string;
  readonly rows: readonly PaperRow[];
}

export interface PaperField {
  readonly name: string;
  readonly range: string;
  readonly width: number;
}

export interface PaperFormat {
  readonly format: InstructionFormat;
  readonly fields: readonly PaperField[];
}

export interface PaperAnnex {
  readonly blocks: readonly PaperBlock[];
  // Lo que cambia en RV64 de las instrucciones que también son de RV32, en frases cortas.
  readonly notes: readonly string[];
}

export interface Paper {
  readonly formats: readonly PaperFormat[];
  readonly blocks: readonly PaperBlock[];
  readonly annex: PaperAnnex;
}

const FORMATS: readonly InstructionFormat[] = ['R', 'I', 'S', 'B', 'U', 'J'];

export function paperSheet(sheet: CheatSheet): Paper {
  const rv32: CheatSheet = {
    ...sheet,
    groups: sheet.groups
      .map((group) => ({
        ...group,
        instructions: group.instructions.filter((instruction) => instruction.base === 'rv32'),
      }))
      .filter((group) => group.instructions.length > 0),
    compressed: sheet.compressed.filter((instruction) => instruction.bases !== 'rv64_only'),
    pseudo_instructions: sheet.pseudo_instructions.filter((pseudo) => pseudo.base === 'rv32'),
  };
  const instructions = rv32.groups.flatMap((group) => group.instructions);
  return {
    formats: paperFormats(instructions),
    blocks: sheetSections(rv32).map(paperBlock),
    annex: paperAnnex(sheet),
  };
}

function paperAnnex(sheet: CheatSheet): PaperAnnex {
  const instructions = sheet.groups.flatMap((group) => group.instructions);
  const blocks: PaperBlock[] = [];
  const rv64 = instructions.filter((instruction) => instruction.base === 'rv64');
  if (rv64.length > 0) {
    blocks.push({
      kind: 'instructions',
      id: 'paper-annex-instructions',
      title: 'Instrucciones de RV64 (RV64I y M)',
      rows: rv64.map(instructionRow),
    });
  }
  const compressed = sheet.compressed.filter((instruction) => instruction.bases === 'rv64_only');
  if (compressed.length > 0) {
    blocks.push({
      kind: 'compressed',
      id: 'paper-annex-compressed',
      title: 'Comprimidas de RV64C',
      rows: compressed.map(compressedRow),
    });
  }
  const pseudo = sheet.pseudo_instructions.filter((info) => info.base === 'rv64');
  if (pseudo.length > 0) {
    blocks.push({
      kind: 'pseudo',
      id: 'paper-annex-pseudo',
      title: 'Pseudoinstrucciones de RV64',
      rows: pseudo.map(pseudoRow),
    });
  }
  return { blocks, notes: annexNotes(instructions, sheet.compressed) };
}

// Las diferencias salen de los datos: qué instrucciones tienen otra codificación en RV64 y qué
// comprimidas solo existen en RV32.
export function annexNotes(
  instructions: readonly CheatInstruction[],
  compressed: readonly CheatCompressed[],
): string[] {
  const notes = ['Registros, pc y direcciones de 64 bits; la E/S está en 0xffffffffffff0000.'];
  const shifts = instructions
    .filter((instruction) => instruction.rv64_fields !== null)
    .map((instruction) => instruction.name);
  if (shifts.length > 0) {
    notes.push(`${listText(shifts)}: shamt de 6 bits (hasta 63), con funct6 en 31–26.`);
  }
  const compressedShifts = compressed
    .filter((instruction) => instruction.rv64_fields !== null)
    .map((instruction) => instruction.name);
  if (compressedShifts.length > 0) {
    notes.push(`${listText(compressedShifts)}: el bit 12 es shamt[5] (hasta 63).`);
  }
  const rv32Only = compressed
    .filter((instruction) => instruction.bases === 'rv32_only')
    .map((instruction) => instruction.name);
  if (rv32Only.length > 0) {
    notes.push(`${listText(rv32Only)}: no existe en RV64.`);
  }
  return notes;
}

function listText(names: readonly string[]): string {
  if (names.length <= 1) {
    return names.join('');
  }
  return `${names.slice(0, -1).join(', ')} y ${names.at(-1) ?? ''}`;
}

function instructionRow(instruction: CheatInstruction): PaperRow {
  return {
    name: instruction.name,
    syntax: instruction.syntax,
    detail: instruction.operation,
    format: instruction.format,
  };
}

function compressedRow(instruction: CheatCompressed): PaperRow {
  return {
    name: instruction.name,
    syntax: instruction.syntax,
    detail: `= ${instruction.expansion}`,
    format: instruction.format,
  };
}

function pseudoRow(pseudo: PseudoInfo): PaperRow {
  return {
    name: pseudo.name,
    syntax: pseudo.syntax,
    detail: expansionLines(pseudo).join(' | '),
    format: null,
  };
}

function paperBlock(section: SheetSection): PaperBlock {
  const id = `paper-${section.id}`;
  switch (section.kind) {
    case 'instructions':
      return {
        kind: section.kind,
        id,
        title: section.title,
        rows: section.entries.map(instructionRow),
      };
    case 'compressed':
      return {
        kind: section.kind,
        id,
        title: section.title,
        rows: section.entries.map(compressedRow),
      };
    case 'pseudo':
      return {
        kind: section.kind,
        id,
        title: section.title,
        rows: section.entries.map(pseudoRow),
      };
    case 'directives':
      return {
        kind: section.kind,
        id,
        title: section.title,
        rows: section.entries.map((directive) => ({
          name: directive.name,
          syntax: directive.syntax,
          detail: directive.summary,
          format: null,
        })),
      };
    case 'syscalls':
      return {
        kind: section.kind,
        id,
        title: section.title,
        rows: section.entries.map((info) => ({
          name: '',
          syntax: syscallSignature(info),
          detail: info.name,
          format: null,
        })),
      };
    case 'registers':
      return {
        kind: section.kind,
        id,
        title: section.title,
        rows: registerRanges(section.entries).map((range) => ({
          name: '',
          syntax: range.names,
          detail: range.detail,
          format: null,
        })),
      };
  }
}

// El dibujo de cada formato sale de una instrucción real de la tabla: la que menos campos fijos
// tiene, porque es la que enseña el formato «de libro» (`addi` y no `slli` ni `ecall`, que fijan
// parte del inmediato). Un formato sin ninguna instrucción no se dibuja.
export function paperFormats(instructions: readonly CheatInstruction[]): PaperFormat[] {
  const formats: PaperFormat[] = [];
  for (const format of FORMATS) {
    let best: CheatInstruction | null = null;
    for (const instruction of instructions) {
      if (
        instruction.format === format &&
        (best === null || fixedCount(instruction) < fixedCount(best))
      ) {
        best = instruction;
      }
    }
    if (best !== null) {
      formats.push({
        format,
        fields: fieldCells(best).map(({ name, range, width }) => ({ name, range, width })),
      });
    }
  }
  return formats;
}

function fixedCount(instruction: CheatInstruction): number {
  return instruction.fields.filter((field) => field.value !== null).length;
}

export interface RegisterRange {
  // «x18–x27 s2–s11» o «x2 sp».
  readonly names: string;
  readonly detail: string;
}

// Registros seguidos con el mismo uso y quién los guarda van en una línea: en papel no hace falta
// repetir diez veces «Guardado».
export function registerRanges(registers: readonly RegisterInfo[]): RegisterRange[] {
  const runs: RegisterInfo[][] = [];
  for (const register of registers) {
    const run = runs.at(-1);
    const last = run?.at(-1);
    if (
      run !== undefined &&
      last !== undefined &&
      last.index + 1 === register.index &&
      last.role === register.role &&
      last.saver === register.saver
    ) {
      run.push(register);
    } else {
      runs.push([register]);
    }
  }
  return runs.flatMap((run) => {
    const first = run[0];
    const last = run.at(-1);
    if (first === undefined || last === undefined) {
      return [];
    }
    const names =
      first === last
        ? `${first.name} ${first.abi}`
        : `${first.name}–${last.name} ${first.abi}–${last.abi}`;
    const saver = saverLabel(first.saver);
    return [{ names, detail: first.saver === 'none' ? first.role : `${first.role} · ${saver}` }];
  });
}
