import { describe, expect, test } from 'vitest';
import { createCipheriv } from 'node:crypto';
import { decryptField, generateSu } from '../src/fields.ts';

// Construct test vectors from AES and uint32 arithmetic, without calling production decoding.
const KEY1 = Buffer.from('b8363c9b77daed4b9abb9f2f6df5f1d5cb64975d5d3bcee8827f2f42235f9229', 'hex');
const KEY2 = Buffer.from('6fc6e3436a53b6310dc09a475494ac774e7afb21b9e58fc8e58b5660e48e2498', 'hex');

function encodeBlock(bytes: Buffer): string {
  let result = '';
  for (let offset = 0; offset < 16; offset += 4) {
    let number = bytes.readUInt32LE(offset);
    for (let digit = 0; digit < 5; digit++) {
      const remainder = number % 93;
      result += remainder === 30 ? '~' : String.fromCharCode(remainder + 33);
      number = Math.floor(number / 93);
    }
  }
  return result;
}

function encryptBlock(algorithm: string, key: Buffer, plaintext: Buffer, iv: Buffer | null = null): Buffer {
  const cipher = createCipheriv(algorithm, key, iv);
  cipher.setAutoPadding(false);
  return Buffer.concat([cipher.update(plaintext), cipher.final()]);
}

const mode1Message = 'ABCDEFGHIJKLMNOPqrstuvwxyz🔒';
const mode1Bytes = Buffer.alloc(32);
Buffer.from(mode1Message).copy(mode1Bytes);
const overrides = [[30, 0, 92, 17], [7, 30, 1, 80]];
const encoded1 = overrides.map((values, index) => {
  const key = Buffer.from(KEY1);
  [11, 17, 23, 29].forEach((position, i) => { key[position] = values[i]; });
  const ciphertext = encryptBlock('aes-256-ecb', key, mode1Bytes.subarray(index * 16, index * 16 + 16));
  return encodeBlock(ciphertext) + values.map((value) => value === 30 ? '~' : String.fromCharCode(value + 33)).join('');
}).join('');

const mode2Message = 'admin-password🔒-double-block';
const mode2Bytes = Buffer.alloc(Math.ceil(Buffer.byteLength(mode2Message) / 16) * 16);
Buffer.from(mode2Message).copy(mode2Bytes);
// Each little-endian word yields a predictable base93 digit (&, ", <, ~).
const iv = Buffer.alloc(16);
[5, 1, 27, 30].forEach((value, index) => { iv.writeUInt32LE(value, index * 4); });
const mode2Ciphertext = encryptBlock('aes-256-cbc', KEY2, mode2Bytes, iv);
const encoded2 = Array.from({ length: mode2Ciphertext.length / 16 }, (_, index) =>
  encodeBlock(mode2Ciphertext.subarray(index * 16, index * 16 + 16))).join('') + encodeBlock(iv);

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/'/g, '&apos;');
}

describe('encrypted XML fields', () => {
  test('mode $1 decrypts two independently keyed ECB blocks with a ~ override and UTF-8', () => {
    expect(decryptField(`$1${encoded1}$`)).toBe(mode1Message);
  });

  test('mode $2 decrypts CBC ciphertext using its last base93 block as IV', () => {
    expect(decryptField(`$2${encoded2}$`)).toBe(mode2Message);
  });

  test('decodes pasted XML attributes and numeric HTML references before base93', () => {
    const escaped = escapeXml(encoded2).replace('&quot;', '&#x22;').replace('&lt;', '&#60;');
    expect(escaped).toContain('&amp;');
    expect(escaped).toContain('&#x22;');
    expect(escaped).toContain('&#60;');
    expect(decryptField(`\n $2${escaped}$ \n`)).toBe(mode2Message);
  });

  test('rejects malformed framing, missing blocks, non-base93 and overflowing uint32 words', () => {
    expect(() => decryptField(`$3${encoded1}$`)).toThrow(/start with \$1 or \$2/);
    expect(() => decryptField(`$1${encoded1}`)).toThrow(/end with \$/);
    expect(() => decryptField('$1$')).toThrow(/24-character/);
    expect(() => decryptField(`$1${encoded1.slice(0, -1)}$`)).toThrow(/24-character/);
    expect(() => decryptField(`$2${encodeBlock(iv)}$`)).toThrow(/ciphertext and IV/);
    expect(() => decryptField(`$2${encoded2.slice(0, -1)}$`)).toThrow(/20-character/);
    expect(() => decryptField(`$1é${encoded1.slice(1)}$`)).toThrow(/base93 character/);
    expect(() => decryptField(`$2}}}}}${encoded2.slice(5)}$`)).toThrow(/exceeds 32 bits/);
  });

  test('rejects decrypted bytes that cannot represent valid UTF-8', () => {
    const bad = Buffer.alloc(16);
    bad[0] = 0xff;
    const cipher = encryptBlock('aes-256-cbc', KEY2, bad, iv);
    expect(() => decryptField(`$2${encodeBlock(cipher)}${encodeBlock(iv)}$`)).toThrow(/UTF-8/);
  });
});

describe('superuser challenge', () => {
  test('matches independently calculated MD5 response and remaps question mark to greater-than', () => {
    expect(generateSu('ABCdef12')).toBe('O_^foeWK');
    expect(generateSu('00000007')).toBe('0,l.8>$s');
  });

  test('requires exactly eight ASCII bytes, not eight UTF-8 characters or truncated Unicode', () => {
    expect(() => generateSu('1234567')).toThrow(/8 ASCII bytes/);
    expect(() => generateSu('123456789')).toThrow(/8 ASCII bytes/);
    expect(() => generateSu('1234567é')).toThrow(/ASCII bytes/);
    expect(() => generateSu('123456😀')).toThrow(/ASCII bytes/);
  });
});
