import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { decodeBackup, encodeBackup } from '../../src/core/backup.ts';
import {
  createExpense, createUsage, newId, PRESET_CATEGORIES, presetCategoryId, totalExpenses, usageCount, type Asset,
} from '../../src/core/models.ts';
import { MemoryFileStore } from '../../src/data/files.ts';
import {
  DAMAGED_FILE, emptyLibrary, LIBRARY_FILE, loadLibrary, NewerLibraryError, PREVIOUS_FILE,
} from '../../src/data/library-file.ts';
import { Library, TRASH_RETENTION_DAYS } from '../../src/data/library.ts';
import { sampleAssets } from '../../src/data/samples.ts';
import { day, dec, makeAsset } from '../core/support.ts';

const today = day('2024-06-01');
const photo = 'data:image/png;base64,iVBORw0KGgo=';
let files: MemoryFileStore;
let library: Library;

const richAsset = (): Asset =>
  makeAsset('相机', {
    purchasePrice: dec('7499.99'), purchaseDay: day('2024-02-29'), categoryID: presetCategoryId('camera'),
    tags: ['旅行', '二手'], costMode: 'perUse', initialUsageCount: 10, targetUnitCost: dec('0.1'),
    expenses: [createExpense({ amount: dec('0.3'), day: today, kind: 'repair' })],
    usage: [createUsage({ day: today, count: 2, createdAt: '2024-06-01T00:00:00.000Z' })],
  });
const only = (): Asset => {
  assert.equal(library.state.assets.length, 1);
  return library.state.assets[0]!;
};
const reopen = async () => (await loadLibrary(files)).state;
const imageFiles = () => [...files.files.keys()].filter((name) => name.startsWith('image-'));

beforeEach(() => {
  files = new MemoryFileStore();
  library = new Library(files, emptyLibrary());
});

test('首次启动得到预置分类，且不写入任何文件', async () => {
  const { state, wasRecovered } = await loadLibrary(files);
  assert.deepEqual(state.categories, PRESET_CATEGORIES);
  assert.equal(wasRecovered, false);
  assert.equal(files.files.size, 0);
});

test('重新打开后所有字段和图片都在', async () => {
  const asset = richAsset();
  await library.create(asset, photo);
  const state = await reopen();
  assert.deepEqual(state, library.state);
  assert.deepEqual(state.assets[0], { ...asset, sortWeight: -1 });
  assert.equal(await new Library(files, state).image(asset.id), photo);
});

test('保存失败时内存和磁盘都保持原状', async () => {
  await library.create(richAsset());
  const before = library.state;
  const write = files.write.bind(files);
  files.write = async (name, text) => {
    if (name === LIBRARY_FILE) throw new Error('disk full');
    await write(name, text);
  };
  await assert.rejects(library.setPinned(only().id, true), /disk full/);
  assert.equal(library.state, before);
  assert.deepEqual(await reopen(), before);
  files.write = write;
  await library.setPinned(only().id, true);
  assert.equal(only().isPinned, true, '失败后仍可继续保存');
});

test('主文件损坏时恢复上一次的内容，并保留损坏的文件', async () => {
  await library.create(richAsset());
  const before = library.state;
  await library.setPinned(only().id, true);
  files.files.set(LIBRARY_FILE, '{"format":"feel.lib');
  const loaded = await loadLibrary(files);
  assert.equal(loaded.wasRecovered, true);
  assert.deepEqual(loaded.state, before);
  assert.equal(files.files.get(DAMAGED_FILE), '{"format":"feel.lib');
});

test('无法恢复或来自更新版本时抛错，绝不清空数据', async () => {
  files.files.set(LIBRARY_FILE, 'x');
  await assert.rejects(loadLibrary(files));
  files.files.set(PREVIOUS_FILE, 'y');
  await assert.rejects(loadLibrary(files));
  assert.equal(files.files.get(LIBRARY_FILE), 'x');
  files.files.set(LIBRARY_FILE, '{"format":"feel.library","version":99}');
  await assert.rejects(loadLibrary(files), NewerLibraryError);
});

test('同时发起的操作依次执行，不会丢失', async () => {
  await library.create(richAsset());
  const { id } = only();
  await Promise.all(Array.from({ length: 20 }, () => library.addUsage(id, createUsage({ day: today }))));
  assert.equal(usageCount(only()), 32);
});

test('退役、卖出、恢复服役', async () => {
  await library.create(richAsset());
  const { id } = only();
  await library.retire(id, today);
  assert.deepEqual([only().status, only().retiredDay], ['retired', today]);
  await library.sell(id, today, dec(100));
  assert.deepEqual([only().status, only().soldPrice?.toString(), only().retiredDay], ['sold', '100', today]);
  await library.reactivate(id);
  assert.deepEqual([only().status, only().soldPrice, only().retiredDay], ['active', null, null]);
});

test('记录使用与撤销', async () => {
  await library.create(richAsset());
  const { id } = only();
  await library.addUsage(id, createUsage({ day: today }));
  assert.equal(usageCount(only()), 13);
  await library.undoLastUsage(id);
  assert.equal(usageCount(only()), 12);
});

test('费用的新增、修改和删除', async () => {
  await library.create(richAsset());
  const { id } = only();
  const expense = createExpense({ amount: dec(5), day: today });
  await library.saveExpense(id, expense);
  await library.saveExpense(id, { ...expense, amount: dec(6) });
  assert.equal(only().expenses.length, 2);
  assert.equal(totalExpenses(only()).toString(), '6.3');
  await library.deleteExpense(id, expense.id);
  assert.equal(only().expenses.length, 1);
});

test('回收站：恢复与到期清理', async () => {
  await library.create(richAsset(), photo);
  const { id } = only();
  await library.moveToTrash(id);
  await library.purgeExpiredTrash();
  assert.notEqual(only().deletedAt, null);
  await library.restoreFromTrash(id);
  assert.equal(only().deletedAt, null);
  await library.moveToTrash(id, new Date(Date.now() - (TRASH_RETENTION_DAYS + 1) * 86_400_000).toISOString());
  await library.purgeExpiredTrash();
  assert.equal(library.state.assets.length, 0);
  assert.equal(library.state.images.size, 0);
});

test('更换图片后，旧文件在不再需要恢复时删除', async () => {
  await library.create(richAsset(), photo);
  await library.update(only(), `${photo}AAAA`);
  assert.equal(imageFiles().length, 2, '上一次保存的内容仍引用旧图片');
  await library.setPinned(only().id, true);
  assert.equal(imageFiles().length, 1);
  assert.equal(await library.image(only().id), `${photo}AAAA`);
});

test('删除分类后物品变为未分类，默认分类一并清除', async () => {
  const camera = presetCategoryId('camera');
  await library.create(richAsset());
  await library.updateSettings({ defaultCategoryID: camera });
  await library.deleteCategory(camera);
  assert.equal(only().categoryID, null);
  assert.equal(library.state.settings.defaultCategoryID, null);
  assert.equal(library.state.categories.length, PRESET_CATEGORIES.length - 1);
});

test('分类新增与排序', async () => {
  await library.saveCategory({ id: newId(), name: '乐器', symbol: 'tag', colorHex: '4DA3FF', sortOrder: 0, presetKey: null });
  const ids = library.state.categories.map((category) => category.id);
  assert.equal(library.state.categories.at(-1)?.name, '乐器');
  await library.reorderCategories([...ids].reverse());
  assert.deepEqual(library.state.categories.map((category) => category.id), [...ids].reverse());
});

test('示例数据有标记，可重复导入，可一键删除', async () => {
  await library.create(richAsset());
  await library.importSamples(sampleAssets(today));
  await library.moveToTrash(sampleAssets(today)[0]!.id);
  await library.importSamples(sampleAssets(today));
  const samples = library.state.assets.filter((asset) => asset.isSample);
  assert.equal(samples.length, 4);
  assert.ok(samples.every((asset) => asset.deletedAt === null));
  await library.deleteSamples();
  assert.equal(only().name, '相机');
});

test('复制不带费用、使用记录和退役信息', async () => {
  await library.create(richAsset(), photo);
  await library.retire(only().id, today);
  const id = await library.duplicate(only(), '相机 副本');
  const copy = library.asset(id)!;
  assert.deepEqual([copy.name, copy.status, copy.retiredDay], ['相机 副本', 'active', null]);
  assert.deepEqual([copy.expenses, copy.usage, copy.initialUsageCount], [[], [], 0]);
  assert.equal(await library.image(id), photo);
});

test('备份可以恢复到清空后的数据', async () => {
  await library.create(richAsset(), photo);
  const original = await library.makeBackup();
  await library.deleteEverything();
  assert.equal(library.state.assets.length, 0);
  assert.equal(imageFiles().length, 0, '清空后不留图片');
  assert.ok(!files.files.get(PREVIOUS_FILE)?.includes('相机'), '清空后不留旧数据');
  await library.replaceAll(decodeBackup(encodeBackup(original)));
  const restored = await library.makeBackup();
  assert.deepEqual({ ...restored, exportedAt: '' }, { ...original, exportedAt: '' });
});

test('覆盖导入会移除多余物品并还原改动', async () => {
  await library.create(richAsset());
  const backup = await library.makeBackup();
  await library.update({ ...only(), name: '改过的名字' });
  await library.create(makeAsset('多余'));
  await library.replaceAll(backup);
  assert.equal(only().name, '相机');
});

test('合并导入保留本地较新的版本、设置和分类', async () => {
  await library.create(richAsset());
  const backup = await library.makeBackup();
  await library.update({ ...only(), name: '本地较新', updatedAt: '2999-01-01T00:00:00.000Z' });
  await library.create(makeAsset('仅本地'));
  await library.updateSettings({ theme: 'light' });
  const extra = makeAsset('仅备份');
  const newer = backup.assets.map((asset) => ({ ...asset, updatedAt: '2000-01-01T00:00:00.000Z' }));
  await library.merge({ ...backup, assets: [...newer, extra] });
  assert.deepEqual(new Set(library.state.assets.map((asset) => asset.name)), new Set(['本地较新', '仅本地', '仅备份']));
  assert.equal(library.state.settings.theme, 'light');
});
