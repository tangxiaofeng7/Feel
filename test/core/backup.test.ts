import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BackupError, decodeBackup, encodeBackup, planMerge, type BackupDocument } from '../../src/core/backup.ts';
import { CropGeometry } from '../../src/core/crop.ts';
import { CSV_COLUMN_COUNT, exportCsv } from '../../src/core/csv.ts';
import {
  createExpense, createUsage, newId, PRESET_CATEGORIES, presetCategoryId, type Asset,
} from '../../src/core/models.ts';
import { INTEGER_LIMIT } from '../../src/core/reader.ts';
import { DEFAULT_SETTINGS, readSettings } from '../../src/core/settings.ts';
import { collect, day, dec, makeAsset, portfolio } from './support.ts';

const camera = presetCategoryId('camera');
const rich = makeAsset('相机, "旧"', {
  purchasePrice: dec('7499.99'), categoryID: camera, tags: ['旅行', '二手'], note: '第一行\n第二行',
  currentValuation: dec('5000.01'), status: 'sold', retiredDay: day('2024-02-29'), soldDay: day('2024-03-01'),
  soldPrice: dec('3999.9'), costMode: 'perUse', initialUsageCount: 10, targetUnitCost: dec('0.1'),
  expenses: [createExpense({ amount: dec('0.3'), day: day('2024-02-01'), kind: 'repair', note: '快门' })],
  usage: [createUsage({ day: day('2024-02-02'), count: 2, note: 'x' })],
  isPinned: true, isSample: true, sortWeight: -3, deletedAt: '2024-04-01T00:00:00.123Z',
});
const simple = makeAsset('简单');
const backup: BackupDocument = {
  exportedAt: '2024-05-01T00:00:00.000Z', settings: { ...DEFAULT_SETTINGS, theme: 'light', defaultCategoryID: camera },
  categories: PRESET_CATEGORIES, assets: [rich, simple], images: new Map([[rich.id, 'AAEC/w==']]),
};

const textOf = async (document: BackupDocument) => (await collect(encodeBackup(document))).join('');

test('备份往返无损', async () => {
  assert.deepEqual(decodeBackup(await textOf(backup)), backup);
  const withoutImages = { ...backup, images: new Map() };
  assert.deepEqual(decodeBackup(await textOf(withoutImages)), withoutImages);
});

test('每张图片单独一段：图片多时整份有几百 MB，手机放不进一条消息', async () => {
  const images = new Map([[rich.id, 'AAEC/w=='], [simple.id, 'iVBORw0K']]);
  const parts = await collect(encodeBackup({ ...backup, images }));
  const imagesIn = (part: string) => [...images.values()].filter((data) => part.includes(data));
  assert.deepEqual(parts.map(imagesIn).filter((found) => found.length > 0), [['AAEC/w=='], ['iVBORw0K']]);
  assert.deepEqual(decodeBackup(parts.join('')).images, images);
});

test('金额以字符串保存', async () => {
  const json = await textOf(backup);
  assert.ok(json.includes('"purchasePrice": "7499.99"'));
  assert.ok(json.includes('"purchaseDay": "2024-01-01"'));
});

const failsWith = (problem: string, text: string, assetName = '') =>
  assert.throws(() => decodeBackup(text), (error) => {
    assert.ok(error instanceof BackupError);
    assert.deepEqual([error.problem, error.assetName], [problem, assetName]);
    return true;
  });

test('拒绝其他文件和更新的版本', () => {
  failsWith('unreadable', 'not json');
  failsWith('notFeelBackup', '{}');
  failsWith('notFeelBackup', 'null');
  failsWith('notFeelBackup', '{"format":"other","version":1}');
  failsWith('newerVersion', '{"format":"feel.backup","version":99}');
  failsWith('unreadable', '{"format":"feel.backup","version":1}');
});

test('拒绝不一致或无效的内容', async () => {
  const broken = (fields: Partial<BackupDocument>) => textOf({ ...backup, ...fields });
  const withSimple = (fields: Partial<Asset>) => broken({ assets: [rich, { ...simple, ...fields }] });
  failsWith('duplicateIdentifier', await broken({ assets: [rich, simple, rich] }));
  failsWith('duplicateIdentifier', await withSimple({ expenses: rich.expenses }));
  failsWith('brokenReference', await broken({ categories: [] }));
  failsWith('brokenReference', await broken({ images: new Map([[newId(), 'AAAA']]) }));
  failsWith('unreadable', await broken({ images: new Map([[rich.id, '不是图片']]) }));
  failsWith('invalidAsset', await withSimple({ purchasePrice: dec(-1) }), '简单');
  failsWith('invalidAsset', await withSimple({ initialUsageCount: -1 }), '简单');
  failsWith('invalidAsset', await withSimple({ status: 'retired' }), '简单');
  failsWith('invalidAsset', await withSimple({ status: 'sold', soldDay: day('2023-01-01') }), '简单');
  failsWith('unreadable', await withSimple({ purchaseDay: '2023-02-29' as Asset['purchaseDay'] }));
});

test('极端内容导入后不会无法保存或拖慢计算', async () => {
  const text = await textOf(backup);
  const withText = (from: string, to: string) => {
    assert.ok(text.includes(from), from);
    return text.replace(from, to);
  };
  // 换算成 UTC 后超过公元 9999 年。
  failsWith('unreadable', withText('"exportedAt": "2024-05-01T00:00:00.000Z"', '"exportedAt": "9999-12-31T23:59:59-12:00"'));
  // 旧版本保存过这样的排序值和小数，不能拒绝，只能夹住和舍去。
  const [weighted] = decodeBackup(withText('"sortWeight": -3', '"sortWeight": -9007199254740991')).assets;
  assert.equal(weighted?.sortWeight, -INTEGER_LIMIT);
  const [priced] = decodeBackup(withText('"7499.99"', `"0.${'1'.repeat(1_000_000)}"`)).assets;
  assert.equal(priced?.purchasePrice.toString(), `0.${'1'.repeat(20)}`);
});

test('设置容忍缺失和未知取值', () => {
  const settings = readSettings({
    theme: 'sepia', layout: 'list', homeModules: [{ module: 'statusBar', isVisible: false }, null, { module: 'x' }],
    fractionDigits: 9, currencyCode: 'XXX',
  });
  assert.equal(settings.theme, 'dark');
  assert.equal(settings.layout, 'list');
  assert.equal(settings.fractionDigits, 2);
  assert.equal(settings.currencyCode, 'CNY');
  assert.deepEqual(settings.homeModules[0], { module: 'statusBar', isVisible: false });
  assert.equal(settings.homeModules.length, DEFAULT_SETTINGS.homeModules.length);
});

test('合并时保留较新的一方', () => {
  const at = (seconds: number) => `2024-01-01T00:00:${String(seconds).padStart(2, '0')}.000Z`;
  const make = (seconds: number) => makeAsset('物品', { updatedAt: at(seconds) });
  const [added, newer, older, same] = [make(30), make(40), make(20), make(30)];
  const local = [newer, older, same].map((asset) => ({ ...asset, updatedAt: at(30) }));
  const plan = planMerge(local, [added, newer, older, same]);
  assert.deepEqual([...plan.inserted], [added.id]);
  assert.deepEqual([...plan.updated], [newer.id]);
  assert.deepEqual([...plan.skipped], [older.id, same.id]);
});

test('CSV：转义、防公式注入，回收站不导出', () => {
  const labels = {
    headers: Array.from({ length: CSV_COLUMN_COUNT }, (_, index) => `列${index + 1}`),
    status: (status: string) => status, mode: (mode: string) => mode, categoryNames: new Map([[camera, '摄影器材']]),
  };
  const live = { ...rich, deletedAt: null, note: '=SUM(A1)' };
  const text = exportCsv([live, rich], day('2024-06-01'), portfolio().cost, labels);
  const lines = text.split('\r\n');
  assert.ok(text.startsWith('\uFEFF'));
  assert.equal(lines.length, 3, '表头、一行数据、结尾换行');
  assert.ok(lines[1]?.startsWith('"相机, ""旧""",摄影器材,旅行 / 二手,sold,7499.99,2024-01-01,5000.01,0.3,'));
  assert.ok(lines[1]?.endsWith(",'=SUM(A1)"));
  assert.equal(lines[0]?.split(',').length, CSV_COLUMN_COUNT);
  assert.equal(lines[1]?.split(',').length, CSV_COLUMN_COUNT + 1, '名称内含一个逗号');
});

test('裁剪区域', () => {
  const geometry = new CropGeometry(2000, 1000, 100);
  assert.deepEqual(geometry.cropBox(1, { x: 0, y: 0 }), { x: 500, y: 0, size: 1000 });
  assert.deepEqual(geometry.cropBox(1, { x: 999, y: 999 }), { x: 0, y: 0, size: 1000 });
  assert.deepEqual(geometry.cropBox(2, { x: 0, y: 0 }), { x: 750, y: 250, size: 500 });
});
