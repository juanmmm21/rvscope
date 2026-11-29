import type { Example } from './catalog';

// Ventana para elegir un ejemplo. Si el editor tiene cambios, antes de reemplazarlos se pide
// confirmación en la misma ventana: un `confirm()` del navegador no se puede leer bien ni
// probar, y aquí el texto dice qué se pierde y cómo recuperarlo.

export interface ExamplesElements {
  readonly open: HTMLButtonElement;
  readonly dialog: HTMLDialogElement;
  readonly close: HTMLButtonElement;
  readonly list: HTMLElement;
  readonly confirm: HTMLElement;
  readonly confirmText: HTMLElement;
  readonly replace: HTMLButtonElement;
  readonly back: HTMLButtonElement;
}

export interface ExamplesHost {
  // Id del ejemplo que se cargó por última vez en el editor.
  readonly loaded: () => string | null;
  // El editor ya no tiene el texto tal como se cargó.
  readonly edited: () => boolean;
  readonly load: (example: Example) => void;
}

export class ExamplesDialog {
  readonly #ui: ExamplesElements;
  readonly #examples: readonly Example[];
  readonly #host: ExamplesHost;
  readonly #buttons = new Map<string, HTMLButtonElement>();
  readonly #states = new Map<string, HTMLElement>();
  // Ejemplo pendiente de confirmar.
  #pending: Example | null = null;

  constructor(ui: ExamplesElements, examples: readonly Example[], host: ExamplesHost) {
    this.#ui = ui;
    this.#examples = examples;
    this.#host = host;
    this.#build();
    ui.open.addEventListener('click', () => {
      this.open();
    });
    ui.close.addEventListener('click', () => {
      ui.dialog.close();
    });
    ui.replace.addEventListener('click', () => {
      if (this.#pending !== null) {
        this.#choose(this.#pending);
      }
    });
    ui.back.addEventListener('click', () => {
      this.#showList(this.#pending?.id ?? null);
    });
    // Un clic en el fondo (fuera de la caja) cae en el propio `dialog`.
    ui.dialog.addEventListener('click', (event) => {
      if (event.target === ui.dialog) {
        ui.dialog.close();
      }
    });
    ui.dialog.addEventListener('close', () => {
      ui.open.setAttribute('aria-expanded', 'false');
    });
  }

  get isOpen(): boolean {
    return this.#ui.dialog.open;
  }

  open(): void {
    if (this.isOpen) {
      return;
    }
    this.#refreshStates();
    this.#ui.dialog.showModal();
    this.#ui.open.setAttribute('aria-expanded', 'true');
    this.#showList(this.#host.loaded());
  }

  #build(): void {
    const list = document.createElement('ul');
    list.className = 'ex-list';
    for (const example of this.#examples) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ex-pick';
      button.dataset.example = example.id;
      const title = document.createElement('span');
      title.className = 'ex-title';
      title.textContent = example.title;
      const file = document.createElement('span');
      file.className = 'ex-file label';
      file.textContent = example.file;
      const summary = document.createElement('span');
      summary.className = 'ex-summary';
      summary.textContent = example.summary;
      const state = document.createElement('span');
      state.className = 'ex-state label';
      button.append(title, file, summary, state);
      button.addEventListener('click', () => {
        this.#pick(example);
      });
      item.append(button);
      list.append(item);
      this.#buttons.set(example.id, button);
      this.#states.set(example.id, state);
    }
    this.#ui.list.replaceChildren(list);
  }

  // Marca el que está en el editor y si se ha tocado.
  #refreshStates(): void {
    const loaded = this.#host.loaded();
    const edited = this.#host.edited();
    for (const [id, button] of this.#buttons) {
      const state = this.#states.get(id);
      if (id === loaded) {
        button.setAttribute('aria-current', 'true');
        if (state !== undefined) {
          state.textContent = edited ? 'en el editor, con cambios' : 'en el editor';
        }
      } else {
        button.removeAttribute('aria-current');
        if (state !== undefined) {
          state.textContent = '';
        }
      }
    }
  }

  #showList(focusId: string | null): void {
    this.#pending = null;
    this.#ui.confirm.hidden = true;
    this.#ui.list.hidden = false;
    const target =
      (focusId === null ? undefined : this.#buttons.get(focusId)) ??
      this.#buttons.values().next().value;
    target?.focus();
  }

  #pick(example: Example): void {
    if (!this.#host.edited()) {
      this.#choose(example);
      return;
    }
    this.#pending = example;
    this.#ui.confirmText.textContent = `Has cambiado el código del editor. Si cargas «${example.title}», esos cambios se sustituyen; Ctrl+Z en el editor los recupera.`;
    this.#ui.list.hidden = true;
    this.#ui.confirm.hidden = false;
    this.#ui.replace.focus();
  }

  #choose(example: Example): void {
    this.#pending = null;
    this.#ui.dialog.close();
    this.#host.load(example);
  }
}
