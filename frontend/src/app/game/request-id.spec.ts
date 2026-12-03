import { RequestIdCrypto, newRequestId } from './request-id';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Web Crypto without `randomUUID`, as in an insecure context; fills bytes with `fill`. */
function insecureCrypto(fill: (index: number) => number): RequestIdCrypto {
  return {
    getRandomValues: <T extends ArrayBufferView | null>(array: T): T => {
      const bytes = array as unknown as Uint8Array;
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = fill(i);
      }
      return array;
    },
  };
}

describe('newRequestId', () => {
  it('uses crypto.randomUUID when the context has it', () => {
    const source: RequestIdCrypto = {
      randomUUID: () => '11111111-2222-4333-8444-555555555555',
      getRandomValues: () => {
        throw new Error('not expected');
      },
    };

    expect(newRequestId(source)).toBe('11111111-2222-4333-8444-555555555555');
  });

  it('builds a v4 UUID from getRandomValues without randomUUID', () => {
    expect(newRequestId(insecureCrypto(() => 0xff))).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    expect(newRequestId(insecureCrypto(() => 0x00))).toBe('00000000-0000-4000-8000-000000000000');
    expect(newRequestId(insecureCrypto((i) => i * 17))).toBe(
      '00112233-4455-4677-8899-aabbccddeeff',
    );
  });

  it('gives distinct, well-formed ids from real random values', () => {
    const source = insecureCrypto(() => Math.floor(Math.random() * 256));

    const ids = Array.from({ length: 50 }, () => newRequestId(source));

    for (const id of ids) {
      expect(id).toMatch(UUID_V4);
    }
    expect(new Set(ids).size).toBe(50);
  });

  it('works with the platform crypto', () => {
    expect(newRequestId()).toMatch(UUID_V4);
  });
});
