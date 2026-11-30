import { describe, expect, it } from 'vitest';
import type { Control, RegisterInfo, Slot, Snapshot, Wires } from '../core';
import { splitSignals } from './svg';
import { describeCycle } from './panel';
import { WIRE_IDS, singleCycleSlot, singleCycleState, type WireId } from './single';

const REGISTERS: RegisterInfo[] = [
  'zero',
  'ra',
  'sp',
  'gp',
  'tp',
  't0',
  't1',
  't2',
  's0',
  's1',
].map((abi, index) => ({ index, name: `x${String(index)}`, abi, role: '', saver: 'none' }));
REGISTERS.push(
  ...['a0', 'a1'].map((abi, offset) => ({
    index: 10 + offset,
    name: `x${String(10 + offset)}`,
    abi,
    role: '',
    saver: 'none' as const,
  })),
);

const NO_CONTROL: Control = {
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

function slot(overrides: Partial<Slot>): Slot {
  return {
    pc: 0x40n,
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
    next_pc: 0x44n,
    address: null,
    data_access: null,
    register_write: null,
    trap: null,
    wires: null,
    ...overrides,
  };
}

function wires(overrides: Partial<Wires>): Wires {
  return {
    length: 4,
    fallthrough: 0x44n,
    immediate: null,
    alu: null,
    target: null,
    pc_source: 'sequential',
    ...overrides,
  };
}

function active(state: ReturnType<typeof singleCycleState>): WireId[] {
  return WIRE_IDS.filter((id) => state.wires[id].active);
}

const ADDI_CONTROL: Control = {
  ...NO_CONTROL,
  reads_rs1: true,
  alu_source: 'immediate',
  write_source: 'alu',
};

const ADDI = slot({
  text: 'addi a0, a1, -1',
  control: ADDI_CONTROL,
  rs1: { reg: 11, value: 5n, bypass: null, bypass_lane: null },
  result: 4n,
  register_write: { reg: 10, value: 4n },
  wires: wires({
    immediate: 0xffffffffn,
    alu: { function: 'add', a_source: 'register', b_source: 'immediate', a: 5n, b: -1n, out: 4n },
  }),
});

describe('singleCycleState', () => {
  it('una comprimida suma 2 y enseña su media palabra y su expansión', () => {
    const state = singleCycleState(
      {
        ...ADDI,
        word: 0x15fd,
        length: 2,
        text: 'c.addi a1, -1',
        expansion: 'addi a1, a1, -1',
        next_pc: 0x42n,
        wires: { ...(ADDI.wires as Wires), length: 2, fallthrough: 0x42n },
      },
      REGISTERS,
      32,
    );
    expect([state.length, state.word, state.text, state.expansion]).toEqual([
      2,
      0x15fd,
      'c.addi a1, -1',
      'addi a1, a1, -1',
    ]);
    expect(state.wires.fallthrough.value).toBe(0x42n);
    expect(singleCycleState(ADDI, REGISTERS, 32)).toMatchObject({ length: 4, expansion: null });
    expect(singleCycleState(null, REGISTERS, 32)).toMatchObject({ length: 4, expansion: null });
  });

  it('enciende solo el camino de una operación con inmediato', () => {
    const state = singleCycleState(ADDI, REGISTERS, 32);
    expect(active(state)).toEqual([
      'next_pc',
      'pc',
      'fallthrough',
      'instruction',
      'rs1_index',
      'rd_index',
      'rs1',
      'immediate',
      'alu_a',
      'alu_b',
      'alu_to_write_back',
      'write_back',
    ]);
    expect(state.muxes).toEqual({ pc: 0, alu_a: 0, alu_b: 1, write_back: 0 });
    expect(state.registers).toEqual({ rs1: 'a1', rs2: null, rd: 'a0' });
    expect(state.wires.write_back.value).toBe(4n);
    expect(state.wires.immediate.value).toBe(0xffffffffn);
    expect(state.alu).toEqual({ label: 'ADD', out: 4n });
    expect(state.signals).toEqual(['ALU add', 'B ← inmediato', 'rd ← ALU']);
    expect(state.written).toBe(4n);
  });

  it('un almacenamiento lleva rs2 a la memoria, no a la ALU', () => {
    const state = singleCycleState(
      slot({
        text: 'sw ra, 4(sp)',
        control: {
          ...NO_CONTROL,
          reads_rs1: true,
          reads_rs2: true,
          alu_source: 'immediate',
          mem_write: true,
        },
        rs1: { reg: 2, value: 0x7ffffff0n, bypass: null, bypass_lane: null },
        rs2: { reg: 1, value: 0x10n, bypass: null, bypass_lane: null },
        address: 0x7ffffff4n,
        data_access: { kind: 'store', address: 0x7ffffff4n, width: 'word', value: 0x10n },
        wires: wires({
          immediate: 4n,
          alu: {
            function: 'add',
            a_source: 'register',
            b_source: 'immediate',
            a: 0x7ffffff0n,
            b: 4n,
            out: 0x7ffffff4n,
          },
        }),
      }),
      REGISTERS,
      32,
    );
    expect(state.wires.rs2.active).toBe(false);
    expect(state.wires.store_data).toEqual({ active: true, value: 0x10n });
    expect(state.wires.address.active).toBe(true);
    expect(state.wires.write_back.active).toBe(false);
    expect(state.muxes.write_back).toBeNull();
    expect(state.memory).toEqual({ kind: 'store', address: 0x7ffffff4n, value: 0x10n });
    expect(state.registers).toEqual({ rs1: 'sp', rs2: 'ra', rd: null });
  });

  it('un salto tomado elige el sumador de saltos y la ALU compara', () => {
    const state = singleCycleState(
      slot({
        text: 'bge t0, a0, 0x44',
        control: { ...NO_CONTROL, reads_rs1: true, reads_rs2: true, branch: true },
        rs1: { reg: 5, value: 7n, bypass: null, bypass_lane: null },
        rs2: { reg: 10, value: 6n, bypass: null, bypass_lane: null },
        next_pc: 0x80n,
        wires: wires({
          immediate: 0x40n,
          alu: {
            function: 'ge',
            a_source: 'register',
            b_source: 'register',
            a: 7n,
            b: 6n,
            out: 1n,
          },
          target: 0x80n,
          pc_source: 'target',
        }),
      }),
      REGISTERS,
      32,
    );
    expect(state.muxes.pc).toBe(1);
    expect(state.wires.target).toEqual({ active: true, value: 0x80n });
    expect(state.wires.immediate.active).toBe(false);
    expect(state.wires.immediate_to_target).toEqual({ active: true, value: 0x40n });
    expect(state.wires.pc_to_target.active).toBe(true);
    expect(state.wires.rs2.active).toBe(true);
    expect(state.alu).toEqual({ label: '≥', out: 1n });
    expect(state.signals).toEqual(['ALU ≥', 'salto condicional']);
  });

  it('jal y jalr escriben pc + 4 y eligen su siguiente pc', () => {
    const jal = singleCycleState(
      slot({
        text: 'jal ra, 0x80',
        control: { ...NO_CONTROL, jump: true, write_source: 'link' },
        next_pc: 0x80n,
        register_write: { reg: 1, value: 0x44n },
        wires: wires({ immediate: 0x40n, target: 0x80n, pc_source: 'target' }),
      }),
      REGISTERS,
      32,
    );
    expect(jal.muxes).toEqual({ pc: 1, alu_a: null, alu_b: null, write_back: 2 });
    expect(jal.wires.link.active).toBe(true);
    expect(jal.alu).toBeNull();
    const jalr = singleCycleState(
      slot({
        text: 'jalr zero, 0(ra)',
        control: { ...NO_CONTROL, reads_rs1: true, alu_source: 'immediate', jump: true },
        rs1: { reg: 1, value: 0x44n, bypass: null, bypass_lane: null },
        next_pc: 0x44n,
        wires: wires({
          immediate: 0n,
          alu: {
            function: 'add',
            a_source: 'register',
            b_source: 'immediate',
            a: 0x44n,
            b: 0n,
            out: 0x44n,
          },
          pc_source: 'alu',
        }),
      }),
      REGISTERS,
      32,
    );
    expect(jalr.muxes.pc).toBe(2);
    expect(jalr.wires.alu_to_pc.active).toBe(true);
    expect(jalr.wires.write_back.active).toBe(false);
  });

  it('lui y auipc eligen el primer operando de la ALU', () => {
    const control: Control = { ...NO_CONTROL, alu_source: 'immediate', write_source: 'alu' };
    const lui = singleCycleState(
      slot({
        control,
        register_write: { reg: 10, value: 0x2000n },
        wires: wires({
          immediate: 0x2000n,
          alu: {
            function: 'add',
            a_source: 'zero',
            b_source: 'immediate',
            a: 0n,
            b: 0x2000n,
            out: 0x2000n,
          },
        }),
      }),
      REGISTERS,
      32,
    );
    expect(lui.muxes.alu_a).toBe(2);
    expect(lui.wires.zero.active).toBe(true);
    const auipc = singleCycleState(
      slot({
        control,
        register_write: { reg: 10, value: 0x1040n },
        wires: wires({
          immediate: 0x1000n,
          alu: {
            function: 'add',
            a_source: 'pc',
            b_source: 'immediate',
            a: 0x40n,
            b: 0x1000n,
            out: 0x1040n,
          },
        }),
      }),
      REGISTERS,
      32,
    );
    expect(auipc.muxes.alu_a).toBe(1);
    expect(auipc.wires.pc_to_alu.active).toBe(true);
  });

  it('una carga trae el dato de memoria al registro', () => {
    const state = singleCycleState(
      slot({
        control: {
          ...NO_CONTROL,
          reads_rs1: true,
          alu_source: 'immediate',
          mem_read: true,
          write_source: 'memory',
        },
        rs1: { reg: 2, value: 0x100n, bypass: null, bypass_lane: null },
        data_access: { kind: 'load', address: 0x100n, width: 'word', value: 6n },
        register_write: { reg: 6, value: 6n },
        wires: wires({
          immediate: 0n,
          alu: {
            function: 'add',
            a_source: 'register',
            b_source: 'immediate',
            a: 0x100n,
            b: 0n,
            out: 0x100n,
          },
        }),
      }),
      REGISTERS,
      32,
    );
    expect(state.muxes.write_back).toBe(1);
    expect(state.wires.memory_read.active).toBe(true);
    expect(state.wires.alu_to_write_back.active).toBe(false);
    expect(state.signals).toContain('lee memoria');
    expect(state.signals).toContain('rd ← memoria');
  });

  it('escribir en x0 no enciende la escritura', () => {
    const state = singleCycleState(
      { ...ADDI, control: { ...ADDI_CONTROL, write_source: null }, register_write: null },
      REGISTERS,
      32,
    );
    expect(state.wires.write_back.active).toBe(false);
    expect(state.registers.rd).toBeNull();
    expect(state.written).toBeNull();
  });

  it('sin instrucción, o sin decodificar, todo queda apagado', () => {
    const empty = singleCycleState(null, REGISTERS, 32);
    expect(active(empty)).toEqual([]);
    expect(empty.decoded).toBe(false);
    const fault = singleCycleState(
      slot({ word: null, text: null, next_pc: null, trap: 'búsqueda fuera del código' }),
      REGISTERS,
      32,
    );
    expect(active(fault)).toEqual([]);
    expect(fault.trap).toBe('búsqueda fuera del código');
    expect(fault.pc).toBe(0x40n);
  });
});

describe('singleCycleSlot', () => {
  const base = { stages: [] } as unknown as Snapshot;
  it('solo da hueco en el procesador de un ciclo', () => {
    expect(singleCycleSlot(base)).toBeNull();
    const single = {
      stages: [{ stage: 'single', name: 'CPU', lanes: [ADDI] }],
    } as unknown as Snapshot;
    expect(singleCycleSlot(single)).toBe(ADDI);
    const piped = { stages: [{ stage: 'if', name: 'IF', lanes: [ADDI] }] } as unknown as Snapshot;
    expect(singleCycleSlot(piped)).toBeNull();
  });
});

describe('textos', () => {
  it('reparte las señales en dos líneas sin pasarse', () => {
    expect(splitSignals(['ALU add', 'B ← inmediato', 'lee memoria', 'rd ← memoria'])).toEqual([
      'ALU add · B ← inmediato',
      'lee memoria · rd ← memoria',
    ]);
    expect(splitSignals([])).toEqual(['', '']);
  });

  it('describe el ciclo con palabras', () => {
    expect(describeCycle(singleCycleState(null, REGISTERS, 32))).toBe(
      'Todavía no se ha ejecutado ninguna instrucción.',
    );
    expect(describeCycle(singleCycleState(ADDI, REGISTERS, 32))).toBe(
      'Último ciclo: addi a0, a1, -1 · ALU add · B ← inmediato · rd ← ALU · a0 = 4.',
    );
  });
});
