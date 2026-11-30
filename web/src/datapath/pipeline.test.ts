import { describe, expect, it } from 'vitest';
import type {
  Control,
  ModelInfo,
  RegisterInfo,
  Slot,
  Snapshot,
  StageSnapshot,
  Wires,
} from '../core';
import { datapathKind } from './panel';
import {
  PIPELINE_WIRE_IDS,
  describePipeline,
  pipelineState,
  type PipelineStage,
  type PipelineWireId,
} from './pipeline';

const REGISTERS: RegisterInfo[] = ['zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1']
  .concat(['a0', 'a1'])
  .map((abi, index) => ({ index, name: `x${String(index)}`, abi, role: '', saver: 'none' }));

const NONE: Control = {
  operation: null,
  reads_rs1: false,
  reads_rs2: false,
  alu_source: null,
  mem_read: false,
  mem_write: false,
  branch: false,
  jump: false,
  write_source: null,
};

const LOAD: Control = {
  ...NONE,
  reads_rs1: true,
  alu_source: 'immediate',
  mem_read: true,
  write_source: 'memory',
};
const STORE: Control = { ...NONE, reads_rs1: true, reads_rs2: true, mem_write: true };
const ADDI: Control = { ...NONE, reads_rs1: true, alu_source: 'immediate', write_source: 'alu' };
const AUIPC: Control = { ...NONE, alu_source: 'immediate', write_source: 'alu' };
const JALR: Control = {
  ...NONE,
  reads_rs1: true,
  alu_source: 'immediate',
  jump: true,
  write_source: 'link',
};
const BRANCH: Control = { ...NONE, reads_rs1: true, reads_rs2: true, branch: true };

function slot(overrides: Partial<Slot>): Slot {
  return {
    pc: 0x0n,
    word: 0x13,
    text: 'nop',
    length: 4,
    expansion: null,
    line: 1,
    state: 'active',
    control: null,
    rs1: null,
    rs2: null,
    result: null,
    next_pc: null,
    address: null,
    data_access: null,
    register_write: null,
    trap: null,
    wires: null,
    ...overrides,
  };
}

function wires(pc: number, overrides: Partial<Wires> = {}): Wires {
  return {
    length: 4,
    fallthrough: BigInt(pc + 4),
    immediate: null,
    alu: null,
    target: null,
    pc_source: null,
    ...overrides,
  };
}

function snapshot(slots: Partial<Record<PipelineStage, Slot | null>>, cycle = 6): Snapshot {
  const stages: StageSnapshot[] = (['if', 'id', 'ex', 'mem', 'wb'] as const)
    .filter((stage) => stage in slots)
    .map((stage) => ({ stage, name: stage.toUpperCase(), lanes: [slots[stage] ?? null] }));
  return {
    model: '5-etapas-forwarding',
    isa: 'rv32im',
    status: 'ready',
    pc: 0n,
    registers: [],
    changed: [],
    stats: { cycles: cycle, retired: 0, stalls: 0, flushed: 0, dual_issues: 0, cpi: null },
    halt: null,
    output: '',
    pending_input: 0,
    input_closed: false,
    can_step_back: true,
    cycle,
    stages,
    devices: { leds: 0, switches: 0 },
  };
}

function active(state: ReturnType<typeof pipelineState>): PipelineWireId[] {
  return PIPELINE_WIRE_IDS.filter((id) => state.wires[id].active);
}

// Ciclo 6 del factorial con forwarding: `jalr` salta desde EX con `ra` adelantado de EX/MEM, IF e
// ID se vacían y WB escribe en a0 lo que leyó `lw`.
const REDIRECT = snapshot({
  if: slot({ pc: 0x0cn, text: 'ecall', state: 'flushed', wires: wires(0x0c) }),
  id: slot({
    pc: 0x08n,
    text: 'addi a7, zero, 10',
    state: 'flushed',
    control: ADDI,
    rs1: { reg: 0, value: 0n, bypass: null, bypass_lane: null },
    wires: wires(0x08, { immediate: 10n }),
  }),
  ex: slot({
    pc: 0x14n,
    text: 'jalr ra, 16(ra)',
    control: JALR,
    rs1: { reg: 1, value: 8n, bypass: 'ExMem', bypass_lane: 0 },
    result: 0x18n,
    next_pc: 0x18n,
    wires: wires(0x14, {
      immediate: 16n,
      alu: {
        function: 'add',
        a_source: 'register',
        b_source: 'immediate',
        a: 8n,
        b: 16n,
        out: 24n,
      },
      pc_source: 'alu',
    }),
  }),
  mem: slot({
    pc: 0x10n,
    text: 'auipc ra, 0x0',
    control: AUIPC,
    result: 8n,
    next_pc: 0x14n,
    wires: wires(0x10, { immediate: 0n }),
  }),
  wb: slot({
    pc: 0x04n,
    text: 'lw a0, 0(a0)',
    control: LOAD,
    rs1: { reg: 10, value: 0x10000000n, bypass: null, bypass_lane: null },
    result: 6n,
    next_pc: 0x08n,
    data_access: { kind: 'load', address: 0x10000000n, width: 'word', value: 6n },
    register_write: { reg: 10, value: 6n },
    wires: wires(0x04, { immediate: 0n }),
  }),
});

describe('pipelineState', () => {
  it('antes del primer ciclo no enciende nada', () => {
    const state = pipelineState(snapshot({ if: null, id: null }, 0), REGISTERS);
    expect(active(state)).toEqual([]);
    expect(state.stages.map((card) => card.condition)).toEqual([
      'empty',
      'empty',
      'empty',
      'empty',
      'empty',
    ]);
    expect(describePipeline(state)).toBe('Todavía no se ha ejecutado ningún ciclo.');
    expect(describePipeline(pipelineState(null, REGISTERS))).toBe(
      'Todavía no se ha ejecutado ningún ciclo.',
    );
  });

  it('un salto en EX lleva su destino al PC y apaga lo vaciado', () => {
    const state = pipelineState(REDIRECT, REGISTERS);
    expect(state.stages.map((card) => card.condition)).toEqual([
      'flushed',
      'flushed',
      'active',
      'active',
      'active',
    ]);
    expect(state.muxes.pc).toBe(2);
    expect(state.wires.next_pc).toEqual({ active: true, value: 0x18n });
    expect(state.wires.ex_alu_to_pc).toEqual({ active: true, value: 0x18n });
    expect(state.wires.if_sequential.active).toBe(false);
    for (const id of ['if_pc', 'if_instruction', 'id_instruction', 'id_rs1'] as const) {
      expect(state.wires[id].active).toBe(false);
    }
    // El destino de `jalr` sale de la ALU pero no sigue hacia MEM; sí el enlace pc + 4.
    expect(state.wires.ex_alu_out.active).toBe(false);
    expect(state.wires.ex_fallthrough.active).toBe(true);
    expect(state.wires.ex_rd.active).toBe(true);
    // Adelantado desde EX/MEM: el cable de ID/EX no se usa.
    expect(state.muxes.forward_a).toBe(1);
    expect(state.wires.forward_mem_a.active).toBe(true);
    expect(state.wires.ex_rs1.active).toBe(false);
    expect(state.wires.ex_operand_a).toEqual({ active: true, value: 8n });
    expect(state.muxes.forward_b).toBeNull();
    expect(state.muxes.alu_b).toBe(1);
    expect(state.wires.ex_immediate).toEqual({ active: true, value: 16n });
    expect(state.bypasses).toEqual({ a: { from: 'ExMem', lane: 0 }, b: null });
    // MEM: auipc solo lleva su resultado hacia WB.
    expect(state.wires.mem_alu_result).toEqual({ active: true, value: 8n });
    expect(state.wires.mem_address.active).toBe(false);
    expect(state.memory).toBeNull();
    // WB: lo leído de memoria va a a0.
    expect(state.muxes.write_back).toBe(2);
    expect(state.wires.wb_memory.active).toBe(true);
    expect(state.wires.wb_write_back).toEqual({ active: true, value: 6n });
    expect(state.registers.rd).toBe('a0');
    expect(state.written).toBe(6n);
    expect(state.alu).toEqual({ label: 'ADD', out: 24n });
  });

  it('con una comprimida en IF el sumador suma 2', () => {
    const state = pipelineState(
      snapshot({
        if: slot({
          pc: 0x0an,
          word: 0x4515,
          length: 2,
          text: 'c.li a0, 5',
          expansion: 'addi a0, zero, 5',
          wires: wires(0x0a, { length: 2, fallthrough: 0x0cn }),
        }),
        id: null,
      }),
      REGISTERS,
    );
    expect([state.length, state.word, state.expansion]).toEqual([2, 0x4515, 'addi a0, zero, 5']);
    expect(state.wires.if_fallthrough).toEqual({ active: true, value: 0x0cn });
    expect(state.wires.next_pc).toEqual({ active: true, value: 0x0cn });
    expect(pipelineState(null, REGISTERS)).toMatchObject({ length: 4, expansion: null });
  });

  it('cuenta el ciclo con palabras', () => {
    expect(describePipeline(pipelineState(REDIRECT, REGISTERS))).toBe(
      'Último ciclo: IF ecall (vaciada) · ID addi a7, zero, 10 (vaciada) · EX jalr ra, 16(ra)' +
        ' · MEM auipc ra, 0x0 · WB lw a0, 0(a0); operando A adelantado desde EX/MEM; a0 = 6.',
    );
  });

  it('sin salto, el PC sigue con pc + 4 de la búsqueda', () => {
    const state = pipelineState(
      snapshot({
        if: slot({ pc: 0x2cn, text: 'bge t0, a0, 0x44', wires: wires(0x2c) }),
        id: slot({
          pc: 0x28n,
          text: 'addi t0, zero, 1',
          control: ADDI,
          rs1: { reg: 0, value: 0n, bypass: null, bypass_lane: null },
          wires: wires(0x28, { immediate: 1n }),
        }),
        ex: slot({
          pc: 0x24n,
          text: 'sw a0, 0(sp)',
          control: STORE,
          rs1: { reg: 2, value: 0x7fffffe8n, bypass: 'MemWb', bypass_lane: 0 },
          rs2: { reg: 10, value: 6n, bypass: null, bypass_lane: null },
          next_pc: 0x28n,
          wires: wires(0x24, {
            immediate: 0n,
            alu: {
              function: 'add',
              a_source: 'register',
              b_source: 'immediate',
              a: 0x7fffffe8n,
              b: 0n,
              out: 0x7fffffe8n,
            },
            pc_source: 'sequential',
          }),
        }),
        mem: slot({
          pc: 0x20n,
          text: 'sw ra, 4(sp)',
          control: STORE,
          data_access: { kind: 'store', address: 0x7fffffecn, width: 'word', value: 0x18n },
          wires: wires(0x20, { immediate: 4n }),
        }),
        wb: null,
      }),
      REGISTERS,
    );
    expect(state.muxes.pc).toBe(0);
    expect(state.wires.if_sequential.active).toBe(true);
    expect(state.wires.next_pc).toEqual({ active: true, value: 0x30n });
    expect(state.pc).toBe(0x2cn);
    // ID lee rs1 = zero y genera el inmediato.
    expect(state.registers.rs1).toBe('zero');
    expect(state.wires.id_immediate).toEqual({ active: true, value: 1n });
    expect(state.signals).toEqual(['rd ← ALU']);
    // EX: la dirección usa sp adelantado de MEM/WB y el dato a guardar viene de ID/EX.
    expect(state.muxes.forward_a).toBe(2);
    expect(state.muxes.forward_b).toBe(0);
    expect(state.wires.forward_wb_a.active).toBe(true);
    expect(state.wires.ex_rs2).toEqual({ active: true, value: 6n });
    expect(state.wires.ex_operand_b.active).toBe(false);
    expect(state.wires.ex_store_data).toEqual({ active: true, value: 6n });
    expect(state.wires.ex_alu_out).toEqual({ active: true, value: 0x7fffffe8n });
    // MEM escribe y WB está vacía.
    expect(state.memory).toEqual({ kind: 'store', address: 0x7fffffecn, value: 0x18n });
    expect(state.wires.mem_store_data).toEqual({ active: true, value: 0x18n });
    expect(state.wires.mem_read.active).toBe(false);
    expect(state.stages[4]?.condition).toBe('bubble');
    expect(state.muxes.write_back).toBeNull();
    expect(describePipeline(state)).toContain('WB burbuja; operando A adelantado desde MEM/WB.');
  });

  it('con ID retenida, el PC no se escribe', () => {
    const state = pipelineState(
      snapshot({
        if: slot({ pc: 0x08n, text: 'auipc ra, 0x0', state: 'stalled', wires: wires(0x08) }),
        id: slot({
          pc: 0x04n,
          text: 'lw a0, 0(a0)',
          state: 'stalled',
          control: LOAD,
          rs1: { reg: 10, value: 0n, bypass: null, bypass_lane: null },
          wires: wires(0x04, { immediate: 0n }),
        }),
        ex: null,
        mem: null,
        wb: null,
      }),
      REGISTERS,
    );
    expect(state.muxes.pc).toBeNull();
    expect(state.wires.next_pc.active).toBe(false);
    // Lo retenido sigue en sus etapas: IF busca otra vez y ID vuelve a leer a0.
    expect(state.wires.if_pc.active).toBe(true);
    expect(state.wires.id_rs1).toEqual({ active: true, value: 0n });
    expect(state.stages.map((card) => card.condition)).toEqual([
      'stalled',
      'stalled',
      'bubble',
      'bubble',
      'bubble',
    ]);
    expect(describePipeline(state)).toBe(
      'Último ciclo: IF auipc ra, 0x0 (retenida) · ID lw a0, 0(a0) (retenida) · EX burbuja' +
        ' · MEM burbuja · WB burbuja.',
    );
  });

  it('un salto condicional no tomado compara en la ALU y deja el destino sin usar', () => {
    const state = pipelineState(
      snapshot({
        ex: slot({
          pc: 0x2cn,
          text: 'bge t0, a0, 0x44',
          control: BRANCH,
          rs1: { reg: 5, value: 1n, bypass: 'ExMem', bypass_lane: 0 },
          rs2: { reg: 10, value: 6n, bypass: null, bypass_lane: null },
          next_pc: 0x30n,
          wires: wires(0x2c, {
            immediate: 0x1cn,
            alu: {
              function: 'ge',
              a_source: 'register',
              b_source: 'register',
              a: 1n,
              b: 6n,
              out: 0n,
            },
            target: 0x48n,
            pc_source: 'sequential',
          }),
        }),
      }),
      REGISTERS,
    );
    expect(state.wires.ex_target).toEqual({ active: true, value: 0x48n });
    expect(state.wires.ex_immediate_to_target.active).toBe(true);
    expect(state.wires.ex_immediate.active).toBe(false);
    expect(state.wires.ex_operand_b.active).toBe(true);
    expect(state.wires.ex_alu_out.active).toBe(false);
    expect(state.alu).toEqual({ label: '≥', out: 0n });
    // No hay IF que dé pc + 4 en esta instantánea recortada: el PC no se escribe.
    expect(state.muxes.pc).toBeNull();
  });

  it('parado, solo queda WB', () => {
    const state = pipelineState(
      snapshot({
        wb: slot({
          pc: 0x0cn,
          text: 'ecall',
          control: NONE,
          trap: 'el programa terminó con código 0',
          wires: wires(0x0c),
        }),
      }),
      REGISTERS,
    );
    expect(state.stages.map((card) => card.condition)).toEqual([
      'empty',
      'empty',
      'empty',
      'empty',
      'active',
    ]);
    expect(active(state)).toEqual([]);
    expect(describePipeline(state)).toBe(
      'Último ciclo: WB ecall; el programa terminó con código 0.',
    );
  });
});

// Doble emisión: IF busca un par, la joven de ID espera a la siguiente vuelta (lee lo que
// escribe la antigua) y en EX el `add` de la vía 0 toma `a1` de la joven del par de delante y
// `a0` de la antigua.
function dualSnapshot(
  slots: Partial<Record<PipelineStage, readonly [Slot | null, Slot | null]>>,
): Snapshot {
  const base = snapshot({});
  return {
    ...base,
    model: '2-vias',
    isa: 'rv32im',
    stages: (['if', 'id', 'ex', 'mem', 'wb'] as const).map((stage) => ({
      stage,
      name: stage.toUpperCase(),
      lanes: [...(slots[stage] ?? [null, null])],
    })),
  };
}

const ADD: Control = { ...NONE, reads_rs1: true, reads_rs2: true, write_source: 'alu' };

const PAIRS = dualSnapshot({
  if: [
    slot({ pc: 0x18n, text: 'nop', wires: wires(0x18) }),
    slot({ pc: 0x1cn, text: 'nop', wires: wires(0x1c) }),
  ],
  id: [
    slot({ pc: 0x10n, text: 'addi a0, a2, 1', control: ADDI, wires: wires(0x10) }),
    slot({
      pc: 0x14n,
      text: 'addi a1, a0, 1',
      control: ADDI,
      state: 'stalled',
      wires: wires(0x14),
    }),
  ],
  ex: [
    slot({
      pc: 0x08n,
      text: 'add a2, a1, a0',
      control: ADD,
      rs1: { reg: 11, value: 2n, bypass: 'ExMem', bypass_lane: 1 },
      rs2: { reg: 10, value: 1n, bypass: 'ExMem', bypass_lane: 0 },
      result: 3n,
      next_pc: 0x0cn,
      wires: wires(0x08, {
        alu: { function: 'add', a_source: 'register', b_source: 'register', a: 2n, b: 1n, out: 3n },
        pc_source: 'sequential',
      }),
    }),
    null,
  ],
});

describe('pipelineState con dos vías', () => {
  const [old, young] = [0, 1].map((lane) => pipelineState(PAIRS, REGISTERS, lane)) as [
    ReturnType<typeof pipelineState>,
    ReturnType<typeof pipelineState>,
  ];

  it('cada vía enseña lo suyo', () => {
    expect([old.lane, old.lanes, young.lane, young.lanes]).toEqual([0, 2, 1, 2]);
    expect(old.stages.map((card) => card.condition)).toEqual([
      'active',
      'active',
      'active',
      'bubble',
      'bubble',
    ]);
    expect(young.stages.map((card) => card.condition)).toEqual([
      'active',
      'stalled',
      'bubble',
      'bubble',
      'bubble',
    ]);
    expect([old.pc, young.pc]).toEqual([0x18n, 0x1cn]);
  });

  it('el PC lo escribe solo la vía de la última instrucción buscada', () => {
    expect(old.muxes.pc).toBeNull();
    expect(old.wires.next_pc.active).toBe(false);
    expect(old.wires.if_fallthrough).toEqual({ active: true, value: 0x1cn });
    expect(young.muxes.pc).toBe(0);
    expect(young.wires.next_pc).toEqual({ active: true, value: 0x20n });
  });

  it('lo adelantado desde la otra vía no enciende los cables de esta', () => {
    expect(old.bypasses).toEqual({
      a: { from: 'ExMem', lane: 1 },
      b: { from: 'ExMem', lane: 0 },
    });
    expect(old.muxes.forward_a).toBe(1);
    expect(old.muxes.forward_b).toBe(1);
    expect(old.wires.forward_mem_a.active).toBe(false);
    expect(old.wires.forward_mem_b.active).toBe(true);
    expect(old.wires.ex_operand_a).toEqual({ active: true, value: 2n });
    expect(young.muxes.forward_a).toBeNull();
  });

  it('cuenta cada vía con palabras', () => {
    expect(describePipeline(old, young)).toBe(
      'Último ciclo: Vía 0: IF nop · ID addi a0, a2, 1 · EX add a2, a1, a0 · MEM burbuja · ' +
        'WB burbuja; operando A adelantado desde EX/MEM de la vía 1; operando B adelantado ' +
        'desde EX/MEM de la vía 0. Vía 1: IF nop · ID addi a1, a0, 1 (retenida) · EX burbuja · ' +
        'MEM burbuja · WB burbuja.',
    );
  });

  it('un salto de la vía joven escribe el PC desde ella', () => {
    const branch = dualSnapshot({
      if: [
        slot({ pc: 0x10n, state: 'flushed', wires: wires(0x10) }),
        slot({ pc: 0x14n, state: 'flushed', wires: wires(0x14) }),
      ],
      ex: [
        slot({ pc: 0x00n, text: 'addi a0, a0, 1', control: ADDI, wires: wires(0x00) }),
        slot({
          pc: 0x04n,
          text: 'beq zero, zero, 0x40',
          control: BRANCH,
          next_pc: 0x40n,
          wires: wires(0x04, { target: 0x40n, immediate: 0x3cn, pc_source: 'target' }),
        }),
      ],
    });
    const lanes = [0, 1].map((lane) => pipelineState(branch, REGISTERS, lane));
    expect(lanes.map((state) => state.muxes.pc)).toEqual([null, 1]);
    expect(lanes[1]?.wires.next_pc).toEqual({ active: true, value: 0x40n });
  });
});

describe('datapathKind', () => {
  const model = (pipelined: boolean, lanes: number): ModelInfo => ({
    id: 'x',
    title: 'x',
    label: 'x',
    equivalent: true,
    forwarding: false,
    pipelined,
    lanes,
  });

  it('elige el diagrama por la forma del modelo', () => {
    expect(datapathKind(model(false, 1))).toBe('single');
    expect(datapathKind(model(true, 1))).toBe('pipeline');
    expect(datapathKind(model(true, 2))).toBe('pipeline');
  });
});
