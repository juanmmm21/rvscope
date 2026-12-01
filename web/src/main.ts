import './styles.css';
import {
  loadCore,
  type AssembleReport,
  type CacheKind,
  type CacheSettings,
  type Core,
  type IsaInfo,
  type Label,
  type Machine,
  type ModelInfo,
  type RunStop,
  type PipelineTable,
  type Snapshot,
} from './core';
import { CheatSheetPanel, type CheatSheetElements } from './cheatsheet/panel';
import { DatapathPanel, type DatapathElements } from './datapath/panel';
import { PipelineTablePanel, type PipelineTableElements } from './pipeline/panel';
import { CachePanel, type CacheElements } from './cache/panel';
import { DevicesPanel, type DevicesElements } from './devices/panel';
import { createEditor, type SourceEditor } from './editor/editor';
import { DEFAULT_EXAMPLE, buildCatalog, findExample, type Example } from './examples/catalog';
import { ExamplesDialog, type ExamplesElements } from './examples/dialog';
import { exampleFiles } from './examples/sources';
import { ProgramsDialog, type ProgramsElements } from './programs/dialog';
import { decodeSharedFragment } from './programs/share';
import { isEdited, readDraft, writeDraft, type Draft, type Origin } from './programs/store';
import { referenceIndex } from './editor/reference';
import { xlenOf } from './inspect/format';
import { MemoryPanel, RegisterPanel, radioGroup, type MemoryElements } from './inspect/panels';
import { breakpointAddresses, executionLocation, sourceMap, type SourceMap } from './run/location';
import { Runner, browserScheduler } from './run/runner';
import { DEFAULT_SPEED_INDEX, SPEEDS, speedAt } from './run/speed';
import { plural, runCounters } from './run/stats';
import { THEME_CHOICES, applyTheme, readTheme, storeTheme } from './theme/theme';
import { Splitters } from './layout/splitters';
import { ViewTabs } from './tabs/tabs';
import { viewForShortcut } from './tabs/views';

// Pantalla de trabajo: editor, controles de ejecución, registros y consola. Todo lo que pasa
// en el procesador lo dice el núcleo; aquí solo se le piden operaciones y se pinta la foto.

// Lo bastante corto para que parezca inmediato y lo bastante largo para no ensamblar con
// cada tecla.
const ASSEMBLE_DELAY_MS = 250;
// El borrador se guarda al dejar de escribir y, por si acaso, al salir de la página.
const DRAFT_DELAY_MS = 500;

function element<T extends HTMLElement>(selector: string, type: new () => T): T {
  const found = document.querySelector(selector);
  if (!(found instanceof type)) {
    throw new Error(`Falta el elemento ${selector} en index.html`);
  }
  return found;
}

// Se pide con una función porque ya leer `window.localStorage` puede lanzar.
const storage = (): Storage => window.localStorage;

// El modelo y la ISA elegidos se recuerdan entre visitas; si el almacenamiento no está
// disponible (modo privado, cuota), simplemente se empieza por el de un ciclo y RV32IM.
const MODEL_KEY = 'rvscope.model';
const ISA_KEY = 'rvscope.isa';

function storedChoice(key: string, choices: readonly { readonly id: string }[]): string | null {
  try {
    const id = window.localStorage.getItem(key);
    return choices.some((choice) => choice.id === id) ? id : null;
  } catch (error: unknown) {
    console.warn(`rvscope: no se pudo leer ${key}`, error);
    return null;
  }
}

function storeChoice(key: string, id: string): void {
  try {
    window.localStorage.setItem(key, id);
  } catch (error: unknown) {
    console.warn(`rvscope: no se pudo guardar ${key}`, error);
  }
}

function exampleDraft(example: Example): Draft {
  return {
    source: example.source,
    origin: { kind: 'example', id: example.id, source: example.source },
  };
}

function modelNote(model: ModelInfo): string {
  return model.equivalent
    ? model.title
    : `${model.title}: si una instrucción usa un registro que otra muy cercana aún no ha escrito, lee el valor viejo y el resultado puede no coincidir con el del procesador de un ciclo.`;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function renderAssembly(report: AssembleReport, target: HTMLElement): void {
  if (report.ok) {
    const bytes = report.listing.reduce((total, line) => total + line.size, 0);
    target.dataset.state = 'ok';
    target.textContent = `ensamblado · ${plural(report.listing.length, 'instrucción', 'instrucciones')} · ${plural(bytes, 'byte', 'bytes')}`;
    return;
  }
  const [first] = report.errors;
  target.dataset.state = 'error';
  target.textContent =
    first === undefined
      ? 'no se pudo ensamblar'
      : `${plural(report.errors.length, 'error', 'errores')} · línea ${String(first.line)}, columna ${String(first.column)}: ${first.message}`;
}

// Frase de estado de la ejecución: dónde está y por qué se paró.
function describeRun(snapshot: Snapshot, running: boolean, breakpointLine: number | null): string {
  const counters = runCounters(snapshot).join(' · ');
  const halt = snapshot.halt;
  let state: string;
  if (running) {
    state = 'ejecutando';
  } else if (halt !== null) {
    const where = halt.line === null ? '' : ` (línea ${String(halt.line)})`;
    state =
      halt.kind === 'fault'
        ? `fallo${where}: ${halt.message}`
        : halt.kind === 'exited'
          ? `terminado con código ${String(halt.code ?? 0)}`
          : `parado por ebreak${where}`;
  } else if (snapshot.status === 'awaiting_input') {
    state = 'esperando entrada';
  } else if (breakpointLine !== null) {
    state = `punto de parada · línea ${String(breakpointLine)}`;
  } else {
    state = snapshot.stats.cycles === 0 ? 'listo' : 'en pausa';
  }
  return `${state} · ${counters}`;
}

interface Controls {
  readonly model: HTMLSelectElement;
  readonly isa: HTMLSelectElement;
  readonly modelNote: HTMLElement;
  readonly assemble: HTMLButtonElement;
  readonly reset: HTMLButtonElement;
  readonly stepBack: HTMLButtonElement;
  readonly step: HTMLButtonElement;
  readonly run: HTMLButtonElement;
  readonly speed: HTMLInputElement;
  readonly speedValue: HTMLOutputElement;
  readonly runStatus: HTMLElement;
  readonly registers: HTMLElement;
  readonly registerFormat: HTMLElement;
  readonly memory: MemoryElements;
  readonly consoleOutput: HTMLElement;
  readonly consoleForm: HTMLFormElement;
  readonly consoleInput: HTMLInputElement;
  readonly consoleClose: HTMLButtonElement;
  readonly assemblyStatus: HTMLElement;
  readonly datapath: DatapathElements;
  readonly pipeline: PipelineTableElements;
  readonly cache: CacheElements;
  readonly devices: DevicesElements;
  readonly cheatSheet: CheatSheetElements;
  readonly examples: ExamplesElements;
  readonly programs: ProgramsElements;
}

function findControls(): Controls {
  return {
    model: element('#model', HTMLSelectElement),
    isa: element('#isa', HTMLSelectElement),
    modelNote: element('#model-note', HTMLElement),
    assemble: element('#assemble', HTMLButtonElement),
    reset: element('#reset', HTMLButtonElement),
    stepBack: element('#step-back', HTMLButtonElement),
    step: element('#step', HTMLButtonElement),
    run: element('#run', HTMLButtonElement),
    speed: element('#speed', HTMLInputElement),
    speedValue: element('#speed-value', HTMLOutputElement),
    runStatus: element('#run-status', HTMLElement),
    registers: element('#registers', HTMLElement),
    registerFormat: element('#register-format', HTMLElement),
    memory: {
      regions: element('#memory-region', HTMLElement),
      units: element('#memory-unit', HTMLElement),
      gotoForm: element('#memory-goto', HTMLFormElement),
      gotoInput: element('#memory-goto-input', HTMLInputElement),
      gotoButton: element('#memory-goto-button', HTMLButtonElement),
      previous: element('#memory-previous', HTMLButtonElement),
      next: element('#memory-next', HTMLButtonElement),
      followSp: element('#memory-follow-sp', HTMLInputElement),
      status: element('#memory-status', HTMLElement),
      grid: element('#memory-grid', HTMLTableElement),
    },
    consoleOutput: element('#console-output', HTMLElement),
    consoleForm: element('#console-form', HTMLFormElement),
    consoleInput: element('#console-input', HTMLInputElement),
    consoleClose: element('#console-close', HTMLButtonElement),
    assemblyStatus: element('#assembly-status', HTMLElement),
    datapath: {
      section: element('#datapath', HTMLElement),
      figure: element('#datapath-figure', HTMLElement),
      caption: element('#datapath-caption', HTMLElement),
    },
    pipeline: {
      section: element('#pipeline', HTMLElement),
      scroller: element('#pipeline-scroll', HTMLElement),
      table: element('#pipeline-table', HTMLTableElement),
      caption: element('#pipeline-caption', HTMLElement),
    },
    cache: {
      section: element('#cache', HTMLElement),
      body: element('#cache-body', HTMLElement),
    },
    devices: {
      section: element('#devices', HTMLElement),
      map: element('#devices-map', HTMLElement),
      leds: element('#devices-leds', HTMLElement),
      ledsValue: element('#devices-leds-value', HTMLElement),
      switches: element('#devices-switches', HTMLElement),
      switchesValue: element('#devices-switches-value', HTMLElement),
      display: element('#devices-display', HTMLCanvasElement),
      displayCaption: element('#devices-display-caption', HTMLElement),
    },
    cheatSheet: {
      toggle: element('#cheatsheet-toggle', HTMLButtonElement),
      drawer: element('#cheatsheet', HTMLElement),
      title: element('#cheatsheet-title', HTMLElement),
      close: element('#cheatsheet-close', HTMLButtonElement),
      print: element('#cheatsheet-print', HTMLButtonElement),
      paper: element('#cheatsheet-paper', HTMLElement),
      nav: element('#cheatsheet-nav', HTMLElement),
      search: element('#cheatsheet-search', HTMLInputElement),
      searchStatus: element('#cheatsheet-search-status', HTMLElement),
      body: element('#cheatsheet-body', HTMLElement),
    },
    examples: {
      open: element('#examples-open', HTMLButtonElement),
      dialog: element('#examples', HTMLDialogElement),
      close: element('#examples-close', HTMLButtonElement),
      list: element('#examples-list', HTMLElement),
      confirm: element('#examples-confirm', HTMLElement),
      confirmText: element('#examples-confirm-text', HTMLElement),
      replace: element('#examples-replace', HTMLButtonElement),
      back: element('#examples-back', HTMLButtonElement),
    },
    programs: {
      open: element('#programs-open', HTMLButtonElement),
      dialog: element('#programs', HTMLDialogElement),
      close: element('#programs-close', HTMLButtonElement),
      main: element('#programs-main', HTMLElement),
      saveForm: element('#programs-save', HTMLFormElement),
      name: element('#programs-name', HTMLInputElement),
      list: element('#programs-list', HTMLElement),
      link: element('#programs-link', HTMLInputElement),
      copy: element('#programs-copy', HTMLButtonElement),
      status: element('#programs-status', HTMLElement),
      confirm: element('#programs-confirm', HTMLElement),
      confirmText: element('#programs-confirm-text', HTMLElement),
      accept: element('#programs-accept', HTMLButtonElement),
      back: element('#programs-back', HTMLButtonElement),
    },
  };
}

class Workbench {
  readonly #core: Core;
  readonly #machine: Machine;
  readonly #ui: Controls;
  readonly #editor: SourceEditor;
  readonly #runner: Runner;
  readonly #registers: RegisterPanel;
  readonly #memory: MemoryPanel;
  readonly #datapath: DatapathPanel;
  readonly #pipeline: PipelineTablePanel;
  readonly #cache: CachePanel;
  readonly #devices: DevicesPanel;
  readonly #cheatSheet: CheatSheetPanel;
  readonly #examples: ExamplesDialog;
  readonly #programs: ProgramsDialog;
  readonly #views: ViewTabs;
  // De dónde salió el texto del editor y cómo era al cargarlo, para saber si tiene cambios.
  #origin: Origin;
  #pendingDraft: number | undefined;
  // Etiquetas del último ensamblado correcto, para «Ir a» en la memoria.
  #labels: readonly Label[] = [];
  // Listado del último ensamblado correcto; `null` si hay errores o se editó después.
  #map: SourceMap | null = null;
  #pendingAssembly: number | undefined;
  // Línea del punto de parada donde se detuvo la última ejecución, hasta el siguiente paso.
  #breakpointLine: number | null = null;
  // La ejecución se paró a pedir entrada: al darla, sigue sola.
  #resumeAfterInput = false;
  #lastOutput = '';

  constructor(core: Core) {
    this.#core = core;
    this.#machine = core.createMachine();
    this.#ui = findControls();
    // Los separadores viven por su cuenta: escuchan el ratón, el teclado y el tamaño de la ventana.
    new Splitters(element('#app', HTMLElement), storage);
    this.#views = new ViewTabs(element('.tabs', HTMLElement), storage);
    this.#registers = new RegisterPanel(
      this.#ui.registers,
      this.#ui.registerFormat,
      core.registers,
    );
    this.#datapath = new DatapathPanel(this.#ui.datapath, core.registers);
    this.#pipeline = new PipelineTablePanel(this.#ui.pipeline, core.registers);
    this.#cache = new CachePanel(
      this.#ui.cache,
      core.cacheOptions,
      (kind, settings) => this.#configureCache(kind, settings),
      (error) => {
        this.#fail(error);
      },
    );
    this.#devices = new DevicesPanel(this.#ui.devices, core.deviceMap, (switches) =>
      this.#moveSwitches(switches),
    );
    this.#cheatSheet = new CheatSheetPanel(this.#ui.cheatSheet, core.cheatSheet);
    const examples = buildCatalog(exampleFiles);
    // Al volver se sigue donde se dejó; la primera vez, el ejemplo de siempre.
    const draft = readDraft(storage);
    const initial = draft ?? exampleDraft(findExample(examples, DEFAULT_EXAMPLE));
    this.#origin = initial.origin;
    this.#examples = new ExamplesDialog(this.#ui.examples, examples, {
      loaded: () => (this.#origin.kind === 'example' ? this.#origin.id : null),
      edited: () => this.#edited(),
      load: (example) => {
        // La ISA antes que el código: el ejemplo de comprimidas no ensambla sin C.
        if (example.isa !== undefined && example.isa !== this.#machine.isa) {
          this.#selectIsa(example.isa);
        }
        const { source, origin } = exampleDraft(example);
        this.#loadSource(source, origin);
      },
    });
    this.#programs = new ProgramsDialog(this.#ui.programs, {
      source: () => this.#editor.source(),
      origin: () => this.#origin,
      load: (source, origin) => {
        this.#loadSource(source, origin);
      },
      saved: (origin) => {
        this.#origin = origin;
        this.#saveDraft();
      },
      storage,
      currentUrl: () => window.location.href,
      isa: () => this.#machine.isa,
      writeClipboard: (text) => navigator.clipboard.writeText(text),
    });
    this.#memory = new MemoryPanel(this.#ui.memory, (error) => {
      this.#fail(error);
    });
    this.#setupModels();
    this.#setupIsas();
    this.#ui.speed.max = String(SPEEDS.length - 1);
    this.#ui.speed.value = String(DEFAULT_SPEED_INDEX);
    this.#runner = new Runner(
      this.#machine,
      speedAt(DEFAULT_SPEED_INDEX),
      {
        onProgress: () => {
          this.#render();
        },
        onStop: (stop) => {
          this.#stopped(stop);
        },
        onError: (error) => {
          this.#fail(error);
        },
      },
      browserScheduler,
    );
    this.#editor = createEditor({
      parent: element('#editor', HTMLElement),
      listingParent: element('#listing', HTMLElement),
      vocabulary: core.vocabulary,
      references: referenceIndex(core.cheatSheet),
      source: initial.source,
      onChange: () => {
        this.#sourceChanged();
      },
      onBreakpointsChange: () => {
        this.#syncBreakpoints();
      },
    });
    this.#bind();
    this.#showSpeed();
    this.#assemble();
  }

  // El enlace apunta al contenedor (funciona sin JS); el foco tiene que ir al área editable, y
  // el editor puede estar en una pestaña cerrada.
  focusEditor(): void {
    this.#views.show('code');
    this.#editor.view.focus();
  }

  // Programa que trae la dirección (`#code=...`). Si el editor tiene cambios sin guardar se
  // pregunta antes; en cualquier caso el fragmento se quita, porque el programa ya pasa al
  // borrador y al recargar no debe volver a pisarlo.
  async openSharedLink(fragment: string): Promise<void> {
    const shared = await decodeSharedFragment(fragment);
    if (shared.kind === 'none') {
      return;
    }
    const url = new URL(window.location.href);
    url.hash = '';
    window.history.replaceState(window.history.state, '', url.pathname + url.search);
    if (shared.kind === 'error') {
      this.#programs.open(shared.message);
      return;
    }
    // Un enlace sin ISA es de antes de poder elegirla: de RV32IM, la primera.
    const isa = shared.isa ?? this.#core.isas[0]?.id ?? this.#machine.isa;
    if (shared.source === this.#editor.source() && isa === this.#machine.isa) {
      return;
    }
    const open = (): void => {
      if (this.#core.isas.some((info) => info.id === isa)) {
        this.#selectIsa(isa);
      } else {
        console.warn(`rvscope: el enlace pide una ISA que no hay («${isa}»)`);
      }
      this.#loadSource(shared.source, { kind: 'link', source: shared.source });
    };
    if (this.#edited()) {
      this.#programs.confirmLink(open);
      return;
    }
    open();
  }

  // Sin cambios = el texto es el que se cargó, sea un ejemplo, un guardado o un enlace.
  #edited(): boolean {
    return isEdited(this.#editor.source(), this.#origin);
  }

  // Se ensambla al momento (sin esperar a la pausa de escritura) y el foco vuelve al editor,
  // al principio del programa nuevo.
  #loadSource(source: string, origin: Origin): void {
    this.#origin = origin;
    this.#editor.replaceSource(source);
    this.#saveDraft();
    this.#assemble();
    this.focusEditor();
  }

  #saveDraft(): void {
    window.clearTimeout(this.#pendingDraft);
    this.#pendingDraft = undefined;
    const result = writeDraft(storage, { source: this.#editor.source(), origin: this.#origin });
    if (!result.ok) {
      console.warn(`rvscope: el borrador no se guardó. ${result.message}`);
    }
  }

  flushDraft(): void {
    if (this.#pendingDraft !== undefined) {
      this.#saveDraft();
    }
  }

  #setupModels(): void {
    const select = this.#ui.model;
    for (const model of this.#core.models) {
      const option = document.createElement('option');
      option.value = model.id;
      option.textContent = model.label;
      option.title = model.title;
      select.append(option);
    }
    const stored = storedChoice(MODEL_KEY, this.#core.models);
    if (stored !== null) {
      this.#machine.setModel(stored);
    }
    select.value = this.#machine.model;
    this.#showModel();
  }

  #setupIsas(): void {
    const select = this.#ui.isa;
    for (const isa of this.#core.isas) {
      const option = document.createElement('option');
      option.value = isa.id;
      option.textContent = isa.label;
      option.title = isa.title;
      select.append(option);
    }
    const stored = storedChoice(ISA_KEY, this.#core.isas);
    if (stored !== null) {
      this.#machine.setIsa(stored);
    }
    this.#showIsa();
  }

  #currentIsa(): IsaInfo | undefined {
    return this.#core.isas.find((info) => info.id === this.#machine.isa);
  }

  #showIsa(): void {
    this.#ui.isa.value = this.#machine.isa;
    this.#ui.isa.title = this.#currentIsa()?.title ?? '';
  }

  // Elige la ISA sin ensamblar; quien llama ensambla después. Una ISA desconocida no llega
  // aquí: el selector y el enlace solo ofrecen las del núcleo.
  #selectIsa(id: string): void {
    this.#machine.setIsa(id);
    storeChoice(ISA_KEY, id);
    this.#showIsa();
  }

  // Otra ISA cambia el código ensamblado (o lo hace inválido): se vuelve a ensamblar al
  // momento, como al cargar un programa.
  #changeIsa(id: string): void {
    try {
      this.#selectIsa(id);
    } catch (error: unknown) {
      this.#showIsa();
      this.#fail(error);
      return;
    }
    this.#assemble();
  }

  #currentModel(): ModelInfo | undefined {
    return this.#core.models.find((info) => info.id === this.#machine.model);
  }

  #showModel(): void {
    const model = this.#currentModel();
    if (model === undefined) {
      return;
    }
    this.#ui.model.title = model.title;
    this.#ui.modelNote.textContent = modelNote(model);
    this.#ui.modelNote.dataset.warning = String(!model.equivalent);
  }

  // Ruta de datos y tabla del pipeline. La tabla se pide al núcleo aparte y solo si el modelo
  // la enseña: con el de un ciclo el panel está oculto.
  #renderDatapath(snapshot: Snapshot | null): void {
    const model = this.#currentModel();
    if (model === undefined) {
      return;
    }
    this.#datapath.render(model, snapshot);
    if (snapshot === null || !model.pipelined) {
      this.#pipeline.render(model, null, 32);
      return;
    }
    let table: PipelineTable;
    try {
      table = this.#machine.pipelineTable();
    } catch (error: unknown) {
      this.#fail(error);
      return;
    }
    this.#pipeline.render(model, table, xlenOf(snapshot.isa));
  }

  // Cambiar de procesador empieza de cero con el mismo programa; los puntos de parada viven en
  // la sesión y se conservan.
  #changeModel(id: string): void {
    this.#runner.stop();
    this.#resumeAfterInput = false;
    this.#breakpointLine = null;
    try {
      this.#machine.setModel(id);
    } catch (error: unknown) {
      this.#ui.model.value = this.#machine.model;
      this.#fail(error);
      return;
    }
    storeChoice(MODEL_KEY, id);
    this.#showModel();
    this.#render();
  }

  // Lo medido con otra configuración no vale: el núcleo reinicia el programa al cambiarla.
  // Mover un interruptor es entrada del usuario: la sesión lo apunta en el paso actual y la
  // ejecución continua lo ve en su siguiente lectura.
  #moveSwitches(switches: number): boolean {
    try {
      this.#machine.setSwitches(switches);
    } catch (error: unknown) {
      this.#fail(error);
      return false;
    }
    if (!this.#runner.running) {
      this.#render();
    }
    return true;
  }

  #configureCache(kind: CacheKind, settings: CacheSettings | null): boolean {
    this.#runner.stop();
    this.#resumeAfterInput = false;
    this.#breakpointLine = null;
    try {
      this.#machine.setCache(kind, settings);
    } catch (error: unknown) {
      this.#fail(error);
      return false;
    }
    this.#render();
    return true;
  }

  #bind(): void {
    const ui = this.#ui;
    ui.model.addEventListener('change', () => {
      this.#changeModel(ui.model.value);
    });
    ui.isa.addEventListener('change', () => {
      this.#changeIsa(ui.isa.value);
    });
    ui.assemble.addEventListener('click', () => {
      this.#assemble();
    });
    ui.reset.addEventListener('click', () => {
      this.#act(() => {
        this.#machine.reset();
      });
    });
    ui.stepBack.addEventListener('click', () => {
      this.#stepBack();
    });
    ui.step.addEventListener('click', () => {
      this.#step();
    });
    ui.run.addEventListener('click', () => {
      this.#toggleRun();
    });
    ui.speed.addEventListener('input', () => {
      this.#showSpeed();
    });
    ui.consoleForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = ui.consoleInput.value;
      ui.consoleInput.value = '';
      this.#giveInput(() => {
        this.#machine.pushInput(`${text}\n`);
      });
    });
    ui.consoleClose.addEventListener('click', () => {
      this.#giveInput(() => {
        this.#machine.closeInput();
      });
    });
    // En captura: los atajos funcionan también con el foco dentro del editor.
    window.addEventListener(
      'keydown',
      (event) => {
        this.#shortcut(event);
      },
      { capture: true },
    );
  }

  // Desde el editor con el cursor en una operación, F2 abre la chuleta en su ficha.
  #toggleCheatSheet(): void {
    if (this.#cheatSheet.isOpen) {
      this.#cheatSheet.close();
      return;
    }
    const name = this.#editor.view.hasFocus ? this.#editor.operationAtCursor() : null;
    if (name === null) {
      this.#cheatSheet.open();
    } else {
      this.#cheatSheet.reveal(name);
    }
  }

  #shortcut(event: KeyboardEvent): void {
    // Con una ventana abierta, el banco de trabajo queda detrás y no responde.
    if (this.#examples.isOpen || this.#programs.isOpen) {
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    let action: (() => void) | null = null;
    if (event.key === 'F9' && !mod && !event.altKey) {
      action = () => {
        this.#editor.toggleBreakpointAtCursor();
      };
    } else if (event.key === 'F10' && !mod && !event.altKey) {
      action = event.shiftKey
        ? () => {
            this.#stepBack();
          }
        : () => {
            this.#step();
          };
    } else if (event.key === 'F2' && !mod && !event.altKey && !event.shiftKey) {
      action = () => {
        this.#toggleCheatSheet();
      };
    } else if (event.key === 'Enter' && mod && !event.shiftKey && !event.altKey) {
      action = () => {
        this.#toggleRun();
      };
    } else if (event.key.toLowerCase() === 's' && mod && !event.shiftKey && !event.altKey) {
      action = () => {
        this.#assemble();
      };
    } else {
      const view = viewForShortcut(event);
      if (view !== null) {
        action = () => {
          this.#views.show(view);
        };
      }
    }
    if (action !== null) {
      event.preventDefault();
      event.stopPropagation();
      action();
    }
  }

  #showSpeed(): void {
    const speed = speedAt(Number(this.#ui.speed.value));
    this.#ui.speedValue.textContent = speed.label;
    this.#ui.speed.setAttribute('aria-valuetext', speed.label);
    this.#runner.setSpeed(speed);
  }

  #sourceChanged(): void {
    // El programa en marcha ya no es el del editor.
    this.#runner.stop();
    this.#resumeAfterInput = false;
    this.#map = null;
    this.#render();
    window.clearTimeout(this.#pendingAssembly);
    this.#pendingAssembly = window.setTimeout(() => {
      this.#assemble();
    }, ASSEMBLE_DELAY_MS);
    window.clearTimeout(this.#pendingDraft);
    this.#pendingDraft = window.setTimeout(() => {
      this.#saveDraft();
    }, DRAFT_DELAY_MS);
  }

  #assemble(): void {
    window.clearTimeout(this.#pendingAssembly);
    this.#runner.stop();
    this.#resumeAfterInput = false;
    this.#breakpointLine = null;
    try {
      const report = this.#machine.assemble(this.#editor.source());
      this.#editor.showReport(report);
      renderAssembly(report, this.#ui.assemblyStatus);
      this.#map = report.ok ? sourceMap(report.listing) : null;
      this.#labels = report.labels;
      if (report.ok) {
        this.#memory.load(this.#machine);
      }
      this.#syncBreakpoints();
    } catch (error: unknown) {
      this.#map = null;
      this.#fail(error);
    }
    this.#render();
  }

  #syncBreakpoints(): void {
    if (this.#map === null) {
      return;
    }
    this.#machine.setBreakpoints(breakpointAddresses(this.#editor.breakpointLines(), this.#map));
  }

  #step(): void {
    this.#act(() => {
      if (this.#machine.step() === 'awaiting_input') {
        this.#ui.consoleInput.focus();
      }
    });
  }

  #stepBack(): void {
    this.#act(() => {
      this.#machine.stepBack();
    });
  }

  #toggleRun(): void {
    if (this.#runner.running) {
      this.#runner.stop();
      this.#resumeAfterInput = false;
      this.#render();
      return;
    }
    if (!this.#ready()) {
      return;
    }
    const snapshot = this.#machine.snapshot();
    if (snapshot.status === 'halted') {
      return;
    }
    if (snapshot.status === 'awaiting_input') {
      this.#resumeAfterInput = true;
      this.#ui.consoleInput.focus();
      this.#render();
      return;
    }
    this.#breakpointLine = null;
    this.#runner.start();
    this.#render();
  }

  #stopped(stop: Exclude<RunStop, { reason: 'budget' }>): void {
    if (stop.reason === 'breakpoint') {
      this.#breakpointLine = this.#map?.lineOfAddress.get(stop.pc) ?? null;
    } else if (stop.reason === 'awaiting_input') {
      this.#resumeAfterInput = true;
      this.#ui.consoleInput.focus();
    }
    this.#render();
  }

  #giveInput(give: () => void): void {
    if (!this.#ready()) {
      return;
    }
    // `#act` olvida la reanudación pendiente: se guarda antes.
    const resume = this.#resumeAfterInput;
    this.#act(give);
    if (resume && this.#machine.snapshot().status === 'ready') {
      this.#runner.start();
      this.#render();
    }
  }

  // Un paso suelto: para la ejecución continua, hace la operación y repinta.
  #act(operation: () => void): void {
    if (!this.#ready()) {
      return;
    }
    this.#runner.stop();
    this.#resumeAfterInput = false;
    this.#breakpointLine = null;
    try {
      operation();
    } catch (error: unknown) {
      this.#fail(error);
      return;
    }
    this.#render();
  }

  #ready(): boolean {
    return this.#map !== null;
  }

  #fail(error: unknown): void {
    this.#runner.stop();
    this.#ui.runStatus.dataset.state = 'error';
    this.#ui.runStatus.textContent = `error del simulador: ${describeError(error)}`;
    console.error('rvscope:', error);
  }

  #render(): void {
    const ui = this.#ui;
    const ready = this.#ready();
    const running = this.#runner.running;
    ui.run.textContent = running ? 'Pausa' : 'Ejecutar';
    ui.run.setAttribute('aria-pressed', String(running));
    if (!ready) {
      for (const button of [ui.reset, ui.stepBack, ui.step, ui.run]) {
        button.disabled = true;
      }
      ui.consoleInput.disabled = true;
      ui.consoleClose.disabled = true;
      ui.runStatus.dataset.state = 'idle';
      ui.runStatus.textContent = 'sin programa ensamblado';
      this.#editor.showLocation(null);
      this.#registers.render(null);
      this.#memory.clear();
      this.#renderDatapath(null);
      this.#cache.render(null);
      this.#devices.render(null, null);
      return;
    }
    let snapshot: Snapshot;
    try {
      snapshot = this.#machine.snapshot();
    } catch (error: unknown) {
      this.#fail(error);
      return;
    }
    const halted = snapshot.status === 'halted';
    ui.reset.disabled = false;
    ui.stepBack.disabled = !snapshot.can_step_back;
    ui.step.disabled = halted;
    ui.run.disabled = halted && !running;
    const acceptsInput = !halted && !snapshot.input_closed;
    ui.consoleInput.disabled = !acceptsInput;
    ui.consoleClose.disabled = !acceptsInput;
    ui.consoleForm.dataset.awaiting = String(snapshot.status === 'awaiting_input');

    ui.runStatus.dataset.state =
      snapshot.halt?.kind === 'fault' ? 'error' : running ? 'running' : 'idle';
    ui.runStatus.textContent = describeRun(snapshot, running, this.#breakpointLine);

    this.#registers.render(snapshot);
    this.#renderDatapath(snapshot);
    this.#cache.render(() => this.#machine.caches());
    this.#devices.render(snapshot, () => this.#machine.display());
    this.#memory.render(snapshot, {
      labels: this.#labels,
      registers: this.#core.registers,
      values: snapshot.registers,
      xlen: xlenOf(snapshot.isa),
    });
    if (snapshot.output !== this.#lastOutput) {
      ui.consoleOutput.textContent = snapshot.output;
      ui.consoleOutput.scrollTop = ui.consoleOutput.scrollHeight;
      this.#lastOutput = snapshot.output;
    }
    if (this.#map !== null) {
      this.#editor.showLocation(executionLocation(snapshot, this.#map));
    }
  }
}

function setupTheme(): void {
  const root = document.documentElement;
  radioGroup(
    element('#theme', HTMLFieldSetElement),
    'theme',
    THEME_CHOICES,
    readTheme(storage),
    (choice) => {
      applyTheme(root, choice);
      storeTheme(storage, choice);
    },
  );
}

async function boot(): Promise<void> {
  setupTheme();
  const status = element('#core-status', HTMLElement);
  try {
    const core = await loadCore();
    status.textContent = `núcleo ${core.version}`;
    status.dataset.state = 'ready';
    const workbench = new Workbench(core);
    window.addEventListener('pagehide', () => {
      workbench.flushDraft();
    });
    // Pegar otro enlace en la misma pestaña solo cambia el fragmento: no recarga la página.
    window.addEventListener('hashchange', () => {
      workbench.openSharedLink(window.location.hash).catch((error: unknown) => {
        console.error('rvscope: no se pudo abrir el enlace', describeError(error));
      });
    });
    workbench.openSharedLink(window.location.hash).catch((error: unknown) => {
      console.error('rvscope: no se pudo abrir el enlace', describeError(error));
    });
    element('.skip-link', HTMLAnchorElement).addEventListener('click', (event) => {
      event.preventDefault();
      workbench.focusEditor();
    });
  } catch (error: unknown) {
    status.textContent = 'no se pudo cargar el núcleo';
    status.dataset.state = 'error';
    console.error('rvscope:', describeError(error));
  }
}

void boot();
