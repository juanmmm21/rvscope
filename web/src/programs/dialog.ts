import { plural } from '../run/stats';
import { shareLink } from './share';
import {
  checkName,
  isEdited,
  readPrograms,
  removeProgram,
  upsertProgram,
  writePrograms,
  type Origin,
  type ProgramStorage,
  type SavedProgram,
} from './store';

// Ventana «Programas»: guardar el código del editor con nombre en este navegador, abrir o
// borrar lo guardado y copiar un enlace que lleva el programa dentro. Lo que pisa algo (cambios
// sin guardar, un guardado con el mismo nombre, borrar) se confirma en la misma ventana, como en
// la de ejemplos.

export interface ProgramsElements {
  readonly open: HTMLButtonElement;
  readonly dialog: HTMLDialogElement;
  readonly close: HTMLButtonElement;
  readonly main: HTMLElement;
  readonly saveForm: HTMLFormElement;
  readonly name: HTMLInputElement;
  readonly list: HTMLElement;
  readonly link: HTMLInputElement;
  readonly copy: HTMLButtonElement;
  readonly status: HTMLElement;
  readonly confirm: HTMLElement;
  readonly confirmText: HTMLElement;
  readonly accept: HTMLButtonElement;
  readonly back: HTMLButtonElement;
}

export interface ProgramsHost {
  readonly source: () => string;
  readonly origin: () => Origin;
  // Sustituye el texto del editor.
  readonly load: (source: string, origin: Origin) => void;
  // El texto del editor queda guardado tal cual: pasa a ser su origen.
  readonly saved: (origin: Origin) => void;
  readonly storage: () => ProgramStorage;
  readonly currentUrl: () => string;
  // ISA elegida: va en el enlace (ADR 0007).
  readonly isa: () => string;
  readonly writeClipboard: (text: string) => Promise<void>;
}

interface Pending {
  readonly text: string;
  readonly accept: string;
  readonly back: string;
  readonly run: () => void;
  // «Volver» lleva a la lista; si no, cierra la ventana (al abrir un enlace no hay lista detrás).
  readonly toList: boolean;
}

const SAVED_AT = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function describeSavedAt(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? 'fecha desconocida' : SAVED_AT.format(date);
}

function lineCount(source: string): number {
  return source === '' ? 0 : source.replace(/\n$/, '').split('\n').length;
}

export class ProgramsDialog {
  readonly #ui: ProgramsElements;
  readonly #host: ProgramsHost;
  #programs: SavedProgram[] = [];
  #pending: Pending | null = null;
  // Cada apertura pide un enlace nuevo; uno que llega tarde de una apertura anterior se ignora.
  #linkRequest = 0;

  constructor(ui: ProgramsElements, host: ProgramsHost) {
    this.#ui = ui;
    this.#host = host;
    ui.open.addEventListener('click', () => {
      this.open();
    });
    ui.close.addEventListener('click', () => {
      ui.dialog.close();
    });
    ui.saveForm.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#save();
    });
    ui.copy.addEventListener('click', () => {
      void this.#copyLink();
    });
    ui.accept.addEventListener('click', () => {
      const pending = this.#pending;
      if (pending !== null) {
        this.#pending = null;
        pending.run();
      }
    });
    ui.back.addEventListener('click', () => {
      if (this.#pending?.toList === false) {
        ui.dialog.close();
      } else {
        this.#showMain();
      }
    });
    ui.dialog.addEventListener('click', (event) => {
      if (event.target === ui.dialog) {
        ui.dialog.close();
      }
    });
    ui.dialog.addEventListener('close', () => {
      this.#pending = null;
      ui.open.setAttribute('aria-expanded', 'false');
    });
  }

  get isOpen(): boolean {
    return this.#ui.dialog.open;
  }

  open(status = ''): void {
    if (!this.isOpen) {
      this.#ui.dialog.showModal();
      this.#ui.open.setAttribute('aria-expanded', 'true');
    }
    const origin = this.#host.origin();
    this.#ui.name.value = origin.kind === 'saved' ? origin.name : '';
    this.#refresh();
    this.#refreshLink();
    this.#showMain();
    this.#setStatus(status);
    this.#ui.name.focus();
  }

  /** Al abrir un enlace con cambios sin guardar en el editor: se pregunta antes de pisarlos, y
   *  `open` lo abre si se acepta. */
  confirmLink(open: () => void): void {
    if (!this.isOpen) {
      this.#ui.dialog.showModal();
      this.#ui.open.setAttribute('aria-expanded', 'true');
    }
    this.#ask({
      text: 'Este enlace trae un programa, y el código del editor tiene cambios sin guardar. Si abres el del enlace, esos cambios se sustituyen; Ctrl+Z en el editor los recupera.',
      accept: 'Abrir el del enlace',
      back: 'Seguir con el mío',
      toList: false,
      run: () => {
        this.#ui.dialog.close();
        open();
      },
    });
  }

  #refresh(): void {
    this.#programs = readPrograms(this.#host.storage);
    const origin = this.#host.origin();
    const edited = isEdited(this.#host.source(), origin);
    if (this.#programs.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'programs-empty';
      empty.textContent = 'Aún no hay programas guardados en este navegador.';
      this.#ui.list.replaceChildren(empty);
      return;
    }
    const list = document.createElement('ul');
    list.className = 'ex-list';
    for (const program of this.#programs) {
      const item = document.createElement('li');
      item.className = 'programs-item';
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'ex-pick';
      pick.dataset.program = program.name;
      const title = document.createElement('span');
      title.className = 'ex-title';
      title.textContent = program.name;
      const size = document.createElement('span');
      size.className = 'ex-file label';
      size.textContent = plural(lineCount(program.source), 'línea', 'líneas');
      const when = document.createElement('span');
      when.className = 'ex-summary';
      when.textContent = `Guardado el ${describeSavedAt(program.savedAt)}`;
      const state = document.createElement('span');
      state.className = 'ex-state label';
      if (origin.kind === 'saved' && origin.name === program.name) {
        pick.setAttribute('aria-current', 'true');
        state.textContent = edited ? 'en el editor, con cambios' : 'en el editor';
      }
      pick.append(title, size, when, state);
      pick.addEventListener('click', () => {
        this.#pick(program);
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'programs-remove';
      remove.textContent = 'Borrar';
      remove.setAttribute('aria-label', `Borrar «${program.name}»`);
      remove.addEventListener('click', () => {
        this.#askRemove(program);
      });
      item.append(pick, remove);
      list.append(item);
    }
    this.#ui.list.replaceChildren(list);
  }

  #refreshLink(): void {
    const request = ++this.#linkRequest;
    this.#ui.link.value = '';
    this.#ui.copy.disabled = true;
    shareLink(this.#host.currentUrl(), this.#host.source(), this.#host.isa()).then(
      (link) => {
        if (request === this.#linkRequest) {
          this.#ui.link.value = link;
          this.#ui.copy.disabled = false;
        }
      },
      (error: unknown) => {
        console.warn('rvscope: no se pudo preparar el enlace', error);
        if (request === this.#linkRequest) {
          this.#setStatus('No se pudo preparar el enlace en este navegador.');
        }
      },
    );
  }

  async #copyLink(): Promise<void> {
    const link = this.#ui.link.value;
    if (link === '') {
      return;
    }
    try {
      await this.#host.writeClipboard(link);
      this.#setStatus('Enlace copiado. Quien lo abra verá este código en su editor.');
    } catch (error: unknown) {
      console.warn('rvscope: no se pudo copiar el enlace', error);
      this.#ui.link.focus();
      this.#ui.link.select();
      this.#setStatus('No se pudo copiar solo: el enlace está seleccionado, cópialo con Ctrl+C.');
    }
  }

  #save(): void {
    const check = checkName(this.#ui.name.value);
    if (!check.ok) {
      this.#setStatus(check.message);
      this.#ui.name.focus();
      return;
    }
    const { name } = check;
    const origin = this.#host.origin();
    const sameAsLoaded = origin.kind === 'saved' && origin.name === name;
    if (!sameAsLoaded && this.#programs.some((program) => program.name === name)) {
      this.#ask({
        text: `Ya hay un programa guardado como «${name}». Si guardas, se sustituye por el código del editor.`,
        accept: 'Sustituirlo',
        back: 'Volver',
        toList: true,
        run: () => {
          this.#store(name);
        },
      });
      return;
    }
    this.#store(name);
  }

  #store(name: string): void {
    const source = this.#host.source();
    const programs = upsertProgram(readPrograms(this.#host.storage), {
      name,
      source,
      savedAt: new Date().toISOString(),
    });
    const result = writePrograms(this.#host.storage, programs);
    this.#showMain();
    if (!result.ok) {
      this.#setStatus(result.message);
      return;
    }
    this.#host.saved({ kind: 'saved', name, source });
    this.#ui.name.value = name;
    this.#refresh();
    this.#setStatus(`Guardado como «${name}» en este navegador.`);
  }

  #pick(program: SavedProgram): void {
    const run = (): void => {
      this.#ui.dialog.close();
      this.#host.load(program.source, {
        kind: 'saved',
        name: program.name,
        source: program.source,
      });
    };
    if (!isEdited(this.#host.source(), this.#host.origin())) {
      run();
      return;
    }
    this.#ask({
      text: `Has cambiado el código del editor sin guardarlo. Si abres «${program.name}», esos cambios se sustituyen; Ctrl+Z en el editor los recupera.`,
      accept: 'Abrir el programa',
      back: 'Volver',
      toList: true,
      run,
    });
  }

  #askRemove(program: SavedProgram): void {
    this.#ask({
      text: `¿Borrar «${program.name}» de este navegador? No se puede deshacer; el código del editor no cambia.`,
      accept: 'Borrarlo',
      back: 'Volver',
      toList: true,
      run: () => {
        const result = writePrograms(
          this.#host.storage,
          removeProgram(readPrograms(this.#host.storage), program.name),
        );
        this.#showMain();
        this.#refresh();
        this.#setStatus(result.ok ? `«${program.name}» borrado.` : result.message);
      },
    });
  }

  #ask(pending: Pending): void {
    this.#pending = pending;
    this.#ui.confirmText.textContent = pending.text;
    this.#ui.accept.textContent = pending.accept;
    this.#ui.back.textContent = pending.back;
    this.#ui.main.hidden = true;
    this.#ui.confirm.hidden = false;
    this.#ui.accept.focus();
  }

  #showMain(): void {
    this.#pending = null;
    this.#ui.confirm.hidden = true;
    this.#ui.main.hidden = false;
    this.#ui.name.focus();
  }

  #setStatus(text: string): void {
    this.#ui.status.textContent = text;
  }
}
