import { describe, expect, it } from 'vitest';
import {
  MAX_SHARED_BYTES,
  SHARE_KEY,
  decodeSharedFragment,
  encodeSharedFragment,
  shareLink,
} from './share';

const program = `# Título: suma\n  li a0, 5   # ñ, €, 🙂\n  ecall\n`;

describe('enlaces con el programa', () => {
  it('ida y vuelta, también con texto no ASCII', async () => {
    const fragment = await encodeSharedFragment(program);
    expect(fragment.startsWith(`${SHARE_KEY}=`)).toBe(true);
    expect(fragment).toMatch(/^code=[A-Za-z0-9_-]+$/);
    expect(await decodeSharedFragment(`#${fragment}`)).toEqual({ kind: 'ok', source: program });
    expect(await decodeSharedFragment(fragment)).toEqual({ kind: 'ok', source: program });
  });

  it('un programa vacío también viaja', async () => {
    const fragment = await encodeSharedFragment('');
    expect(await decodeSharedFragment(fragment)).toEqual({ kind: 'ok', source: '' });
  });

  it('comprime: un programa repetitivo ocupa mucho menos en el enlace', async () => {
    const long = '  addi t0, t0, 1\n'.repeat(500);
    const fragment = await encodeSharedFragment(long);
    expect(fragment.length).toBeLessThan(long.length / 10);
    expect(await decodeSharedFragment(fragment)).toEqual({ kind: 'ok', source: long });
  });

  it('cambia solo el fragmento de la dirección actual', async () => {
    const link = await shareLink('https://example.test/rvscope/?x=1#code=viejo', program);
    const url = new URL(link);
    expect(url.origin + url.pathname + url.search).toBe('https://example.test/rvscope/?x=1');
    expect(await decodeSharedFragment(url.hash)).toEqual({ kind: 'ok', source: program });
  });

  it('sin la clave no hay programa', async () => {
    expect(await decodeSharedFragment('')).toEqual({ kind: 'none' });
    expect(await decodeSharedFragment('#')).toEqual({ kind: 'none' });
    expect(await decodeSharedFragment('#editor')).toEqual({ kind: 'none' });
  });

  it('un enlace roto o cortado es un error, no un fallo', async () => {
    const fragment = await encodeSharedFragment(program);
    for (const bad of ['code=', 'code=%%%', 'code=@@', fragment.slice(0, fragment.length - 6)]) {
      const result = await decodeSharedFragment(bad);
      expect(result.kind).toBe('error');
    }
  });

  it('se niega a descomprimir algo enorme', async () => {
    const huge = 'a'.repeat(MAX_SHARED_BYTES + 1);
    const fragment = await encodeSharedFragment(huge);
    const result = await decodeSharedFragment(fragment);
    expect(result).toEqual({
      kind: 'error',
      message: 'El programa del enlace pasa de 256 KiB y no se abre.',
    });
  });

  it('bytes que no son UTF-8 son un enlace roto', async () => {
    const stream = new Blob([new Uint8Array([0xff, 0xfe, 0xfd])])
      .stream()
      .pipeThrough(new CompressionStream('deflate-raw'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    const encoded = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect((await decodeSharedFragment(`code=${encoded}`)).kind).toBe('error');
  });
});
