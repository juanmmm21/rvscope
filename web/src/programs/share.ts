// Enlaces que llevan el programa dentro: el código va comprimido en el fragmento (`#code=...`),
// que el navegador nunca manda al servidor. Así se comparte sin backend y sin que el código
// salga del enlace.

export const SHARE_KEY = 'code';
// ISA con la que se ensambla (ADR 0007). Los enlaces de antes no la llevan: eran de RV32IM.
export const ISA_KEY = 'isa';

// Un enlace ajeno puede traer cualquier cosa: se para de descomprimir pasado este tamaño para
// que un fragmento pequeño no se convierta en cientos de megas.
export const MAX_SHARED_BYTES = 256 * 1024;

export type SharedProgram =
  | { readonly kind: 'none' }
  | { readonly kind: 'ok'; readonly source: string; readonly isa: string | null }
  | { readonly kind: 'error'; readonly message: string };

const FORMAT = 'deflate-raw';

function toBase64Url(bytes: Uint8Array): string {
  // `String.fromCharCode(...bytes)` con un array grande desborda la pila: se hace por trozos.
  const CHUNK = 0x8000;
  let binary = '';
  for (let start = 0; start < bytes.length; start += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) {
    return null;
  }
  const padded = text.replace(/-/g, '+').replace(/_/g, '/');
  try {
    const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch (error: unknown) {
    if (error instanceof DOMException) {
      return null;
    }
    throw error;
  }
}

async function collect(
  stream: ReadableStream<Uint8Array<ArrayBuffer>>,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.length;
      if (total > limit) {
        await reader.cancel();
        throw new RangeError('demasiado grande');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/** Fragmento (sin `#`) que lleva el programa y la ISA con la que se ensambla. */
export async function encodeSharedFragment(source: string, isa: string): Promise<string> {
  const bytes = new TextEncoder().encode(source);
  const compressed = await collect(
    new Blob([bytes]).stream().pipeThrough(new CompressionStream(FORMAT)),
    Number.POSITIVE_INFINITY,
  );
  const params = new URLSearchParams({ [SHARE_KEY]: toBase64Url(compressed), [ISA_KEY]: isa });
  return params.toString();
}

/** Enlace completo: la dirección actual sin su fragmento, más el del programa. */
export async function shareLink(currentUrl: string, source: string, isa: string): Promise<string> {
  const url = new URL(currentUrl);
  url.hash = await encodeSharedFragment(source, isa);
  return url.href;
}

/** Lee el programa de un fragmento (con o sin `#`). Sin `code=` no hay programa; sin `isa=`,
 *  `isa` es `null` (un enlace de antes de poder elegirla). */
export async function decodeSharedFragment(fragment: string): Promise<SharedProgram> {
  const params = new URLSearchParams(fragment.startsWith('#') ? fragment.slice(1) : fragment);
  const encoded = params.get(SHARE_KEY);
  if (encoded === null) {
    return { kind: 'none' };
  }
  const broken: SharedProgram = {
    kind: 'error',
    message: 'El enlace no trae un programa válido: puede que se haya copiado cortado.',
  };
  const bytes = fromBase64Url(encoded);
  if (bytes === null || bytes.length === 0) {
    return broken;
  }
  let raw: Uint8Array;
  try {
    raw = await collect(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream(FORMAT)),
      MAX_SHARED_BYTES,
    );
  } catch (error: unknown) {
    if (error instanceof RangeError) {
      return {
        kind: 'error',
        message: `El programa del enlace pasa de ${String(MAX_SHARED_BYTES / 1024)} KiB y no se abre.`,
      };
    }
    // Datos comprimidos corruptos: el navegador lanza TypeError (Node, también).
    return broken;
  }
  try {
    return {
      kind: 'ok',
      source: new TextDecoder('utf-8', { fatal: true }).decode(raw),
      isa: params.get(ISA_KEY),
    };
  } catch (error: unknown) {
    if (error instanceof TypeError) {
      return broken;
    }
    throw error;
  }
}
