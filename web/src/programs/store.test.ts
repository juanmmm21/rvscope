import { describe, expect, it, vi } from 'vitest';
import {
  DRAFT_KEY,
  MAX_NAME_LENGTH,
  PROGRAMS_KEY,
  checkName,
  isEdited,
  readDraft,
  readPrograms,
  removeProgram,
  upsertProgram,
  writeDraft,
  writePrograms,
  type ProgramStorage,
  type SavedProgram,
} from './store';

class MemoryStorage implements ProgramStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

function program(name: string, savedAt: string, source = `# ${name}`): SavedProgram {
  return { name, source, savedAt };
}

describe('borrador', () => {
  it('ida y vuelta con cada origen', () => {
    const storage = new MemoryStorage();
    for (const origin of [
      { kind: 'example', id: 'bucles', source: 'a' },
      { kind: 'saved', name: 'Práctica 1', source: 'b' },
      { kind: 'link', source: 'c' },
    ] as const) {
      expect(writeDraft(() => storage, { source: 'x', origin })).toEqual({ ok: true });
      expect(readDraft(() => storage)).toEqual({ source: 'x', origin });
    }
  });

  it('sin borrador, o uno estropeado, es null', () => {
    const storage = new MemoryStorage();
    expect(readDraft(() => storage)).toBeNull();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const bad of [
      '{',
      '[]',
      '{"source":1}',
      '{"source":"x"}',
      '{"source":"x","origin":{"kind":"otro","source":"y"}}',
      '{"source":"x","origin":{"kind":"example","source":"y"}}',
    ]) {
      storage.setItem(DRAFT_KEY, bad);
      expect(readDraft(() => storage)).toBeNull();
    }
    warn.mockRestore();
  });

  it('si el almacenamiento no está, ni leer ni escribir lanzan', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const missing = (): ProgramStorage => {
      throw new DOMException('bloqueado', 'SecurityError');
    };
    expect(readDraft(missing)).toBeNull();
    const result = writeDraft(missing, { source: '', origin: { kind: 'link', source: '' } });
    expect(result.ok).toBe(false);
    warn.mockRestore();
  });

  it('almacenamiento lleno: lo dice', () => {
    const full: ProgramStorage = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('lleno', 'QuotaExceededError');
      },
    };
    expect(writePrograms(() => full, [])).toEqual({
      ok: false,
      message: 'No queda sitio en el almacenamiento del navegador: borra algún programa guardado.',
    });
  });
});

describe('programas guardados', () => {
  it('ida y vuelta, el más reciente primero', () => {
    const storage = new MemoryStorage();
    const list = [
      program('viejo', '2026-11-01T10:00:00.000Z'),
      program('nuevo', '2026-11-29T10:00:00.000Z'),
      program('b', '2026-11-10T10:00:00.000Z'),
      program('a', '2026-11-10T10:00:00.000Z'),
    ];
    writePrograms(() => storage, list);
    expect(readPrograms(() => storage).map((p) => p.name)).toEqual(['nuevo', 'a', 'b', 'viejo']);
  });

  it('salta entradas estropeadas y nombres repetidos', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      PROGRAMS_KEY,
      JSON.stringify([
        program('uno', '2026-11-02T00:00:00.000Z'),
        { name: 'sin texto', savedAt: '2026-11-02T00:00:00.000Z' },
        7,
        program('uno', '2026-11-03T00:00:00.000Z', 'repetido'),
      ]),
    );
    expect(readPrograms(() => storage)).toEqual([program('uno', '2026-11-02T00:00:00.000Z')]);
    storage.setItem(PROGRAMS_KEY, '{"no":"es una lista"}');
    expect(readPrograms(() => storage)).toEqual([]);
  });

  it('guardar con un nombre que ya existe lo reemplaza y lo sube arriba', () => {
    const list = [program('a', '1'), program('b', '2')];
    const next = upsertProgram(list, program('b', '3', 'nuevo'));
    expect(next).toEqual([program('b', '3', 'nuevo'), program('a', '1')]);
    expect(removeProgram(next, 'b')).toEqual([program('a', '1')]);
    expect(removeProgram(next, 'no está')).toEqual(next);
  });
});

describe('nombres', () => {
  it('recorta y junta espacios', () => {
    expect(checkName('  Práctica   2  ')).toEqual({ ok: true, name: 'Práctica 2' });
  });

  it('ni vacío ni demasiado largo', () => {
    expect(checkName('   ')).toEqual({ ok: false, message: 'Ponle un nombre al programa.' });
    expect(checkName('x'.repeat(MAX_NAME_LENGTH)).ok).toBe(true);
    expect(checkName('x'.repeat(MAX_NAME_LENGTH + 1)).ok).toBe(false);
  });
});

it('con cambios = distinto del texto con el que se cargó', () => {
  const origin = { kind: 'saved', name: 'p', source: 'li a0, 1' } as const;
  expect(isEdited('li a0, 1', origin)).toBe(false);
  expect(isEdited('li a0, 2', origin)).toBe(true);
});
