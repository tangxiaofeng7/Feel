/** 生成 ZIP 文件（APK 和 IPA 都是 ZIP）。只实现本项目需要的部分。 */
import { crc32, deflateRawSync } from 'node:zlib';

/** 固定时间，内容相同则产物相同：1980-01-01 00:00。 */
const DOS_DATE = 0x0021;
const UTF8_NAMES = 0x0800;
const MADE_BY_UNIX = 0x0314;

/**
 * @param {{ name: string, data: Buffer, isExecutable?: boolean, isStored?: boolean }[]} entries
 *   isStored：不压缩，供系统直接映射到内存。
 */
export function makeZip(entries) {
  const bodies = [];
  const directory = [];
  let offset = 0;
  for (const { name, data, isExecutable = false, isStored = false } of entries) {
    const path = Buffer.from(name, 'utf8');
    const body = isStored ? data : deflateRawSync(data, { level: 9 });
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(UTF8_NAMES, 2);
    shared.writeUInt16LE(isStored ? 0 : 8, 4);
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
