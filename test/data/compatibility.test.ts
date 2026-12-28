import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeBackup } from '../../src/core/backup.ts';
import { decodeLibrary } from '../../src/data/library-file.ts';

/**
 * v1 目录里是 0.2.0 生成的真实文件，每个字段都有值，不要修改或重新生成。
 * 以后改动数据格式时，递增版本号、在读取时升级旧内容，并为新版本另建目录。
 */
const sample = (name: string) => readFileSync(new URL(`v1/${name}`, import.meta.url), 'utf8');
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

test('0.2.0 保存的数据仍能读取，每个字段都不丢失', () => {
  const text = sample('library.json');
  const { settings, categories, assets, images } = JSON.parse(text) as Record<string, unknown>;
  const state = decodeLibrary(text);
  assert.partialDeepStrictEqual(plain(state), { settings, categories, assets });
  assert.deepEqual(Object.fromEntries(state.images), images);
});

test('0.2.0 导出的备份仍能导入，每个字段都不丢失', () => {
  const text = sample('backup.json');
  const { exportedAt, settings, categories, assets, images } = JSON.parse(text) as Record<string, unknown>;
  const document = decodeBackup(text);
  assert.partialDeepStrictEqual(plain(document), { exportedAt, settings, categories, assets });
  assert.deepEqual([...document.images].map(([assetID, data]) => ({ assetID, data })), images);
});
