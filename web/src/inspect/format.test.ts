import { describe, expect, it } from 'vitest';
import {
  VALUE_FORMATS,
  asciiChar,
  formatValue,
  hexByte,
  hexValue,
  isValueFormat,
  xlenOf,
} from './format';

describe('formatValue', () => {
  it('enseña hexadecimal con ocho cifras en RV32', () => {
    expect(formatValue(0x2d0n, 'hex', 32)).toBe('0x000002d0');
    expect(formatValue(0xffffffffn, 'hex', 32)).toBe('0xffffffff');
    expect(formatValue(-1n, 'hex', 32)).toBe('0xffffffff');
  });

  it('distingue con signo y sin signo', () => {
    expect(formatValue(0xfffffffcn, 'signed', 32)).toBe('-4');
    expect(formatValue(0xfffffffcn, 'unsigned', 32)).toBe('4294967292');
    expect(formatValue(0x80000000n, 'signed', 32)).toBe('-2147483648');
    expect(formatValue(0x7fffffffn, 'signed', 32)).toBe('2147483647');
    expect(formatValue(-1n, 'unsigned', 32)).toBe('4294967295');
  });

  it('lee ASCII en orden de memoria y marca lo no imprimible', () => {
    // "hola" cargado con lw.
    expect(formatValue(0x616c6f68n, 'ascii', 32)).toBe('hola');
    expect(formatValue(0x41n, 'ascii', 32)).toBe('A···');
    expect(formatValue(0x7f0a2000n, 'ascii', 32)).toBe('· ··');
  });

  it('en RV64 enseña los 64 bits sin redondear', () => {
    expect(formatValue(0xffffffff_ffff0000n, 'hex', 64)).toBe('0xffffffffffff0000');
    expect(formatValue(0x2d0n, 'hex', 64)).toBe('0x00000000000002d0');
    expect(formatValue(0xffffffff_ffffffffn, 'signed', 64)).toBe('-1');
    expect(formatValue(0xffffffff_ffffffffn, 'unsigned', 64)).toBe('18446744073709551615');
    // 2^53 + 1 no cabe en un `number`.
    expect(formatValue(0x20000000000001n, 'unsigned', 64)).toBe('9007199254740993');
    expect(formatValue(0x8000000000000000n, 'signed', 64)).toBe('-9223372036854775808');
    // "rvscope!" cargado con ld.
    expect(formatValue(0x2165706f63737672n, 'ascii', 64)).toBe('rvscope!');
  });
});

describe('xlenOf', () => {
  it('saca el ancho de la base de la ISA', () => {
    expect(xlenOf('rv32im')).toBe(32);
    expect(xlenOf('rv32imc')).toBe(32);
    expect(xlenOf('rv64im')).toBe(64);
    expect(xlenOf('rv64imc')).toBe(64);
    expect(xlenOf(undefined)).toBe(32);
  });

  it('hexValue tiene siempre las cifras del ancho', () => {
    expect(hexValue(0n, 32)).toBe('0x00000000');
    expect(hexValue(0n, 64)).toBe('0x0000000000000000');
    expect(hexValue(0x1_0000_0000n, 32)).toBe('0x00000000');
  });
});

describe('ayudantes', () => {
  it('dan bytes con dos cifras y caracteres imprimibles', () => {
    expect(hexByte(0x0a)).toBe('0a');
    expect(hexByte(0x1ff)).toBe('ff');
    expect(asciiChar(0x7e)).toBe('~');
    expect(asciiChar(0x80)).toBe('·');
  });

  it('reconocen solo los formatos que existen', () => {
    expect(VALUE_FORMATS.map((option) => option.id)).toEqual([
      'hex',
      'signed',
      'unsigned',
      'ascii',
    ]);
    expect(isValueFormat('signed')).toBe(true);
    expect(isValueFormat('octal')).toBe(false);
  });
});
