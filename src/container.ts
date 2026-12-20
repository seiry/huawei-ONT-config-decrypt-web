import { cbc } from '@noble/ciphers/aes.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { gzipSync, gunzipSync } from 'fflate';

const passphrase = new TextEncoder().encode('hex:13395537D2730554A176799F6D56A239');
const maxInput = 64 * 1024 * 1024;
const maxOutput = 128 * 1024 * 1024;
const block = 16;
const headerSize = 8;
const macSize = 32;
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let value = i << 24;
  for (let j = 0; j < 8; j++) value = ((value << 1) ^ ((value >>> 31) ? 0x04c11db7 : 0)) >>> 0;
  crcTable[i] = value;
}

const u32 = (bytes: Uint8Array, offset: number): number =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
const setU32 = (bytes: Uint8Array, offset: number, value: number): void =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(offset, value, true);

function equalConstantTime(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function customCrc(bytes: Uint8Array): number {
  let crc = 0;
  for (let offset = 0; offset < bytes.length; offset += 1024) {
    const end = Math.min(offset + 1024, bytes.length);
    for (let i = offset; i < end; i++) crc = (((crc << 8) | bytes[i]) ^ crcTable[crc >>> 24]) >>> 0;
    for (let i = 0; i < 4; i++) crc = ((crc << 8) ^ crcTable[crc >>> 24]) >>> 0;
  }
  return crc;
}

function deriveKey(iv: Uint8Array): Uint8Array<ArrayBuffer> {
  let key = new Uint8Array(32);
  key.set(iv);
  for (let i = 0; i < 8192; i++) key = sha256.create().update(key).update(passphrase).digest();
  return key;
}

export function decryptXml(input: Uint8Array): Uint8Array<ArrayBuffer> {
  if (!(input instanceof Uint8Array) || input.length < headerSize + 2 * block + macSize || input.length > maxInput) {
    throw new Error('文件大小无效或超过 64 MiB');
  }
  if (u32(input, 0) !== 1) throw new Error('不是受支持的华为 XML 加密容器（类型 1）');
  const payload = input.subarray(headerSize);
  if (customCrc(payload) !== u32(input, 4)) throw new Error('XML 文件校验和错误');
  const iv = payload.subarray(0, block);
  const ciphertext = payload.subarray(block, -macSize);
  const signature = payload.subarray(-macSize);
  if (!ciphertext.length || ciphertext.length % block !== 0) throw new Error('AES 密文长度无效');
  const key = deriveKey(iv);
  if (!equalConstantTime(hmac(sha256, key, ciphertext), signature)) throw new Error('HMAC 校验失败：文件损坏或密钥不匹配');
  const decrypted = cbc(key, iv, { disablePadding: true }).decrypt(ciphertext);
  // Firmware backups can use arbitrary filler bytes; the authenticated IV records
  // the actual GZIP length modulo 16, so never interpret filler as PKCS#7 or zero padding.
  const padding = (block - (iv[15] & 15)) & 15;
  const packed = decrypted.subarray(0, decrypted.length - padding);
  if (packed.length < 18 || packed[0] !== 0x1f || packed[1] !== 0x8b) throw new Error('解密内容不是 GZIP');
  const outputSize = u32(packed, packed.length - 4);
  if (outputSize > maxOutput) throw new Error('解压结果超过 128 MiB');
  try {
    return gunzipSync(packed, { out: new Uint8Array(outputSize) });
  } catch {
    throw new Error('GZIP 内容损坏');
  }
}

export function encryptXml(input: Uint8Array): Uint8Array<ArrayBuffer> {
  if (!(input instanceof Uint8Array) || input.length > maxInput) throw new Error('输入必须是小于 64 MiB 的文件');
  const compressed = gzipSync(input, { level: 6, mtime: 0 });
  const iv = crypto.getRandomValues(new Uint8Array(block));
  iv[15] = (iv[15] & 0xf0) | (compressed.length & 15);
  const padded = new Uint8Array((compressed.length + 15) & ~15);
  padded.set(compressed);
  const key = deriveKey(iv);
  const ciphertext = cbc(key, iv, { disablePadding: true }).encrypt(padded);
  const output = new Uint8Array(headerSize + block + ciphertext.length + macSize);
  setU32(output, 0, 1);
  output.set(iv, headerSize);
  output.set(ciphertext, headerSize + block);
  output.set(hmac(sha256, key, ciphertext), output.length - macSize);
  setU32(output, 4, customCrc(output.subarray(headerSize)));
  return output;
}

const cfgMagic = [0x67, 0x66, 0x63, 0x71]; // \"gfcq\"
const reflectedCrcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let value = i;
  for (let j = 0; j < 8; j++) value = ((value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0)) >>> 0;
  reflectedCrcTable[i] = value;
}

function cfgCrc(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ reflectedCrcTable[(crc ^ byte) & 255];
  return (~crc) >>> 0;
}

export function encryptCfg(input: Uint8Array): Uint8Array<ArrayBuffer> {
  const inner = encryptXml(input);
  const result = new Uint8Array(32 + inner.length);
  result.set(cfgMagic);
  setU32(result, 4, cfgCrc(inner));
  setU32(result, 8, inner.length);
  const now = new Date();
  setU32(result, 12, now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds());
  result.set(inner, 32);
  return result;
}

export function decryptConfig(input: Uint8Array): Uint8Array<ArrayBuffer> {
  if (!(input instanceof Uint8Array) || input.length > maxInput) throw new Error('文件大小无效或超过 64 MiB');
  if (input.length >= 4 && u32(input, 0) === 1) return decryptXml(input);
  if (input.length < 32 + headerSize + 2 * block + macSize || !cfgMagic.every((v, i) => input[i] === v)) {
    throw new Error('不是受支持的华为 XML 或 CFG 加密文件');
  }
  const inner = input.subarray(32);
  if (u32(input, 8) !== inner.length) throw new Error('CFG 文件长度字段不匹配');
  if (cfgCrc(inner) !== u32(input, 4)) throw new Error('CFG 外层 CRC 校验失败');
  return decryptXml(inner);
}
