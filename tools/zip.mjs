/** 读写 ZIP 文件（APK 和 IPA 都是 ZIP）。只实现本项目需要的部分。 */
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

/** 固定时间，内容相同则产物相同：1980-01-01 00:00。 */
const DOS_DATE = 0x0021;
const UTF8_NAMES = 0x0800;
const MADE_BY_UNIX = 0x0314;
const STORED = 0;
const DEFLATED = 8;

/**
 * @typedef {object} ZipEntry
 * @property {string} name
 * @property {Buffer} data
 * @property {boolean} [isExecutable]
 * @property {boolean} [isStored] 不压缩，供系统直接映射到内存。
 */

/** @param {readonly ZipEntry[]} entries */
export function makeZip(entries) {
  /** @type {Buffer[]} */
  const bodies = [];
  /** @type {Buffer[]} */
  const directory = [];
  let offset = 0;
  for (const { name, data, isExecutable = false, isStored = false } of entries) {
    const path = Buffer.from(name, 'utf8');
    const body = isStored ? data : deflateRawSync(data, { level: 9 });
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(UTF8_NAMES, 2);
    shared.writeUInt16LE(isStored ? STORED : DEFLATED, 4);
    shared.writeUInt16LE(DOS_DATE, 8);
    shared.writeUInt32LE(crc32(data), 10);
    shared.writeUInt32LE(body.length, 14);
    shared.writeUInt32LE(data.length, 18);
    shared.writeUInt16LE(path.length, 22);

    const header = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), shared, path]);
    bodies.push(header, body);

    const tail = Buffer.alloc(14);
    const mode = 0o100000 | (isExecutable ? 0o755 : 0o644);
    tail.writeUInt32LE(mode * 0x10000, 6);
    tail.writeUInt32LE(offset, 10);
    const madeBy = Buffer.alloc(2);
    madeBy.writeUInt16LE(MADE_BY_UNIX);
    directory.push(Buffer.concat([Buffer.from('PK\x01\x02', 'latin1'), madeBy, shared, tail, path]));
    offset += header.length + body.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...bodies, central, end]);
}

/**
 * 读出全部文件。用于 aapt2 的产物，因此不支持加密和超过 4 GB 的 ZIP。
 * @param {Buffer} archive
 */
export function readZip(archive) {
  const end = archive.lastIndexOf('PK\x05\x06');
  if (end < 0) throw new Error('不是 ZIP 文件');
  let position = archive.readUInt32LE(end + 16);
  return Array.from({ length: archive.readUInt16LE(end + 10) }, () => {
    const method = archive.readUInt16LE(position + 10);
    const size = archive.readUInt32LE(position + 20);
    const nameEnd = position + 46 + archive.readUInt16LE(position + 28);
    const name = archive.toString('utf8', position + 46, nameEnd);
    const local = archive.readUInt32LE(position + 42);
    position = nameEnd + archive.readUInt16LE(position + 30) + archive.readUInt16LE(position + 32);

    // 本地文件头可能带有对齐用的填充，长度与中央目录里的不同。
    const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    const body = archive.subarray(start, start + size);
    if (method !== STORED && method !== DEFLATED) throw new Error(`${name} 使用了不支持的压缩方式 ${method}`);
    return { name, data: method === STORED ? Buffer.from(body) : inflateRawSync(body), isStored: method === STORED };
  });
}
