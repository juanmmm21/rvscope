import {
  DEFAULT_VIEW,
  VIEW_STORAGE_KEY,
  VIEWS,
  isTabKey,
  isViewId,
  shortcutLabel,
  storedView,
  viewAfterKey,
  type ViewId,
} from './views';

export interface ViewStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface Tab {
  readonly button: HTMLButtonElement;
  readonly panel: HTMLElement;
}

// Fila de pestañas con el patrón de WAI-ARIA: un solo botón entra en el orden de tabulación
// (el de la vista abierta), las flechas cambian de vista al momento y la vista abierta se
// recuerda entre visitas. Las pestañas y sus paneles vienen escritos en `index.html`, así que la
// página tiene sentido aunque falle el JavaScript.
export class ViewTabs {
  readonly #tabs: ReadonlyMap<ViewId, Tab>;
  readonly #storage: () => ViewStorage;
  #current: ViewId = DEFAULT_VIEW;

  constructor(list: HTMLElement, storage: () => ViewStorage) {
    this.#storage = storage;
    const tabs = new Map<ViewId, Tab>();
    for (const button of list.querySelectorAll<HTMLButtonElement>('button[role="tab"]')) {
      const view = button.dataset.view ?? null;
      const panelId = button.getAttribute('aria-controls');
      const panel = panelId === null ? null : document.getElementById(panelId);
      if (!isViewId(view) || panel === null) {
        throw new Error(`pestaña mal descrita en index.html: ${button.id}`);
      }
      tabs.set(view, { button, panel });
      button.setAttribute('aria-keyshortcuts', shortcutLabel(view));
      button.title = shortcutLabel(view).replace('Shift', 'Mayús');
      button.addEventListener('click', () => {
        this.show(view);
      });
      button.addEventListener('keydown', (event) => {
        if (!isTabKey(event.key)) {
          return;
        }
        event.preventDefault();
        this.show(viewAfterKey(this.#current, event.key), { focus: true });
      });
    }
    for (const view of VIEWS) {
      if (!tabs.has(view)) {
        throw new Error(`falta la pestaña «${view}» en index.html`);
      }
    }
    this.#tabs = tabs;
    this.show(this.#read(), { remember: false });
  }

  get current(): ViewId {
    return this.#current;
  }

  show(view: ViewId, options: { focus?: boolean; remember?: boolean } = {}): void {
    // Con un atajo el foco puede estar en la vista que se cierra (el editor, por ejemplo): si
    // no se recoloca, se pierde en el `body` y Tab vuelve a empezar desde arriba.
    const active = document.activeElement;
    const focusLost = [...this.#tabs]
      .filter(([id]) => id !== view)
      .some(([, tab]) => active !== null && tab.panel.contains(active));
    this.#current = view;
    for (const [id, tab] of this.#tabs) {
      const selected = id === view;
      tab.button.setAttribute('aria-selected', String(selected));
      tab.button.tabIndex = selected ? 0 : -1;
      tab.panel.hidden = !selected;
    }
    if (options.focus === true || focusLost) {
      this.#tabs.get(view)?.button.focus();
    }
    if (options.remember !== false) {
      this.#write(view);
    }
  }

  #read(): ViewId {
    try {
      return storedView(this.#storage().getItem(VIEW_STORAGE_KEY));
    } catch (error: unknown) {
      console.warn('rvscope: no se pudo leer la vista guardada', error);
      return DEFAULT_VIEW;
    }
  }

  #write(view: ViewId): void {
    try {
      this.#storage().setItem(VIEW_STORAGE_KEY, view);
    } catch (error: unknown) {
      console.warn('rvscope: no se pudo guardar la vista', error);
    }
  }
}
