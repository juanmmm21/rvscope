// Vistas del banco de trabajo, en el orden de la fila de pestañas. Registros y consola no son
// una vista: están siempre a la vista en la columna lateral.
export const VIEWS = ['code', 'processor', 'memory', 'cache', 'devices'] as const;

export type ViewId = (typeof VIEWS)[number];

export const DEFAULT_VIEW: ViewId = 'code';

export const VIEW_STORAGE_KEY = 'rvscope.view';

export function isViewId(value: string | null): value is ViewId {
  return value !== null && (VIEWS as readonly string[]).includes(value);
}

// Lo guardado puede venir de otra versión o estar roto: lo que no sea una vista conocida da la
// de siempre.
export function storedView(value: string | null): ViewId {
  return isViewId(value) ? value : DEFAULT_VIEW;
}

export type TabKey = 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End';

export function isTabKey(key: string): key is TabKey {
  return key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End';
}

// Movimiento con teclado dentro de la fila (patrón de pestañas de WAI-ARIA): las flechas dan la
// vuelta en los extremos.
export function viewAfterKey(current: ViewId, key: TabKey): ViewId {
  const index = VIEWS.indexOf(current);
  const last = VIEWS.length - 1;
  const next =
    key === 'Home'
      ? 0
      : key === 'End'
        ? last
        : key === 'ArrowLeft'
          ? (index + last) % VIEWS.length
          : (index + 1) % VIEWS.length;
  return VIEWS[next] ?? DEFAULT_VIEW;
}
