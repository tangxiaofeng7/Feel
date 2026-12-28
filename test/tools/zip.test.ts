import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import { makeZip, readZip } from '../../tools/zip.mjs';

const text = Buffer.from('重复的内容会被压缩。'.repeat(50));
const photo = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255, 1, 254]);

/** 按 ZIP 规范逐字段读取，不借用 readZip，两边写错同一处时也能发现。 */
function inspect(archive: Buffer) {
  const end = archive.length - 22;
  assert.equal(archive.readUInt32LE(end), 0x06054b50, '结尾标记');
  const directorySize = archive.readUInt32LE(end + 12);
  let position = archive.readUInt32LE(end + 16);
  assert.equal(position + directorySize, end, '中央目录紧挨结尾');
  return Array.from({ length: archive.readUInt16LE(end + 10) }, () => {
    assert.equal(archive.readUInt32LE(position), 0x02014b50, '中央目录标记');
    const nameLength = archive.readUInt16LE(position + 28);
    const method = archive.readUInt16LE(position + 10);
    const local = archive.readUInt32LE(position + 42);
    assert.equal(archive.readUInt32LE(local), 0x04034b50, '本地文件头标记');
    // 两处记录的压缩方式、日期、校验和、长度必须一致，安卓安装时会核对。
    assert.deepEqual(archive.subarray(local + 4, local + 30), archive.subarray(position + 6, position + 32));
    const start = local + 30 + archive.readUInt16LE(local + 26);
    const body = archive.subarray(start, start + archive.readUInt32LE(position + 20));
    const data = method === 0 ? body : inflateRawSync(body);
    assert.equal(crc32(data), archive.readUInt32LE(position + 16), '校验和');
    assert.equal(data.length, archive.readUInt32LE(position + 24), '原始长度');
    const entry = {
      name: archive.toString('utf8', position + 46, position + 46 + nameLength),
      method, data: Buffer.from(data), mode: archive.readUInt32LE(position + 38) >>> 16,
    };
    position += 46 + nameLength;
    return entry;
  });
}

test('ZIP：名称、内容、压缩方式和权限都按要求写入', () => {
  const entries = inspect(makeZip([
    { name: 'resources.arsc', data: text, isStored: true },
    { name: 'Payload/Feel.app/Feel', data: photo, isExecutable: true },
    { name: '中文/说明.txt', data: text },
  ]));
  assert.deepEqual(entries.map(({ name, method, mode }) => [name, method, mode.toString(8)]), [
    ['resources.arsc', 0, '100644'], ['Payload/Feel.app/Feel', 8, '100755'], ['中文/说明.txt', 8, '100644'],
  ]);
  assert.deepEqual(entries.map((entry) => entry.data), [text, photo, text]);
});

test('ZIP：内容相同则文件逐字节相同', () => {
  const make = () => makeZip([{ name: 'a', data: text }]);
  assert.deepEqual(make(), make());
});

test('ZIP：可以没有任何文件', () => assert.deepEqual(readZip(makeZip([])), []));

test('ZIP：读取时还原名称和内容，并保留“不压缩”的要求', () => {
  const entries = [{ name: 'res/a/b.png', data: photo, isStored: true }, { name: '说明.txt', data: text, isStored: false }];
  assert.deepEqual(readZip(makeZip(entries)), entries);
});

test('ZIP：能读取带附加字段和注释的文件，例如 aapt2 对齐后的安装包', () => {
  const name = Buffer.from('a.txt');
  const body = deflateRawSync(text);
  const shared = Buffer.alloc(26);
  shared.writeUInt16LE(8, 4);
  shared.writeUInt32LE(crc32(text), 10);
  shared.writeUInt32LE(body.length, 14);
  shared.writeUInt32LE(text.length, 18);
  shared.writeUInt16LE(name.length, 22);
  // 本地文件头里有 3 字节填充，中央目录里没有：正文位置只能以本地文件头为准。
  const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), shared, name, Buffer.alloc(3)]);
  local.writeUInt16LE(3, 28);
  const comment = Buffer.from('注释');
  const central = Buffer.concat([Buffer.from('PK\x01\x02\x14\x03', 'latin1'), shared, Buffer.alloc(14), name, comment]);
  central.writeUInt16LE(comment.length, 32);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(local.length + body.length, 16);
  assert.deepEqual(readZip(Buffer.concat([local, body, central, end])), [{ name: 'a.txt', data: text, isStored: false }]);
});

test('ZIP：不是 ZIP 或使用了不支持的压缩方式时报错', () => {
  assert.throws(() => readZip(Buffer.from('not a zip')), /不是 ZIP/);
  const archive = makeZip([{ name: 'a', data: text }]);
  archive.writeUInt16LE(12, archive.readUInt32LE(archive.length - 6) + 10);
  assert.throws(() => readZip(archive), /不支持的压缩方式/);
});
