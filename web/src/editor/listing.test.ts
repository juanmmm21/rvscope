import { describe, expect, it } from 'vitest';
import type { ListingLine } from '../core';
import { listingRows } from './listing';

function line(
  address: number,
  word: number,
  source: number,
  text: string,
  pseudo: string | null = null,
): ListingLine {
  return { address, word, size: 4, line: source, text, expansion: null, pseudo };
}

describe('listing beside the source', () => {
  it('groups the instructions of a pseudo-instruction in its line', () => {
    const rows = listingRows([
      line(0, 0x000185b7, 3, 'lui a1, 0x18', 'li'),
      line(4, 0x6a058593, 3, 'addi a1, a1, 1696', 'li'),
      line(8, 0x00000073, 5, 'ecall'),
    ]);
    expect([...rows.keys()]).toEqual([3, 5]);
    expect(rows.get(3)).toEqual({
      address: '0x00000000',
      code: '000185b7 6a058593',
      text: 'lui a1, 0x18; addi a1, a1, 1696',
      detail: '0x00000000  000185b7  lui a1, 0x18\n0x00000004  6a058593  addi a1, a1, 1696 (de li)',
    });
    expect(rows.get(5)?.code).toBe('00000073');
  });

  it('shows a compressed instruction as a half word with its expansion in the detail', () => {
    const rows = listingRows([
      { ...line(0, 0x4515, 2, 'c.li a0, 5'), size: 2, expansion: 'addi a0, zero, 5' },
      line(2, 0x00150593, 3, 'addi a1, a0, 1'),
    ]);
    expect(rows.get(2)).toEqual({
      address: '0x00000000',
      code: '4515',
      text: 'c.li a0, 5',
      detail: '0x00000000      4515  c.li a0, 5  = addi a0, zero, 5',
    });
    expect(rows.get(3)?.code).toBe('00150593');
  });

  it('summarises the words of a long expansion so the instruction keeps its room', () => {
    const rows = listingRows([
      line(0, 0x123452b7, 4, 'lui t0, 0x12345', 'li'),
      line(4, 0x6782829b, 4, 'addiw t0, t0, 1656', 'li'),
      line(8, 0x00c29293, 4, 'slli t0, t0, 12', 'li'),
      line(12, 0x9ab28293, 4, 'addi t0, t0, -1622', 'li'),
      line(16, 0x00c29293, 4, 'slli t0, t0, 12', 'li'),
    ]);
    const row = rows.get(4);
    expect(row?.code).toBe('123452b7 +4');
    expect(row?.text).toBe(
      'lui t0, 0x12345; addiw t0, t0, 1656; slli t0, t0, 12; addi t0, t0, -1622; slli t0, t0, 12',
    );
    expect(row?.detail.split('\n')).toHaveLength(5);
    expect(row?.detail).toContain('0x00000010  00c29293  slli t0, t0, 12 (de li)');
  });
});
