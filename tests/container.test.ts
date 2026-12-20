import { describe, expect, test } from 'vitest';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { customCrc, encryptXml, decryptXml, encryptCfg, decryptConfig } from '../src/container.ts';

const source = Buffer.from('<?xml version="1.0" encoding="UTF-8"?><config><name>跨平台配置测试</name><vlan>41</vlan></config>');
const passphrase = Buffer.from('hex:13395537D2730554A176799F6D56A239');
const read32 = (b: Uint8Array, at: number): number => Buffer.from(b).readUInt32LE(at);
function referenceKey(iv: Uint8Array): Buffer {
  let key: Buffer = Buffer.concat([iv, Buffer.alloc(16)]);
  for (let n = 0; n < 8192; n++) key = createHash('sha256').update(key).update(passphrase).digest();
  return key;
}
function referenceCrc(bytes: Uint8Array): number {
  let crc = 0;
  for (let start = 0; start < bytes.length; start += 1024) {
    for (const byte of bytes.subarray(start, start + 1024)) {
      const top = crc >>> 24;
      let table = top << 24;
      for (let i = 0; i < 8; i++) table = ((table << 1) ^ ((table >>> 31) ? 0x04c11db7 : 0)) >>> 0;
      crc = (((crc << 8) | byte) ^ table) >>> 0;
    }
    for (let k = 0; k < 4; k++) {
      const top = crc >>> 24;
      let table = top << 24;
      for (let i = 0; i < 8; i++) table = ((table << 1) ^ ((table >>> 31) ? 0x04c11db7 : 0)) >>> 0;
      crc = ((crc << 8) ^ table) >>> 0;
    }
  }
  return crc;
}
function referenceFixture(bytes: Uint8Array, filler = 0): Buffer {
  const packed = gzipSync(bytes);
  const iv = randomBytes(16);
  iv[15] = (iv[15] & 0xf0) | (packed.length & 15);
  const plain = Buffer.alloc(Math.ceil(packed.length / 16) * 16, filler);
  packed.copy(plain);
  const key = referenceKey(iv);
  const aes = createCipheriv('aes-256-cbc', key, iv);
  aes.setAutoPadding(false);
  const ciphertext = Buffer.concat([aes.update(plain), aes.final()]);
  const payload = Buffer.concat([iv, ciphertext, createHmac('sha256', key).update(ciphertext).digest()]);
  const wrapper = Buffer.alloc(payload.length + 8);
  wrapper.writeUInt32LE(1, 0);
  wrapper.writeUInt32LE(referenceCrc(payload), 4);
  payload.copy(wrapper, 8);
  return wrapper;
}
function standardCrc(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let n = 0; n < 8; n++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (~crc) >>> 0;
}
function readWithNode(encrypted: Uint8Array): Buffer {
  const iv = Buffer.from(encrypted.subarray(8, 24));
  const ciphertext = Buffer.from(encrypted.subarray(24, -32));
  const key = referenceKey(iv);
  expect(Buffer.from(encrypted.subarray(-32))).toEqual(createHmac('sha256', key).update(ciphertext).digest());
  const aes = createDecipheriv('aes-256-cbc', key, iv);
  aes.setAutoPadding(false);
  const result = Buffer.concat([aes.update(ciphertext), aes.final()]);
  const padding = (16 - (iv[15] & 15)) & 15;
  return gunzipSync(result.subarray(0, result.length - padding));
}

describe('Huawei encrypted XML container', () => {
  test('decrypts independently produced gzip/AES/HMAC/CRC container', () => {
    const fixture = referenceFixture(source);
    expect(Buffer.from(decryptConfig(fixture))).toEqual(source);
    expect(customCrc(fixture.subarray(8))).toBe(read32(fixture, 4));
  });
  test('accepts authenticated Huawei backups with arbitrary nonzero AES block filler', () => {
    let xml = Buffer.from(source);
    while (gzipSync(xml).length % 16 === 0) xml = Buffer.concat([xml, Buffer.from('x')]);
    const fixture = referenceFixture(xml, 0xa5);
    expect(Buffer.from(decryptConfig(fixture))).toEqual(xml);
  });
  test('encrypts a consumable container without changing the original XML', () => {
    const original = Uint8Array.from(source);
    const encrypted = encryptXml(original);
    expect(original).toEqual(Uint8Array.from(source));
    expect(read32(encrypted, 0)).toBe(1);
    expect(referenceCrc(encrypted.subarray(8))).toBe(read32(encrypted, 4));
    expect(readWithNode(encrypted)).toEqual(source);
    expect(Buffer.from(decryptXml(encrypted))).toEqual(source);
  });
  test('rejects bad outer CRC, wrong HMAC, unknown formats and truncation', () => {
    const input = referenceFixture(source);
    const badCrc = Uint8Array.from(input);
    badCrc[45] ^= 1;
    expect(() => decryptXml(badCrc)).toThrow(/校验和/);
    const badMac = Uint8Array.from(input);
    badMac[badMac.length - 1] ^= 1;
    new DataView(badMac.buffer).setUint32(4, referenceCrc(badMac.subarray(8)), true);
    expect(() => decryptXml(badMac)).toThrow(/HMAC/);
    expect(() => decryptConfig(source)).toThrow(/不是受支持/);
    expect(() => decryptXml(input.subarray(0, 31))).toThrow(/大小/);
  });
});

describe('Huawei CFG outer header', () => {
  test('wraps valid XML payload in a 32-byte gfcq header with standard CRC32', () => {
    const cfg = encryptCfg(source);
    expect(Buffer.from(cfg.subarray(0, 4)).toString()).toBe('gfcq');
    expect(read32(cfg, 8)).toBe(cfg.length - 32);
    expect(read32(cfg, 4)).toBe(standardCrc(cfg.subarray(32)));
    expect([...cfg.subarray(16, 32)]).toEqual(Array(16).fill(0));
    expect(readWithNode(cfg.subarray(32))).toEqual(source);
    expect(Buffer.from(decryptConfig(cfg))).toEqual(source);
  });
  test('refuses corrupt outer size and CRC without ignoring errors', () => {
    const cfg = encryptCfg(source);
    const wrongSize = Uint8Array.from(cfg);
    wrongSize[8] ^= 1;
    expect(() => decryptConfig(wrongSize)).toThrow(/长度/);
    const wrongCrc = Uint8Array.from(cfg);
    wrongCrc[40] ^= 1;
    expect(() => decryptConfig(wrongCrc)).toThrow(/CFG 外层 CRC/);
  });
});
