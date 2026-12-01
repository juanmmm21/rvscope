import init, {
  Simulator,
  cacheOptions,
  cheatSheet,
  deviceMap,
  isas,
  models,
  registers,
  version,
  vocabulary,
} from './wasm/pkg/rv_wasm.js';

// Formas de lo que serializa `crates/rv-wasm/src/session.rs`. Se escriben a mano: si cambia un
// `Serialize` de allí, cambia aquí. `None` llega como `null`.
//
// Los valores de la máquina (registros, `pc`, direcciones del programa, datos y cables) llegan
// como `bigint` en las dos bases: un `number` no guarda 64 bits y la web nunca redondea uno
// (ADR 0007, punto 9). En RV32 traen 32 bits con ceros arriba. Las direcciones físicas del mapa
// (listado, etiquetas, memoria, caché) y los contadores siguen siendo `number`.

export interface AsmError {
  readonly line: number;
  readonly column: number;
  readonly length: number;
  readonly message: string;
}

export interface ListingLine {
  readonly address: number;
  // En una comprimida, la media palabra.
  readonly word: number;
  // Bytes: 2 una comprimida y 4 el resto.
  readonly size: 2 | 4;
  readonly line: number;
  // Tal como se escribió: en una comprimida, la forma comprimida.
  readonly text: string;
  // Instrucción de 32 bits a la que equivale una comprimida (ADR 0007).
  readonly expansion: string | null;
  readonly pseudo: string | null;
}

export interface Label {
  readonly name: string;
  readonly address: number;
}

export interface AssembleReport {
  readonly ok: boolean;
  readonly errors: readonly AsmError[];
  readonly listing: readonly ListingLine[];
  readonly labels: readonly Label[];
}

// Una ISA que se puede elegir (`IsaInfo`, ADR 0007).
export interface IsaInfo {
  readonly id: string;
  readonly label: string;
  readonly title: string;
  readonly compressed: boolean;
}

export interface ModelInfo {
  readonly id: string;
  // Nombre largo y el corto del selector.
  readonly title: string;
  readonly label: string;
  readonly equivalent: boolean;
  readonly forwarding: boolean;
  readonly pipelined: boolean;
  readonly lanes: number;
}

export interface RegisterInfo {
  readonly index: number;
  readonly name: string;
  readonly abi: string;
  readonly role: string;
  readonly saver: 'none' | 'caller' | 'callee';
}

export interface Vocabulary {
  readonly instructions: readonly string[];
  readonly pseudo_instructions: readonly string[];
  readonly directives: readonly string[];
  readonly registers: readonly string[];
  // Sin el `%`.
  readonly modifiers: readonly string[];
}

// Chuleta de instrucciones (`crates/rv-wasm/src/cheatsheet.rs`).
export type InstructionGroupId =
  | 'arithmetic'
  | 'logical'
  | 'shift'
  | 'compare'
  | 'upper'
  | 'load'
  | 'store'
  | 'branch'
  | 'jump'
  | 'multiply'
  | 'divide'
  | 'system'
  | 'rv64';

// Base más pequeña que tiene una instrucción o pseudoinstrucción.
export type BaseId = 'rv32' | 'rv64';

// Bases en que existe una comprimida: `c.jal` solo en RV32; las de doble palabra y las `*w`,
// solo en RV64.
export type CompressedBases = 'both' | 'rv32_only' | 'rv64_only';

export type InstructionFormat = 'R' | 'I' | 'S' | 'B' | 'U' | 'J';

// Campo de bits de una instrucción; `value` es el valor fijo que la identifica (opcode,
// funct3…) o `null` si lo pone el programa.
export interface EncodedField {
  readonly name: string;
  readonly high: number;
  readonly low: number;
  readonly value: number | null;
}

export interface CheatInstruction {
  readonly name: string;
  readonly syntax: string;
  readonly summary: string;
  readonly operation: string;
  readonly format: InstructionFormat;
  readonly extension: 'I' | 'M';
  readonly base: BaseId;
  // Del bit 31 al 0, sin huecos.
  readonly fields: readonly EncodedField[];
  // Campos en RV64 si cambian (`slli`, `srli` y `srai`, con `shamt` de 6 bits).
  readonly rv64_fields: readonly EncodedField[] | null;
  readonly example: string;
  readonly example_word: number | null;
}

export type CompressedFormat = 'CR' | 'CI' | 'CSS' | 'CIW' | 'CL' | 'CS' | 'CA' | 'CB' | 'CJ';

// Una comprimida de la extensión C: en vez de la operación, la instrucción de 32 bits a la que
// equivale y lo que el ensamblador exige a sus operandos.
export interface CheatCompressed {
  readonly name: string;
  readonly syntax: string;
  readonly summary: string;
  readonly expansion: string;
  readonly format: CompressedFormat;
  readonly bases: CompressedBases;
  // Restricciones y campos en su base: RV32 salvo las que solo existen en RV64.
  readonly constraints: readonly string[];
  // Del bit 15 al 0, sin huecos.
  readonly fields: readonly EncodedField[];
  // En RV64, si cambian: el bit 12 de los desplazamientos pasa a ser `shamt[5]`.
  readonly rv64_constraints: readonly string[] | null;
  readonly rv64_fields: readonly EncodedField[] | null;
  readonly example: string;
  readonly example_word: number | null;
}

export interface CheatGroup {
  readonly id: InstructionGroupId;
  readonly title: string;
  readonly instructions: readonly CheatInstruction[];
}

export interface PseudoInfo {
  readonly name: string;
  readonly syntax: string;
  readonly expansion: string;
  readonly summary: string;
  readonly example: string;
  readonly base: BaseId;
}

export interface DirectiveInfo {
  readonly name: string;
  readonly syntax: string;
  readonly summary: string;
  readonly example: string;
}

export interface SyscallInfo {
  readonly number: number;
  readonly name: string;
  readonly kind: 'output' | 'input' | 'exit';
  // Vacíos si el servicio no recibe argumentos o no devuelve nada.
  readonly arguments: string;
  readonly result: string;
  readonly description: string;
}

export interface CheatSheet {
  readonly groups: readonly CheatGroup[];
  readonly compressed: readonly CheatCompressed[];
  readonly pseudo_instructions: readonly PseudoInfo[];
  readonly directives: readonly DirectiveInfo[];
  readonly syscalls: readonly SyscallInfo[];
  readonly registers: readonly RegisterInfo[];
}

export type StepOutcome = 'stepped' | 'awaiting_input' | 'halted';

export type RunStop =
  | { readonly reason: 'halted' }
  | { readonly reason: 'awaiting_input' }
  | { readonly reason: 'breakpoint'; readonly pc: number }
  | { readonly reason: 'budget' };

export type Status = 'ready' | 'awaiting_input' | 'halted';

export interface Stats {
  readonly cycles: number;
  readonly retired: number;
  readonly stalls: number;
  readonly flushed: number;
  readonly dual_issues: number;
  readonly cpi: number | null;
}

export interface HaltInfo {
  readonly pc: bigint;
  readonly line: number | null;
  readonly kind: 'exited' | 'breakpoint' | 'fault';
  readonly code: number | null;
  readonly message: string;
}

export type Bypass = 'ExMem' | 'MemWb';

export interface Operand {
  readonly reg: number;
  readonly value: bigint;
  readonly bypass: Bypass | null;
  // Vía de la instrucción que dio el valor adelantado; va con `bypass` (0 si hay una sola vía).
  readonly bypass_lane: number | null;
}

export interface DataAccess {
  readonly kind: 'fetch' | 'load' | 'store';
  readonly address: bigint;
  // `double` (8 bytes) solo en RV64.
  readonly width: 'byte' | 'half' | 'word' | 'double';
  readonly value: bigint;
}

export interface RegisterWrite {
  readonly reg: number;
  readonly value: bigint;
}

export interface Control {
  // La operación es un enum con datos de Rust; la ruta de datos (Fase 5) le dará forma.
  readonly operation: unknown;
  readonly reads_rs1: boolean;
  readonly reads_rs2: boolean;
  readonly alu_source: 'register' | 'immediate' | null;
  readonly mem_read: boolean;
  readonly mem_write: boolean;
  readonly branch: boolean;
  readonly jump: boolean;
  readonly write_source: 'alu' | 'memory' | 'link' | null;
}

export type AluFunction =
  | 'add'
  | 'sub'
  | 'sll'
  | 'slt'
  | 'sltu'
  | 'xor'
  | 'srl'
  | 'sra'
  | 'or'
  | 'and'
  | 'mul'
  | 'mulh'
  | 'mulhsu'
  | 'mulhu'
  | 'div'
  | 'divu'
  | 'rem'
  | 'remu'
  // Las `*w` de RV64: operan con los 32 bits bajos y extienden el signo del resultado.
  | 'addw'
  | 'subw'
  | 'sllw'
  | 'srlw'
  | 'sraw'
  | 'mulw'
  | 'divw'
  | 'divuw'
  | 'remw'
  | 'remuw'
  | 'eq'
  | 'ne'
  | 'lt'
  | 'ge'
  | 'ltu'
  | 'geu';

// Entradas y salida de la ALU; en una comparación (`eq`…`geu`), `out` es 1 si se salta.
export interface AluWires {
  readonly function: AluFunction;
  readonly a_source: 'register' | 'pc' | 'zero';
  readonly b_source: 'register' | 'immediate';
  readonly a: bigint;
  readonly b: bigint;
  readonly out: bigint;
}

// Valores de los cables de la ruta de datos (`rv_core::Wires`); lo que depende de la ejecución
// es `null` hasta que la instrucción pasa por la ALU.
export interface Wires {
  // Lo que suma el sumador de la búsqueda (2 tras una comprimida) y `pc + length`.
  readonly length: 2 | 4;
  readonly fallthrough: bigint;
  readonly immediate: bigint | null;
  readonly alu: AluWires | null;
  readonly target: bigint | null;
  readonly pc_source: 'sequential' | 'target' | 'alu' | null;
}

export interface Slot {
  readonly pc: bigint;
  readonly word: number | null;
  // 2 si `word` es una media palabra (comprimida).
  readonly length: 2 | 4;
  readonly text: string | null;
  // La instrucción de 32 bits que se ejecuta en lugar de una comprimida.
  readonly expansion: string | null;
  readonly line: number | null;
  readonly state: SlotState;
  readonly control: Control | null;
  readonly rs1: Operand | null;
  readonly rs2: Operand | null;
  readonly result: bigint | null;
  readonly next_pc: bigint | null;
  readonly address: bigint | null;
  readonly data_access: DataAccess | null;
  readonly register_write: RegisterWrite | null;
  readonly trap: string | null;
  readonly wires: Wires | null;
}

export type StageId = 'single' | 'if' | 'id' | 'ex' | 'mem' | 'wb';

export type SlotState = 'active' | 'stalled' | 'flushed';

export interface StageSnapshot {
  readonly stage: StageId;
  readonly name: string;
  readonly lanes: readonly (Slot | null)[];
}

export interface Snapshot {
  readonly model: string;
  // Con la que se ensambló el programa cargado.
  readonly isa: string;
  readonly status: Status;
  readonly pc: bigint;
  readonly registers: readonly bigint[];
  readonly changed: readonly number[];
  readonly stats: Stats;
  readonly halt: HaltInfo | null;
  readonly output: string;
  readonly pending_input: number;
  readonly input_closed: boolean;
  readonly can_step_back: boolean;
  readonly cycle: number;
  readonly stages: readonly StageSnapshot[];
  readonly devices: DevicesState;
}

// LEDs e interruptores, un bit por elemento (`rv_core::DevicesState`).
export interface DevicesState {
  readonly leds: number;
  readonly switches: number;
}

// Dónde está cada periférico (`DeviceMap`, ADR 0005).
export interface DeviceMap {
  readonly leds_address: number;
  readonly led_count: number;
  readonly switches_address: number;
  readonly switch_count: number;
  readonly display_address: number;
  readonly display_width: number;
  readonly display_height: number;
}

// Operando que llegó adelantado a EX (`rv_core::TraceBypass`).
export interface TraceBypass {
  readonly reg: number;
  readonly from: Bypass;
  readonly lane: number;
}

// Dónde estaba una instrucción en un ciclo (`rv_core::TraceCell`).
export interface TraceCell {
  readonly cycle: number;
  readonly stage: StageId;
  readonly lane: number;
  readonly state: SlotState;
  // `rs1` y `rs2`; solo en EX y solo si llegaron adelantados.
  readonly bypasses: readonly [TraceBypass | null, TraceBypass | null];
  readonly trap: boolean;
}

// Una instrucción dinámica con sus ciclos consecutivos dentro de la ventana.
export interface TableRow {
  readonly pc: bigint;
  readonly text: string | null;
  readonly line: number | null;
  readonly cells: readonly TraceCell[];
}

// Tabla del pipeline de los últimos ciclos; los dos ciclos son 0 antes del primer paso.
export interface PipelineTable {
  readonly first_cycle: number;
  readonly last_cycle: number;
  readonly rows: readonly TableRow[];
}

export interface Region {
  readonly kind: 'text' | 'data' | 'stack' | 'io';
  readonly base: number;
  readonly end: number;
  readonly permissions: {
    readonly read: boolean;
    readonly write: boolean;
    readonly execute: boolean;
  };
}

export type CacheKind = 'instruction' | 'data';

// Configuración de una caché; `replacement` y `write_policy` son ids de `CacheOptions`.
export interface CacheSettings {
  readonly sets: number;
  readonly ways: number;
  readonly line_bytes: number;
  readonly replacement: string;
  readonly write_policy: string;
  readonly write_allocate: boolean;
}

export interface CacheChoice {
  readonly id: string;
  readonly label: string;
}

export interface CacheOptions {
  readonly max_sets: number;
  readonly max_ways: number;
  readonly min_line_bytes: number;
  readonly max_line_bytes: number;
  readonly replacements: readonly CacheChoice[];
  readonly write_policies: readonly CacheChoice[];
  readonly default: CacheSettings;
}

export interface CacheStats {
  readonly reads: number;
  readonly read_hits: number;
  readonly writes: number;
  readonly write_hits: number;
  readonly evictions: number;
  readonly writebacks: number;
  readonly memory_writes: number;
  readonly uncached: number;
}

export interface HistoryPoint {
  readonly accesses: number;
  readonly hits: number;
}

export interface CacheAccess {
  readonly op: 'read' | 'write';
  readonly address: number;
  readonly tag: number;
  readonly set: number;
  readonly way: number | null;
  readonly hit: boolean;
  readonly eviction: {
    readonly tag: number;
    readonly address: number;
    readonly dirty: boolean;
  } | null;
}

export interface CacheLine {
  readonly valid: boolean;
  readonly dirty: boolean;
  readonly tag: number;
  readonly address: number | null;
  // 0 es la siguiente en irse; `null` con reemplazo aleatorio o vía vacía.
  readonly age: number | null;
}

export interface CacheView {
  readonly settings: CacheSettings;
  readonly size_bytes: number;
  readonly tag_bits: number;
  readonly index_bits: number;
  readonly offset_bits: number;
  readonly stats: CacheStats;
  readonly hit_rate: number | null;
  readonly history: readonly HistoryPoint[];
  readonly sets: readonly (readonly CacheLine[])[];
  readonly recent: readonly CacheAccess[];
}

export interface CachesView {
  readonly instruction: CacheView | null;
  readonly data: CacheView | null;
}

// Envoltorio tipado del `Simulator` del wasm: la web solo habla con el núcleo a través de él.
export class Machine {
  readonly #simulator = new Simulator();

  assemble(source: string): AssembleReport {
    return this.#simulator.assemble(source) as AssembleReport;
  }

  setModel(id: string): void {
    this.#simulator.setModel(id);
  }

  get model(): string {
    return this.#simulator.model();
  }

  // Si el programa cargado es de otra ISA, se descarta hasta volver a ensamblar.
  setIsa(id: string): void {
    this.#simulator.setIsa(id);
  }

  get isa(): string {
    return this.#simulator.isa();
  }

  reset(): void {
    this.#simulator.reset();
  }

  step(): StepOutcome {
    return this.#simulator.step() as StepOutcome;
  }

  stepBack(): boolean {
    return this.#simulator.stepBack();
  }

  run(maxCycles: number): RunStop {
    return this.#simulator.run(maxCycles) as RunStop;
  }

  setBreakpoints(addresses: readonly number[]): void {
    this.#simulator.setBreakpoints(Uint32Array.from(addresses));
  }

  pushInput(text: string): void {
    this.#simulator.pushInput(text);
  }

  closeInput(): void {
    this.#simulator.closeInput();
  }

  regions(): readonly Region[] {
    return this.#simulator.regions() as Region[];
  }

  readMemory(address: number, length: number): Uint8Array {
    return this.#simulator.readMemory(address, length);
  }

  snapshot(): Snapshot {
    return this.#simulator.snapshot() as Snapshot;
  }

  pipelineTable(): PipelineTable {
    return this.#simulator.pipelineTable() as PipelineTable;
  }

  // Cambiar una caché vuelve a empezar el programa cargado; `null` la quita.
  setCache(kind: CacheKind, settings: CacheSettings | null): void {
    this.#simulator.setCache(kind, settings);
  }

  caches(): CachesView {
    return this.#simulator.caches() as CachesView;
  }

  // Se puede sin programa: la sesión los guarda y los aplica al cargarlo.
  setSwitches(switches: number): void {
    this.#simulator.setSwitches(switches);
  }

  // RGBA fila a fila, listo para un `ImageData`.
  display(): Uint8Array {
    return this.#simulator.display();
  }
}

export interface Core {
  readonly version: string;
  readonly models: readonly ModelInfo[];
  readonly isas: readonly IsaInfo[];
  readonly registers: readonly RegisterInfo[];
  readonly vocabulary: Vocabulary;
  readonly cheatSheet: CheatSheet;
  readonly cacheOptions: CacheOptions;
  readonly deviceMap: DeviceMap;
  createMachine(): Machine;
}

// El wasm se inicializa una sola vez; las llamadas posteriores reutilizan la misma promesa.
let ready: Promise<Core> | null = null;

export function loadCore(): Promise<Core> {
  ready ??= init().then(() => ({
    version: version(),
    models: models() as ModelInfo[],
    isas: isas() as IsaInfo[],
    registers: registers() as RegisterInfo[],
    vocabulary: vocabulary() as Vocabulary,
    cheatSheet: cheatSheet() as CheatSheet,
    cacheOptions: cacheOptions() as CacheOptions,
    deviceMap: deviceMap() as DeviceMap,
    createMachine: () => new Machine(),
  }));
  return ready;
}
