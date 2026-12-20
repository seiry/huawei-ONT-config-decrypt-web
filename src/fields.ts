import { cbc, ecb } from '@noble/ciphers/aes.js';
import { md5 } from '@noble/hashes/legacy.js';

const MODE1_KEY = Uint8Array.from([
  0xb8, 0x36, 0x3c, 0x9b, 0x77, 0xda, 0xed, 0x4b,
  0x9a, 0xbb, 0x9f, 0x2f, 0x6d, 0xf5, 0xf1, 0xd5,
  0xcb, 0x64, 0x97, 0x5d, 0x5d, 0x3b, 0xce, 0xe8,
  0x82, 0x7f, 0x2f, 0x42, 0x23, 0x5f, 0x92, 0x29,
]);
const MODE2_KEY = Uint8Array.from([
  0x6f, 0xc6, 0xe3, 0x43, 0x6a, 0x53, 0xb6, 0x31,
  0x0d, 0xc0, 0x9a, 0x47, 0x54, 0x94, 0xac, 0x77,
  0x4e, 0x7a, 0xfb, 0x21, 0xb9, 0xe5, 0x8f, 0xc8,
  0xe5, 0x8b, 0x56, 0x60, 0xe4, 0x8e, 0x24, 0x98,
]);
const OVERRIDE_POSITIONS = [11, 17, 23, 29];
const UTF8 = new TextDecoder('utf-8', { fatal: true });

// XML attribute escapes (including numerical HTML character references).
// Decode once: a literal &amp;quot; represents the ciphertext "&quot;", not a quote.
function unescapeAttribute(text: string): string {
  return text.replace(/&(?:amp|apos|quot|lt|gt|#(?:[0-9]+|[xX][0-9a-fA-F]+));/g, (entity) => {
    switch (entity) {
      case '&amp;': return '&';
      case '&apos;': return "'";
      case '&quot;': return '"';
      case '&lt;': return '<';
      case '&gt;': return '>';
      default: {
        const hex = entity[2] === 'x' || entity[2] === 'X';
        const codePoint = Number.parseInt(entity.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
        if (!Number.isSafeInteger(codePoint) || codePoint > 0x10ffff ||
            (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
          throw new Error('Invalid numeric character reference in encrypted field');
        }
        return String.fromCodePoint(codePoint);
      }
    }
  });
}

function base93Value(char: string): number {
  const code = char.charCodeAt(0);
  // Huawei maps '~' to the same digit as '?' (30), not the next ASCII digit.
  if (code === 126) return 30;
  if (code >= 33 && code <= 125) return code - 33;
  throw new Error('Invalid base93 character in encrypted field');
}

function decodeBlock(text: string, start: number, output: Uint8Array, outputStart = 0): void {
  for (let word = 0; word < 4; word++) {
    let value = 0;
    for (let digit = 4; digit >= 0; digit--) {
      value = value * 93 + base93Value(text[start + word * 5 + digit]);
    }
    if (value > 0xffffffff) throw new Error('Base93 word exceeds 32 bits');
    for (let byte = 0; byte < 4; byte++) output[outputStart + word * 4 + byte] = (value >>> (byte * 8)) & 255;
  }
}

function decodePlaintext(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  try {
    return UTF8.decode(end === -1 ? bytes : bytes.subarray(0, end));
  } catch {
    throw new Error('Decrypted field is not valid UTF-8');
  }
}

/** Decrypt a Huawei $1 (per-block ECB key) or $2 (CBC with trailing IV) XML attribute. */
export function decryptField(input: string): string {
  if (typeof input !== 'string') throw new TypeError('Encrypted field must be a string');
  const text = input.trim();
  if (!/^\$[12]/.test(text) || !text.endsWith('$')) {
    throw new Error('Encrypted field must start with $1 or $2 and end with $');
  }
  const mode = text[1];
  const encoded = unescapeAttribute(text.slice(2, -1));
  const blockLength = mode === '1' ? 24 : 20;
  if (encoded.length < (mode === '1' ? 24 : 40) || encoded.length % blockLength !== 0) {
    throw new Error(`Invalid $${mode} field length: expected ${mode === '1' ? 'one or more 24-character blocks' : 'ciphertext and IV in 20-character blocks'}`);
  }

  const count = encoded.length / blockLength;
  if (mode === '1') {
    const plaintext = new Uint8Array(count * 16);
    const ciphertext = new Uint8Array(16);
    const key = MODE1_KEY.slice();
    for (let block = 0; block < count; block++) {
      const offset = block * 24;
      decodeBlock(encoded, offset, ciphertext);
      for (let n = 0; n < 4; n++) key[OVERRIDE_POSITIONS[n]] = base93Value(encoded[offset + 20 + n]);
      ecb(key, { disablePadding: true }).decrypt(ciphertext, plaintext.subarray(block * 16, (block + 1) * 16));
    }
    return decodePlaintext(plaintext);
  }

  const ciphertext = new Uint8Array((count - 1) * 16);
  for (let block = 0; block < count - 1; block++) decodeBlock(encoded, block * 20, ciphertext, block * 16);
  const iv = new Uint8Array(16);
  decodeBlock(encoded, (count - 1) * 20, iv);
  return decodePlaintext(cbc(MODE2_KEY, iv, { disablePadding: true }).decrypt(ciphertext));
}

/** Derive the 8-character superuser response from exactly eight ASCII challenge bytes. */
export function generateSu(input: string): string {
  if (typeof input !== 'string' || input.length !== 8 || /[^\x00-\x7f]/.test(input)) {
    throw new Error('SU challenge must contain exactly 8 ASCII bytes (UTF-8 non-ASCII is not supported)');
  }
  const transformed = new Uint8Array(8);
  for (let i = 0; i < 8; i++) {
    const byte = input.charCodeAt(i);
    transformed[i] = byte <= 0x47 ? byte * 2 : byte >>> 1;
  }
  const digest = md5(transformed);
  let result = '';
  for (let i = 0; i < 8; i++) {
    const code = digest[i] % 90 + 33;
    result += String.fromCharCode(code === 63 ? 62 : code);
  }
  return result;
}
