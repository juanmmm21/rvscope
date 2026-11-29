// Programas en el navegador: el borrador (lo que hay en el editor, para no perderlo al recargar)
// y los programas guardados con nombre. Todo en `localStorage`, que puede no estar (modo
// privado, cookies bloqueadas) o llenarse: eso se devuelve como mensaje, nunca como fallo.

export const DRAFT_KEY = 'rvscope.draft';
export const PROGRAMS_KEY = 'rvscope.programs';
export const MAX_NAME_LENGTH = 60;

// De dónde salió el texto del editor tal como se cargó: con eso se sabe si tiene cambios.
export type Origin =
  | { readonly kind: 'example'; readonly id: string; readonly source: string }
  | { readonly kind: 'saved'; readonly name: string; readonly source: string }
  | { readonly kind: 'link'; readonly source: string };

export interface Draft {
  readonly source: string;
  readonly origin: Origin;
}

export interface SavedProgram {
  readonly name: string;
  readonly source: string;
  // ISO 8601.
  readonly savedAt: string;
}

export interface ProgramStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type StoreResult = { readonly ok: true } | { readonly ok: false; readonly message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseOrigin(value: unknown): Origin | null {
  if (!isRecord(value) || typeof value.source !== 'string') {
    return null;
  }
  if (value.kind === 'example' && typeof value.id === 'string') {
    return { kind: 'example', id: value.id, source: value.source };
  }
  if (value.kind === 'saved' && typeof value.name === 'string') {
    return { kind: 'saved', name: value.name, source: value.source };
  }
  if (value.kind === 'link') {
    return { kind: 'link', source: value.source };
  }
  return null;
}

function parseProgram(value: unknown): SavedProgram | null {
  if (
    !isRecord(value) ||
    typeof value.name !== 'string' ||
    typeof value.source !== 'string' ||
    typeof value.savedAt !== 'string'
  ) {
    return null;
  }
  return { name: value.name, source: value.source, savedAt: value.savedAt };
}

function readJson(storage: () => ProgramStorage, key: string, what: string): unknown {
  let text: string | null;
  try {
    text = storage().getItem(key);
  } catch (error: unknown) {
    console.warn(`rvscope: no se pudo leer ${what}`, error);
    return null;
  }
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch (error: unknown) {
    console.warn(`rvscope: ${what} guardado no se entiende y se ignora`, error);
    return null;
  }
}

function writeJson(storage: () => ProgramStorage, key: string, value: unknown): StoreResult {
  try {
    storage().setItem(key, JSON.stringify(value));
    return { ok: true };
  } catch (error: unknown) {
    const full = error instanceof DOMException && error.name === 'QuotaExceededError';
    return {
      ok: false,
      message: full
        ? 'No queda sitio en el almacenamiento del navegador: borra algún programa guardado.'
        : 'Este navegador no deja guardar datos de la página (¿modo privado o cookies bloqueadas?).',
    };
  }
}

export function readDraft(storage: () => ProgramStorage): Draft | null {
  const value = readJson(storage, DRAFT_KEY, 'el borrador');
  if (!isRecord(value) || typeof value.source !== 'string') {
    return null;
  }
  const origin = parseOrigin(value.origin);
  return origin === null ? null : { source: value.source, origin };
}

export function writeDraft(storage: () => ProgramStorage, draft: Draft): StoreResult {
  return writeJson(storage, DRAFT_KEY, draft);
}

/** Los guardados, el más reciente primero. Una entrada estropeada se salta, no tira la lista. */
export function readPrograms(storage: () => ProgramStorage): SavedProgram[] {
  const value = readJson(storage, PROGRAMS_KEY, 'los programas');
  if (!Array.isArray(value)) {
    return [];
  }
  const programs: SavedProgram[] = [];
  for (const entry of value) {
    const program = parseProgram(entry);
    if (program !== null && !programs.some((other) => other.name === program.name)) {
      programs.push(program);
    }
  }
  return sortPrograms(programs);
}

export function writePrograms(
  storage: () => ProgramStorage,
  programs: readonly SavedProgram[],
): StoreResult {
  return writeJson(storage, PROGRAMS_KEY, programs);
}

function sortPrograms(programs: SavedProgram[]): SavedProgram[] {
  return programs.sort((a, b) =>
    a.savedAt === b.savedAt ? a.name.localeCompare(b.name, 'es') : a.savedAt < b.savedAt ? 1 : -1,
  );
}

export type NameCheck =
  { readonly ok: true; readonly name: string } | { readonly ok: false; readonly message: string };

/** Espacios de los lados fuera y los de dentro, de uno en uno. */
export function checkName(raw: string): NameCheck {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name === '') {
    return { ok: false, message: 'Ponle un nombre al programa.' };
  }
  if (name.length > MAX_NAME_LENGTH) {
    return {
      ok: false,
      message: `El nombre es demasiado largo: como mucho ${String(MAX_NAME_LENGTH)} caracteres.`,
    };
  }
  return { ok: true, name };
}

/** Guarda o reemplaza el del mismo nombre; queda el primero. */
export function upsertProgram(
  programs: readonly SavedProgram[],
  program: SavedProgram,
): SavedProgram[] {
  return [program, ...programs.filter((other) => other.name !== program.name)];
}

export function removeProgram(programs: readonly SavedProgram[], name: string): SavedProgram[] {
  return programs.filter((program) => program.name !== name);
}

/** El editor ya no tiene el texto tal como se cargó. */
export function isEdited(source: string, origin: Origin): boolean {
  return source !== origin.source;
}
