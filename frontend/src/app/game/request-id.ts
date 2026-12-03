/** The part of Web Crypto a request id needs (a spec passes one without `randomUUID`). */
export type RequestIdCrypto = Pick<Crypto, 'getRandomValues'> & {
  randomUUID?: () => string;
};

/**
 * A random v4 UUID for a move's `requestId`. `crypto.randomUUID` exists only in secure contexts
 * (https, localhost), so over plain http on another host the id is built from
 * `crypto.getRandomValues`, which every context has.
 */
export function newRequestId(source: RequestIdCrypto = crypto): string {
  if (typeof source.randomUUID === 'function') {
    return source.randomUUID();
  }
  const bytes = source.getRandomValues(new Uint8Array(16));
  // RFC 9562: version 4 in the high nibble of byte 6, variant 10xx in the high bits of byte 8.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}
