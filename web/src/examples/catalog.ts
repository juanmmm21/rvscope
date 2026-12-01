// Ejemplos que se pueden cargar en el editor. El código vive en `examples/` en la raíz del repo
// (los tests de Rust lo ejecutan en todos los modelos); aquí solo el orden y cómo se presentan.

export interface ExampleInfo {
  // Nombre del fichero sin `.s`.
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  // ISA que necesita (id de `core.isas`); al cargarlo se elige. Sin ella vale la que haya, porque
  // todo lo de RV32IM ensambla y da lo mismo con C y en RV64.
  readonly isa?: string;
}

export interface Example extends ExampleInfo {
  readonly file: string;
  readonly source: string;
}

// De lo más básico a lo que necesita otros paneles abiertos.
export const EXAMPLE_INFO: readonly ExampleInfo[] = [
  {
    id: 'bucles',
    title: 'Bucles',
    summary: 'Suma un vector recorriéndolo con un puntero y hace una cuenta atrás.',
  },
  {
    id: 'factorial',
    title: 'Funciones y pila',
    summary: 'Factorial recursivo: call y ret, y ra y el argumento guardados en la pila.',
  },
  {
    id: 'consola',
    title: 'Consola',
    summary: 'Pide un número por la consola y escribe la suma de 1 a n.',
  },
  {
    id: 'riesgos',
    title: 'Riesgos de datos',
    summary:
      'Dependencias entre instrucciones seguidas y una carga-uso, para seguir en la tabla del pipeline.',
  },
  {
    id: 'cache',
    title: 'Caché',
    summary:
      'Una matriz recorrida por filas o por columnas: la misma suma con otra tasa de aciertos.',
  },
  {
    id: 'perifericos',
    title: 'Periféricos',
    summary: 'Los interruptores encienden los LEDs y dibujan barras en la pantalla.',
  },
  {
    id: 'comprimidas',
    title: 'Comprimidas',
    summary:
      'Una suma con instrucciones de 2 bytes y de 4 mezcladas. Al cargarlo se pasa a RV32IMC.',
    isa: 'rv32imc',
  },
  {
    id: 'rv64',
    title: '64 bits',
    summary:
      'Fibonacci hasta fib(90), que no cabe en 32 bits: ld, sd, addw y lwu. Al cargarlo se pasa a RV64IM.',
    isa: 'rv64im',
  },
];

// El que se abre al entrar.
export const DEFAULT_EXAMPLE = 'factorial';

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

// Une la lista con los ficheros encontrados (ruta → texto). Un fichero sin presentar o una
// entrada sin fichero es un fallo de quien añade ejemplos, y se dice cuál.
export function buildCatalog(files: Readonly<Record<string, string>>): Example[] {
  const byName = new Map(Object.entries(files).map(([path, text]) => [fileName(path), text]));
  const listed = new Set(EXAMPLE_INFO.map((info) => `${info.id}.s`));
  const unlisted = [...byName.keys()].filter((name) => !listed.has(name));
  if (unlisted.length > 0) {
    throw new Error(`Ejemplos sin presentar en catalog.ts: ${unlisted.join(', ')}`);
  }
  return EXAMPLE_INFO.map((info) => {
    const file = `${info.id}.s`;
    const source = byName.get(file);
    if (source === undefined) {
      throw new Error(`Falta el ejemplo examples/${file}`);
    }
    return { ...info, file, source };
  });
}

export function findExample(examples: readonly Example[], id: string): Example {
  const found = examples.find((example) => example.id === id);
  if (found === undefined) {
    throw new Error(`No hay ningún ejemplo «${id}»`);
  }
  return found;
}
