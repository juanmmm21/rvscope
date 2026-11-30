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

// Alt+Mayús+1…5 abre cada vista desde cualquier sitio, también desde el editor. Ctrl+número y,
// en Linux, Alt+número los reserva el navegador para sus pestañas. Se mira `code` y no `key`
// porque con Mayús o con Opción en macOS la tecla da otro carácter (¡, ⁄…).
export function viewForShortcut(event: {
  readonly code: string;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}): ViewId | null {
  if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) {
    return null;
  }
  const match = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
  if (match === null) {
    return null;
  }
  return VIEWS[Number(match[1]) - 1] ?? null;
}

export function shortcutLabel(view: ViewId): string {
  return `Alt+Shift+${String(VIEWS.indexOf(view) + 1)}`;
}
