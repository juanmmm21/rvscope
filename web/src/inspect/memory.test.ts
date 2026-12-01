import { describe, expect, it } from 'vitest';
import type { DataAccess, Region, RegisterInfo, Slot, Snapshot, StageSnapshot } from '../core';
import {
  PAGE_BYTES,
  addressText,
  clampPage,
  lastDataAccesses,
  memoryRows,
  pageFor,
  parseAddress,
  physicalAddress,
  programAddress,
  regionAt,
  unitsFor,
  type AddressContext,
} from './memory';

function region(kind: Region['kind'], base: number, end: number): Region {
  return { kind, base, end, permissions: { read: true, write: kind !== 'text', execute: false } };
}

const regions = [
  region('text', 0, 0x40),
  region('data', 0x10000000, 0x20000000),
  region('stack', 0x70000000, 0x80000000),
  region('io', 0xffff0000, 2 ** 32),
];

function slot(access: DataAccess | null, state: Slot['state'] = 'active'): Slot {
  return {
    pc: 0n,
    word: 0x13,
    text: 'nop',
    length: 4,
    expansion: null,
    line: 1,
    state,
    control: null,
    rs1: null,
    rs2: null,
    result: null,
    next_pc: null,
    address: null,
    data_access: access,
    register_write: null,
    trap: null,
    wires: null,
  };
}

function snapshot(stages: StageSnapshot[]): Snapshot {
  return {
    model: 'single',
    isa: 'rv32im',
    status: 'ready',
    pc: 0n,
    registers: [],
    changed: [],
    stats: { cycles: 0, retired: 0, stalls: 0, flushed: 0, dual_issues: 0, cpi: null },
    halt: null,
    output: '',
    pending_input: 0,
    input_closed: false,
    can_step_back: false,
    cycle: 0,
    stages,
    devices: { leds: 0, switches: 0 },
  };
}

const store: DataAccess = { kind: 'store', address: 0x7fffffecn, width: 'word', value: 6n };
const loadByte: DataAccess = { kind: 'load', address: 0x10000003n, width: 'byte', value: 0n };

describe('lastDataAccesses', () => {
  it('toma el acceso de la única etapa del de un ciclo', () => {
    const view = snapshot([{ stage: 'single', name: 'Ciclo', lanes: [slot(store)] }]);
    expect(lastDataAccesses(view)).toEqual([{ kind: 'store', address: 0x7fffffec, size: 4 }]);
  });

  it('en los segmentados solo mira MEM, no WB, y no cuenta lo vaciado', () => {
    const view = snapshot([
      { stage: 'ex', name: 'EX', lanes: [slot(null)] },
      { stage: 'mem', name: 'MEM', lanes: [slot(loadByte), slot(store, 'flushed')] },
      { stage: 'wb', name: 'WB', lanes: [slot(store), null] },
    ]);
    expect(lastDataAccesses(view)).toEqual([{ kind: 'load', address: 0x10000003, size: 1 }]);
  });

  it('ignora la búsqueda de instrucciones y las burbujas', () => {
    const fetch: DataAccess = { kind: 'fetch', address: 0n, width: 'word', value: 0x13n };
    const view = snapshot([{ stage: 'mem', name: 'MEM', lanes: [slot(fetch), null] }]);
    expect(lastDataAccesses(view)).toEqual([]);
  });

  it('en RV64 marca la dirección física y los 8 bytes de una doble palabra', () => {
    const leds: DataAccess = {
      kind: 'store',
      address: 0xffffffff_ffff0000n,
      width: 'double',
      value: 0xffffffff_ffffffffn,
    };
    const view = snapshot([{ stage: 'single', name: 'Ciclo', lanes: [slot(leds)] }]);
    expect(lastDataAccesses(view)).toEqual([{ kind: 'store', address: 0xffff0000, size: 8 }]);
  });
});

describe('physicalAddress', () => {
  it('se queda con los 32 bits bajos, sin redondear', () => {
    expect(physicalAddress(0x10000000n)).toBe(0x10000000);
    expect(physicalAddress(0xffffffff_ffff0010n)).toBe(0xffff0010);
    expect(physicalAddress(0xffffffff_7ffffff0n)).toBe(0x7ffffff0);
  });
});

describe('programAddress', () => {
  it('en RV32 es la misma dirección', () => {
    expect(programAddress(0xffff0000, 32)).toBe(0xffff0000n);
    expect(addressText(0xffff0000, 32)).toBe('0xffff0000');
  });

  it('en RV64 extiende el signo, como la ve el programa', () => {
    expect(programAddress(0xffff0000, 64)).toBe(0xffffffff_ffff0000n);
    expect(programAddress(0x7ffffff0, 64)).toBe(0x7ffffff0n);
    expect(addressText(0xffff0010, 64)).toBe('0xffffffffffff0010');
    expect(addressText(0x10000000, 64)).toBe('0x0000000010000000');
  });

  it('las dobles palabras solo se ofrecen en RV64', () => {
    expect(unitsFor(32)).toEqual(['word', 'byte']);
    expect(unitsFor(64)).toEqual(['double', 'word', 'byte']);
  });
});

describe('páginas', () => {
  it('encuentra el segmento de una dirección', () => {
    expect(regionAt(0x10000004, regions)?.kind).toBe('data');
    expect(regionAt(0xfffffffc, regions)?.kind).toBe('io');
    expect(regionAt(0x40, regions)).toBeNull();
  });

  it('no se sale del segmento si cabe en él', () => {
    // La cima de la pila: la página acaba justo en el final del segmento.
    expect(pageFor(0x7ffffff0, regions[2] ?? null)).toBe(0x80000000 - PAGE_BYTES);
    // Más abajo, la fila de sp queda arriba.
    expect(pageFor(0x7ffffe28, regions[2] ?? null)).toBe(0x7ffffe20);
    // Un texto más corto que una página empieza en su base.
    expect(pageFor(0x30, regions[0] ?? null)).toBe(0);
    expect(pageFor(0x10000123, regions[1] ?? null)).toBe(0x10000120);
  });

  it('se queda dentro de los 32 bits', () => {
    expect(pageFor(0xfffffff8, null)).toBe(2 ** 32 - PAGE_BYTES);
    expect(clampPage(-16)).toBe(0);
    expect(clampPage(0x1234567)).toBe(0x1234560);
  });
});

describe('memoryRows', () => {
  const bytes = new Uint8Array(32);
  bytes.set([0x06, 0x00, 0x00, 0x00, 0x68, 0x6f, 0x6c, 0x61], 0);

  it('parte en palabras little-endian con su ASCII', () => {
    const rows = memoryRows(bytes, 0x10000000, 'word', {
      accesses: [],
      target: null,
      sp: null,
      xlen: 32,
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]?.addressText).toBe('0x10000000');
    expect(rows[0]?.cells.map((cell) => cell.text)).toEqual([
      '0x00000006',
      '0x616c6f68',
      '0x00000000',
      '0x00000000',
    ]);
    expect(rows[0]?.ascii).toBe('····hola········');
    expect(rows[1]?.address).toBe(0x10000010);
  });

  it('en RV64 parte en dobles palabras y rotula las direcciones con 16 cifras', () => {
    const wide = new Uint8Array(16);
    wide.set([0xef, 0xcd, 0xab, 0x89, 0x67, 0x45, 0x23, 0xf1], 8);
    const rows = memoryRows(wide, 0xffff0000, 'double', {
      accesses: [{ kind: 'store', address: 0xffff0008, size: 8 }],
      target: null,
      sp: null,
      xlen: 64,
    });
    expect(rows[0]?.addressText).toBe('0xffffffffffff0000');
    expect(rows[0]?.cells.map((cell) => cell.text)).toEqual([
      '0x0000000000000000',
      '0xf123456789abcdef',
    ]);
    expect(rows[0]?.cells.map((cell) => cell.access)).toEqual([null, 'store']);
  });

  it('en bytes da dieciséis celdas por fila', () => {
    const rows = memoryRows(bytes, 0, 'byte', { accesses: [], target: null, sp: null, xlen: 32 });
    expect(rows[0]?.cells).toHaveLength(16);
    expect(rows[0]?.cells[4]?.text).toBe('68');
  });

  it('marca accesos, destino y sp en la celda que los contiene', () => {
    const marks = {
      accesses: [
        { kind: 'load', address: 0x10000003, size: 1 },
        { kind: 'store', address: 0x10000014, size: 4 },
      ] as const,
      target: 0x10000009,
      sp: 0x1000001c,
      xlen: 32,
    } as const;
    const words = memoryRows(bytes, 0x10000000, 'word', marks).flatMap((row) => row.cells);
    expect(words.filter((cell) => cell.access !== null).map((cell) => cell.address)).toEqual([
      0x10000000, 0x10000014,
    ]);
    expect(words.find((cell) => cell.target)?.address).toBe(0x10000008);
    expect(words.find((cell) => cell.sp)?.address).toBe(0x1000001c);
    const single = memoryRows(bytes, 0x10000000, 'byte', marks).flatMap((row) => row.cells);
    expect(single.filter((cell) => cell.access === 'store')).toHaveLength(4);
    expect(single.filter((cell) => cell.access === 'load').map((cell) => cell.address)).toEqual([
      0x10000003,
    ]);
  });
});

describe('parseAddress', () => {
  const registers: RegisterInfo[] = [
    { index: 2, name: 'x2', abi: 'sp', role: 'pila', saver: 'callee' },
    { index: 8, name: 'x8', abi: 's0', role: 'marco', saver: 'callee' },
  ];
  const values: bigint[] = [];
  values[2] = 0x7ffffff0n;
  values[8] = 0x10n;
  const context: AddressContext = {
    labels: [{ name: 'n', address: 0x10000000 }],
    registers,
    values,
    xlen: 32,
  };

  function address(text: string): number | string {
    const parsed = parseAddress(text, context);
    return parsed.ok ? parsed.address : parsed.message;
  }

  it('lee números en hex, binario y decimal', () => {
    expect(address('0x10000000')).toBe(0x10000000);
    expect(address('0xFFFF_0000')).toBe(0xffff0000);
    expect(address('0b1000')).toBe(8);
    expect(address(' 256 ')).toBe(256);
  });

  it('resuelve etiquetas y registros, con desplazamientos', () => {
    expect(address('n')).toBe(0x10000000);
    expect(address('n+4')).toBe(0x10000004);
    expect(address('sp - 8')).toBe(0x7fffffe8);
    expect(address('SP')).toBe(0x7ffffff0);
    expect(address('x2')).toBe(0x7ffffff0);
    expect(address('fp + n')).toBe(0x10000010);
  });

  it('da la vuelta en 32 bits', () => {
    expect(address('0 - 4')).toBe(0xfffffffc);
    expect(address('0xffffffff + 1')).toBe(0);
  });

  it('explica lo que no entiende', () => {
    expect(address('')).toBe('escribe una dirección, una etiqueta o un registro');
    expect(address('bucle')).toBe('no hay ninguna etiqueta ni registro «bucle»');
    expect(address('n 4')).toBe('falta un + o un - entre dos términos');
    expect(address('n +')).toBe('la expresión termina en un operador');
    expect(address('n + + 4')).toBe('sobra «+»');
    expect(address('n * 2')).toBe('no entiendo «* 2»');
    expect(address('0x100000000')).toBe('0x100000000 no cabe en 32 bits');
  });
});

describe('parseAddress en RV64', () => {
  const registers: RegisterInfo[] = [
    { index: 2, name: 'x2', abi: 'sp', role: 'pila', saver: 'callee' },
    { index: 5, name: 'x5', abi: 't0', role: 'temporal', saver: 'caller' },
  ];
  const values: bigint[] = [];
  values[2] = 0x7ffffff0n;
  values[5] = 0xffffffff_ffff0000n;
  const context: AddressContext = {
    labels: [{ name: 'n', address: 0x10000000 }],
    registers,
    values,
    xlen: 64,
  };

  function address(text: string): number | string {
    const parsed = parseAddress(text, context);
    return parsed.ok ? parsed.address : parsed.message;
  }

  it('lleva a la E/S con la dirección que usa el programa', () => {
    expect(address('0xffff_ffff_ffff_0000')).toBe(0xffff0000);
    expect(address('t0 + 4')).toBe(0xffff0004);
    expect(address('0 - 4')).toBe(0xfffffffc);
  });

  it('etiquetas y registros como en RV32', () => {
    expect(address('n + 8')).toBe(0x10000008);
    expect(address('sp - 16')).toBe(0x7fffffe0);
  });

  it('rechaza lo que no tiene memoria detrás', () => {
    expect(address('0xffff0000')).toBe(
      '0x00000000ffff0000 no tiene memoria detrás: en RV64 los 32 bits altos repiten el bit 31',
    );
    expect(address('0x1_0000_0000')).toBe(
      '0x0000000100000000 no tiene memoria detrás: en RV64 los 32 bits altos repiten el bit 31',
    );
    expect(address('0x1_0000_0000_0000_0000')).toBe('0x1_0000_0000_0000_0000 no cabe en 64 bits');
  });
});
