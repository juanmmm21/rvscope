import { describe, expect, it } from 'vitest';
import { DEFAULT_EXAMPLE, EXAMPLE_INFO, buildCatalog, findExample } from './catalog';
import { exampleFiles } from './sources';

describe('catálogo de ejemplos', () => {
  it('presenta cada fichero de examples/ en su orden', () => {
    const catalog = buildCatalog(exampleFiles);
    expect(catalog.map((example) => example.id)).toEqual(EXAMPLE_INFO.map((info) => info.id));
    for (const example of catalog) {
      expect(example.file).toBe(`${example.id}.s`);
      expect(example.source).toMatch(/^# /);
      expect(example.source).toContain('ecall');
    }
  });

  it('solo los de comprimidas y 64 bits piden una ISA, la que nombra su comentario', () => {
    const catalog = buildCatalog(exampleFiles);
    expect(
      catalog.filter((example) => example.isa !== undefined).map((example) => example.id),
    ).toEqual(['comprimidas', 'rv64']);
    expect(findExample(catalog, 'comprimidas').isa).toBe('rv32imc');
    expect(findExample(catalog, 'comprimidas').source).toContain('RV32IMC');
    expect(findExample(catalog, 'rv64').isa).toBe('rv64im');
    expect(findExample(catalog, 'rv64').source).toContain('RV64IM');
  });

  it('abre por defecto un ejemplo que existe', () => {
    expect(findExample(buildCatalog(exampleFiles), DEFAULT_EXAMPLE).title).toBe('Funciones y pila');
  });

  it('avisa de un fichero sin presentar', () => {
    expect(() => buildCatalog({ ...exampleFiles, '../../../examples/nuevo.s': 'nop' })).toThrow(
      'Ejemplos sin presentar en catalog.ts: nuevo.s',
    );
  });

  it('avisa de una entrada sin fichero', () => {
    const files = Object.fromEntries(
      Object.entries(exampleFiles).filter(([path]) => !path.endsWith('/cache.s')),
    );
    expect(() => buildCatalog(files)).toThrow('Falta el ejemplo examples/cache.s');
  });

  it('no encuentra un ejemplo inventado', () => {
    expect(() => findExample(buildCatalog(exampleFiles), 'nada')).toThrow(
      'No hay ningún ejemplo «nada»',
    );
  });
});
