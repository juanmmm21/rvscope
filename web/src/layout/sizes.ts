// Tamaños de los paneles que el usuario puede cambiar arrastrando un separador. Cada separador
// mueve una sola medida en píxeles (un ancho o un alto) guardada en una variable de CSS; sin
// nada guardado manda el valor por defecto de la hoja de estilos.

export const SPLITS = ['side', 'listing', 'source', 'console', 'memory', 'pipeline'] as const;

export type SplitId = (typeof SPLITS)[number];

export type Axis = 'x' | 'y';

export interface SplitSpec {
  readonly id: SplitId;
  // `x` cambia un ancho (separador vertical), `y` un alto (separador horizontal).
  readonly axis: Axis;
  // +1 si mover el separador hacia la derecha o hacia abajo agranda la medida; -1 si la achica
  // (la columna lateral y el desensamblado están a la derecha de su separador).
  readonly sign: 1 | -1;
  readonly min: number;
  // Fracción del contenedor (ancho para `x`, alto de la ventana para `y`) que no se pasa nunca.
  readonly maxFraction: number;
  readonly label: string;
}

export const SPLIT_SPECS: Readonly<Record<SplitId, SplitSpec>> = {
  side: {
    id: 'side',
    axis: 'x',
    sign: -1,
    min: 240,
    maxFraction: 0.55,
    label: 'Ancho de la columna de registros y consola',
  },
  listing: {
    id: 'listing',
    axis: 'x',
    sign: -1,
    min: 160,
    maxFraction: 0.7,
    label: 'Ancho del código máquina junto al editor',
  },
  source: {
    id: 'source',
    axis: 'y',
    sign: 1,
    min: 160,
    maxFraction: 0.9,
    label: 'Alto del editor',
  },
  console: {
    id: 'console',
    axis: 'y',
    sign: 1,
    min: 48,
    maxFraction: 0.8,
    label: 'Alto de la consola',
  },
  memory: {
    id: 'memory',
    axis: 'y',
    sign: 1,
    min: 120,
    maxFraction: 0.9,
    label: 'Alto de la tabla de memoria',
  },
  pipeline: {
    id: 'pipeline',
    axis: 'y',
    sign: 1,
    min: 120,
    maxFraction: 0.9,
    label: 'Alto de la tabla del pipeline',
  },
};

export const LAYOUT_STORAGE_KEY = 'rvscope.layout';

export type Layout = Partial<Record<SplitId, number>>;

export function isSplitId(value: string | undefined): value is SplitId {
  return value !== undefined && (SPLITS as readonly string[]).includes(value);
}

// Límite superior en píxeles. Con un contenedor diminuto el máximo nunca baja del mínimo.
export function maxSize(spec: SplitSpec, container: number): number {
  return Math.max(spec.min, Math.floor(container * spec.maxFraction));
}

export function clampSize(spec: SplitSpec, size: number, container: number): number {
  return Math.round(Math.min(maxSize(spec, container), Math.max(spec.min, size)));
}

// Tamaño tras arrastrar `delta` píxeles desde donde empezó (positivo = derecha o abajo).
export function draggedSize(
  spec: SplitSpec,
  start: number,
  delta: number,
  container: number,
): number {
  return clampSize(spec, start + spec.sign * delta, container);
}

export const KEY_STEP = 16;
export const KEY_STEP_LARGE = 64;

export type SplitKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End';

// Teclado del patrón «separator» de WAI-ARIA: las flechas del eje del separador lo mueven como
// lo movería el ratón; Inicio y Fin llevan la medida al mínimo y al máximo. `null` = esa tecla
// no hace nada en este separador.
export function sizeAfterKey(
  spec: SplitSpec,
  current: number,
  key: string,
  large: boolean,
  container: number,
): number | null {
  if (key === 'Home') {
    return spec.min;
  }
  if (key === 'End') {
    return maxSize(spec, container);
  }
  const step = large ? KEY_STEP_LARGE : KEY_STEP;
  const forward = spec.axis === 'x' ? 'ArrowRight' : 'ArrowDown';
  const backward = spec.axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
  if (key === forward) {
    return draggedSize(spec, current, step, container);
  }
  if (key === backward) {
    return draggedSize(spec, current, -step, container);
  }
  return null;
}

// Lo guardado se valida entero: claves desconocidas, números raros o un JSON roto se ignoran sin
// tirar lo demás.
export function parseLayout(text: string | null): Layout {
  if (text === null) {
    return {};
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // Un valor que no es JSON (versión vieja o escrito a mano) equivale a no tener nada.
    return {};
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }
  const layout: Layout = {};
  for (const [key, size] of Object.entries(value)) {
    if (isSplitId(key) && typeof size === 'number' && Number.isFinite(size) && size > 0) {
      layout[key] = Math.round(size);
    }
  }
  return layout;
}
