import {
  LAYOUT_STORAGE_KEY,
  SPLIT_SPECS,
  SPLITS,
  clampSize,
  draggedSize,
  isSplitId,
  maxSize,
  parseLayout,
  sizeAfterKey,
  type Layout,
  type SplitId,
  type SplitSpec,
} from './sizes';

export interface LayoutStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

// Dónde vive cada medida: la variable de CSS va en `target` y lo que se mide al empezar a
// arrastrar es `measured` (puede ser un hijo: el ancho del desensamblado se fija en la rejilla
// del editor). Para los anchos, el contenedor que limita el máximo es `container`; para los altos
// manda la ventana.
interface Binding {
  readonly target: string;
  readonly measured: string;
  readonly container: string | null;
  readonly property: string;
}

const BINDINGS: Readonly<Record<SplitId, Binding>> = {
  side: { target: '#app', measured: '#side-column', container: '#app', property: '--side-width' },
  listing: {
    target: '#source-body',
    measured: '#listing',
    container: '#source-body',
    property: '--listing-width',
  },
  source: {
    target: '#source-body',
    measured: '#source-body',
    container: null,
    property: '--source-height',
  },
  console: {
    target: '#console-output',
    measured: '#console-output',
    container: null,
    property: '--console-height',
  },
  memory: {
    target: '#memory-scroll',
    measured: '#memory-scroll',
    container: null,
    property: '--memory-height',
  },
  pipeline: {
    target: '#pipeline-scroll',
    measured: '#pipeline-scroll',
    container: null,
    property: '--pipeline-height',
  },
};

interface Split {
  readonly spec: SplitSpec;
  readonly handle: HTMLElement;
  readonly target: HTMLElement;
  readonly measured: HTMLElement;
  readonly container: HTMLElement | null;
  readonly property: string;
}

function required(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (found === null) {
    throw new Error(`falta ${selector} en index.html`);
  }
  return found;
}

// Separadores arrastrables (ratón, dedo o teclado) entre paneles. Los separadores vienen
// escritos en `index.html` con `data-split`; aquí se les da el comportamiento y los atributos del
// patrón «separator» de WAI-ARIA, y los tamaños elegidos se recuerdan entre visitas. Doble clic
// devuelve el tamaño por defecto.
export class Splitters {
  readonly #splits: ReadonlyMap<SplitId, Split>;
  readonly #storage: () => LayoutStorage;
  readonly #layout: Map<SplitId, number>;

  constructor(root: HTMLElement, storage: () => LayoutStorage) {
    this.#storage = storage;
    const stored = this.#read();
    this.#layout = new Map();
    for (const id of SPLITS) {
      const size = stored[id];
      if (size !== undefined) {
        this.#layout.set(id, size);
      }
    }
    const splits = new Map<SplitId, Split>();
    for (const handle of root.querySelectorAll<HTMLElement>('[data-split]')) {
      const id = handle.dataset.split;
      if (!isSplitId(id)) {
        throw new Error(`separador desconocido en index.html: ${String(id)}`);
      }
      const binding = BINDINGS[id];
      const spec = SPLIT_SPECS[id];
      const split: Split = {
        spec,
        handle,
        target: required(binding.target),
        measured: required(binding.measured),
        container: binding.container === null ? null : required(binding.container),
        property: binding.property,
      };
      handle.setAttribute('role', 'separator');
      handle.setAttribute('aria-orientation', spec.axis === 'x' ? 'vertical' : 'horizontal');
      handle.setAttribute('aria-label', spec.label);
      handle.setAttribute('aria-controls', split.measured.id);
      handle.tabIndex = 0;
      handle.title = 'Arrastra para cambiar el tamaño · doble clic: tamaño por defecto';
      this.#bindPointer(split);
      this.#bindKeyboard(split);
      handle.addEventListener('dblclick', () => {
        this.#reset(split);
      });
      splits.set(id, split);
    }
    for (const id of SPLITS) {
      if (!splits.has(id)) {
        throw new Error(`falta el separador «${id}» en index.html`);
      }
    }
    this.#splits = splits;
    for (const split of splits.values()) {
      const stored = this.#layout.get(split.spec.id);
      if (stored !== undefined) {
        this.#apply(split, stored);
      }
    }
    // Lo guardado se volvió a recortar al cambiar la ventana: una columna de 700 px elegida en
    // una pantalla grande no puede comerse una ventana pequeña.
    window.addEventListener('resize', () => {
      this.#refit();
    });
    // El valor que anuncia cada separador sigue a su panel: cambia al abrir su pestaña, al
    // aparecer la tabla del pipeline o cuando el contenido lo estira, no solo al arrastrar.
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        for (const split of splits.values()) {
          if (split.measured === entry.target) {
            this.#refresh(split);
          }
        }
      }
    });
    for (const split of splits.values()) {
      observer.observe(split.measured);
      this.#refresh(split);
    }
  }

  #container(split: Split): number {
    if (split.spec.axis === 'y') {
      return window.innerHeight;
    }
    return split.container?.getBoundingClientRect().width ?? window.innerWidth;
  }

  #current(split: Split): number {
    const box = split.measured.getBoundingClientRect();
    return split.spec.axis === 'x' ? box.width : box.height;
  }

  #apply(split: Split, size: number): number {
    const clamped = clampSize(split.spec, size, this.#container(split));
    split.target.style.setProperty(split.property, `${String(clamped)}px`);
    this.#refresh(split);
    return clamped;
  }

  #refresh(split: Split): void {
    const container = this.#container(split);
    split.handle.setAttribute('aria-valuemin', String(split.spec.min));
    split.handle.setAttribute('aria-valuemax', String(maxSize(split.spec, container)));
    // Oculto (pestaña cerrada o pantalla estrecha) no mide nada; un separador enfocable tiene
    // que anunciar un valor, así que se da el guardado o el mínimo hasta que se pueda medir.
    const current = Math.round(this.#current(split));
    const shown = current > 0 ? current : (this.#layout.get(split.spec.id) ?? split.spec.min);
    split.handle.setAttribute('aria-valuenow', String(shown));
  }

  #refit(): void {
    for (const split of this.#splits.values()) {
      const stored = this.#layout.get(split.spec.id);
      if (stored !== undefined) {
        this.#apply(split, stored);
      } else {
        this.#refresh(split);
      }
    }
  }

  #commit(split: Split, size: number): void {
    this.#layout.set(split.spec.id, this.#apply(split, size));
    this.#write();
  }

  #reset(split: Split): void {
    split.target.style.removeProperty(split.property);
    this.#layout.delete(split.spec.id);
    this.#write();
    this.#refresh(split);
  }

  #bindPointer(split: Split): void {
    const { handle } = split;
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      const startSize = this.#current(split);
      const startAt = split.spec.axis === 'x' ? event.clientX : event.clientY;
      const container = this.#container(split);
      let size = startSize;
      handle.setPointerCapture(event.pointerId);
      handle.dataset.dragging = 'true';
      document.documentElement.dataset.resizing = split.spec.axis;
      const move = (moved: PointerEvent): void => {
        const at = split.spec.axis === 'x' ? moved.clientX : moved.clientY;
        size = draggedSize(split.spec, startSize, at - startAt, container);
        split.target.style.setProperty(split.property, `${String(size)}px`);
      };
      const end = (): void => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
        delete handle.dataset.dragging;
        delete document.documentElement.dataset.resizing;
        // Un clic sin mover no fija nada: el panel sigue con su tamaño por defecto.
        if (Math.round(size) !== Math.round(startSize)) {
          this.#commit(split, size);
        }
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
  }

  #bindKeyboard(split: Split): void {
    split.handle.addEventListener('keydown', (event) => {
      const next = sizeAfterKey(
        split.spec,
        this.#current(split),
        event.key,
        event.shiftKey,
        this.#container(split),
      );
      if (next === null) {
        return;
      }
      event.preventDefault();
      this.#commit(split, next);
    });
  }

  #read(): Layout {
    try {
      return parseLayout(this.#storage().getItem(LAYOUT_STORAGE_KEY));
    } catch (error: unknown) {
      console.warn('rvscope: no se pudieron leer los tamaños guardados', error);
      return {};
    }
  }

  #write(): void {
    try {
      this.#storage().setItem(LAYOUT_STORAGE_KEY, JSON.stringify(Object.fromEntries(this.#layout)));
    } catch (error: unknown) {
      console.warn('rvscope: no se pudieron guardar los tamaños', error);
    }
  }
}
