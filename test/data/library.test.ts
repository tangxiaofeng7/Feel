import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { decodeBackup, encodeBackup, type BackupDocument } from '../../src/core/backup.ts';
import {
  createExpense, createUsage, newId, PRESET_CATEGORIES, presetCategoryId, totalExpenses, usageCount, type Asset,
} from '../../src/core/models.ts';
import { customOrder } from '../../src/core/query.ts';
import type { HomeModule } from '../../src/core/enums.ts';
import { MemoryFileStore } from '../../src/data/files.ts';
import {
  DAMAGED_FILE, emptyLibrary, encodeLibrary, LIBRARY_FILE, loadLibrary, NewerLibraryError, PREVIOUS_FILE,
} from '../../src/data/library-file.ts';
import { Library, TRASH_RETENTION_DAYS } from '../../src/data/library.ts';
import { sampleAssets } from '../../src/data/samples.ts';
import { collect, day, dec, makeAsset } from '../core/support.ts';

const today = day('2024-06-01');
const photo = 'data:image/png;base64,iVBORw0KGgo=';
const instrument = { name: '乐器', symbol: 'tag', colorHex: '4DA3FF' };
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
const assetBy = (id: string): Asset => library.state.assets.find((asset) => asset.id === id)!;
const reopen = async () => (await loadLibrary(files)).state;
const readBack = async (parts: AsyncIterable<string>): Promise<BackupDocument> =>
  decodeBackup((await collect(parts)).join(''));
const makeBackup = () => readBack(library.exportBackup());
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
  const fields = { amount: dec(5), day: today, kind: 'other', note: '', isIncludedInCost: true } as const;
  await library.saveExpense(id, null, fields);
  const added = only().expenses[1]!;
  await library.saveExpense(id, added.id, { ...fields, amount: dec(6) });
  assert.equal(only().expenses.length, 2);
  assert.equal(totalExpenses(only()).toString(), '6.3');
  await library.deleteExpense(id, added.id);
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
  await library.update(only().id, (asset) => asset, `${photo}AAAA`);
  assert.equal(imageFiles().length, 2, '上一次保存的内容仍引用旧图片');
  await library.setPinned(only().id, true);
  assert.equal(imageFiles().length, 1);
  assert.equal(await library.image(only().id), `${photo}AAAA`);
});

// 手机外壳读得比网页收得快时，还没送出的内容会占满系统给 App 的内存。
test('同时要很多图片时读完一张再读下一张，读不出来的不影响后面', async () => {
  for (const name of ['甲', '乙', '丙']) await library.create(makeAsset(name), `${photo}${name}`);
  const { assets, images } = library.state;
  const read = files.read.bind(files);
  let reading = 0;
  let most = 0;
  files.read = async (name) => {
    reading += 1;
    most = Math.max(most, reading);
    await new Promise((resolve) => { setImmediate(resolve); });
    reading -= 1;
    if (name === images.get(assets[1]!.id)) throw new Error('Input/output error');
    return read(name);
  };
  const shown = assets.map(({ id }) => library.image(id).catch((error: Error) => error.message));
  assert.deepEqual(await Promise.all(shown), [`${photo}甲`, 'Input/output error', `${photo}丙`]);
  assert.equal(most, 1, '同时在读的图片');
});

test('轮到时已经不用显示的图片不再读取', async () => {
  for (const name of ['甲', '乙', '丙']) await library.create(makeAsset(name), photo);
  const { assets, images } = library.state;
  const names: string[] = [];
  const read = files.read.bind(files);
  files.read = (name) => {
    names.push(name);
    return read(name);
  };
  await Promise.all(assets.map(({ id }, index) => library.image(id, () => index !== 1)));
  assert.deepEqual(names, [images.get(assets[0]!.id), images.get(assets[2]!.id)]);
});

test('图片读得慢时不耽误保存', async () => {
  await library.create(makeAsset('相机'), photo);
  const read = files.read.bind(files);
  files.read = async (name) => {
    if (name.startsWith('image-')) await new Promise((resolve) => { setTimeout(resolve, 50); });
    return read(name);
  };
  const finished: string[] = [];
  await Promise.all([
    library.image(only().id).then(() => finished.push('读完图片')),
    library.setPinned(only().id, true).then(() => finished.push('保存')),
  ]);
  assert.deepEqual(finished, ['保存', '读完图片']);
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
  await library.saveCategory(null, instrument);
  const { id, ...added } = library.state.categories.at(-1)!;
  assert.deepEqual(added, { ...instrument, sortOrder: 9, presetKey: null });
  const original = library.state.categories.map((category) => category.id);
  await library.moveCategory(id, -1);
  const moved = [...original.slice(0, -2), id, original.at(-2)];
  assert.deepEqual(library.state.categories.map((category) => category.id), moved);
  assert.deepEqual((await reopen()).categories.map((category) => category.sortOrder), original.map((_, index) => index));
  await library.moveCategory(moved[0]!, -1);
  assert.deepEqual(library.state.categories.map((category) => category.id), moved, '已经在最前面');
});

test('修改预置分类时保留内置名称的标记', async () => {
  const camera = presetCategoryId('camera');
  await library.saveCategory(camera, { name: '相机', symbol: 'tag', colorHex: '000000' });
  const { name, presetKey, sortOrder } = library.state.categories.find((category) => category.id === camera)!;
  assert.deepEqual([name, presetKey, sortOrder], ['相机', 'camera', 2]);
});

test('自定义排序：新物品在最前，移动一位后保存', async () => {
  for (const name of ['丙', '乙', '甲']) await library.create(makeAsset(name));
  const names = () => customOrder(library.state.assets).map((asset) => asset.name).join('');
  assert.equal(names(), '甲乙丙');
  await library.moveAsset(library.state.assets.find((asset) => asset.name === '丙')!.id, -1);
  assert.equal(names(), '甲丙乙');
  assert.equal(customOrder((await reopen()).assets).map((asset) => asset.name).join(''), '甲丙乙');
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
  const id = await library.duplicate(only().id, (name) => `${name} 副本`);
  const copy = assetBy(id);
  assert.deepEqual([copy.name, copy.status, copy.retiredDay], ['相机 副本', 'active', null]);
  assert.deepEqual([copy.expenses, copy.usage, copy.initialUsageCount], [[], [], 0]);
  assert.equal(await library.image(id), photo);
});

test('备份可以恢复到清空后的数据', async () => {
  await library.create(richAsset(), photo);
  const original = await makeBackup();
  await library.deleteEverything();
  assert.equal(library.state.assets.length, 0);
  assert.equal(imageFiles().length, 0, '清空后不留图片');
  assert.ok(!files.files.get(PREVIOUS_FILE)?.includes('相机'), '清空后不留旧数据');
  await library.replaceAll(original);
  const restored = await makeBackup();
  assert.deepEqual({ ...restored, exportedAt: '' }, { ...original, exportedAt: '' });
});

test('覆盖导入会移除多余物品并还原改动', async () => {
  await library.create(richAsset());
  const backup = await makeBackup();
  await library.update(only().id, (asset) => ({ ...asset, name: '改过的名字' }));
  await library.create(makeAsset('多余'));
  await library.replaceAll(backup);
  assert.equal(only().name, '相机');
});

test('合并导入保留本地较新的版本、设置和分类', async () => {
  await library.create(richAsset());
  const backup = await makeBackup();
  await library.update(only().id, (asset) => ({ ...asset, name: '本地较新' }));
  await library.create(makeAsset('仅本地'));
  await library.updateSettings({ theme: 'light' });
  const extra = makeAsset('仅备份');
  const newer = backup.assets.map((asset) => ({ ...asset, updatedAt: '2000-01-01T00:00:00.000Z' }));
  await library.merge({ ...backup, assets: [...newer, extra] });
  assert.deepEqual(new Set(library.state.assets.map((asset) => asset.name)), new Set(['本地较新', '仅本地', '仅备份']));
  assert.equal(library.state.settings.theme, 'light');
});

// 上一个操作还没保存完，下一个操作已经开始

test('连续的操作都以最新数据为基础，不会互相覆盖', async () => {
  await library.create(richAsset());
  const { id } = only();
  await Promise.all([
    library.setPinned(id, true),
    library.addUsage(id, createUsage({ day: today })),
    library.update(id, (asset) => ({ ...asset, name: '新名称' })),
  ]);
  assert.deepEqual([only().name, only().isPinned, usageCount(only())], ['新名称', true, 13]);
});

test('连续开关两个首页模块，两次都生效', async () => {
  const hide = (module: HomeModule) => library.updateSettings(({ homeModules }) => ({
    homeModules: homeModules.map((item) => (item.module === module ? { ...item, isVisible: false } : item)),
  }));
  await Promise.all([hide('totals'), hide('perUse')]);
  const hidden = library.state.settings.homeModules.filter((item) => !item.isVisible);
  assert.deepEqual(hidden.map((item) => item.module), ['totals', 'perUse']);
});

test('连点两次上移，移动两位；随后修改名称不影响顺序', async () => {
  const id = PRESET_CATEGORIES[3]!.id;
  await Promise.all([
    library.moveCategory(id, -1),
    library.moveCategory(id, -1),
    library.saveCategory(id, { name: '影音', symbol: 'tag', colorHex: '000000' }),
  ]);
  assert.equal(library.state.categories[1]?.name, '影音');
  assert.deepEqual(library.state.categories.map((category) => category.sortOrder), PRESET_CATEGORIES.map((_, index) => index));
});

test('刚恢复的物品不会随回收站一起清空', async () => {
  await library.create(richAsset());
  await library.create(makeAsset('另一件'));
  const ids = library.state.assets.map((asset) => asset.id);
  await Promise.all(ids.map((id) => library.moveToTrash(id)));
  await Promise.all([library.restoreFromTrash(ids[0]!), library.deletePermanently(ids)]);
  assert.equal(only().name, '相机');
});

test('已经删除的分类和费用不能再修改，不会重新出现', async () => {
  await library.create(richAsset());
  const { id, expenses: [expense] } = only();
  const camera = presetCategoryId('camera');
  const results = await Promise.allSettled([
    library.deleteCategory(camera), library.saveCategory(camera, instrument),
    library.deleteExpense(id, expense!.id), library.saveExpense(id, expense!.id, expense!),
  ]);
  assert.deepEqual(results.map((result) => result.status), ['fulfilled', 'rejected', 'fulfilled', 'rejected']);
  assert.equal(library.state.categories.length, PRESET_CATEGORIES.length - 1);
  assert.equal(only().expenses.length, 0);
});

test('改完立刻复制或导出，用的是改动之后的内容', async () => {
  await library.create(richAsset());
  const { id } = only();
  const [, copyID, backup] = await Promise.all([
    library.update(id, (asset) => ({ ...asset, name: '新名称' })),
    library.duplicate(id, (name) => `${name} 副本`),
    makeBackup(),
  ]);
  assert.equal(assetBy(copyID).name, '新名称 副本');
  assert.deepEqual(backup.assets.map((asset) => asset.name), ['新名称', '新名称 副本']);
});

test('导出期间换图片、删物品，备份仍是开始时的完整内容', async () => {
  await library.create(richAsset(), photo);
  await library.create(makeAsset('另一件'), 'data:image/jpeg;base64,/9j/4AAQ');
  const before = library.state;
  const parts: string[] = [];
  for await (const part of library.exportBackup()) {
    parts.push(part);
    if (parts.length > 1) continue;
    // 图片还没有读取。连续保存两次，旧图片就不再需要用于恢复了。
    await library.update(before.assets[0]!.id, (asset) => asset, null);
    await library.moveToTrash(before.assets[1]!.id);
    await library.deletePermanently([before.assets[1]!.id]);
    await library.updateSettings({ theme: 'light' });
  }
  const backup = decodeBackup(parts.join(''));
  assert.deepEqual(backup.assets, before.assets);
  assert.deepEqual([...backup.images.values()], ['iVBORw0KGgo=', '/9j/4AAQ']);
  assert.deepEqual(imageFiles(), [], '导出完就删掉，不等下次保存：用户以为照片已经不在手机上了');
});

test('刚打开就导出，不会删掉恢复时可能要用的图片', async () => {
  await library.create(richAsset(), photo);
  await library.update(only().id, (asset) => asset, 'data:image/jpeg;base64,/9j/4AAQ');
  const saved = imageFiles();
  assert.equal(saved.length, 2, '上一次保存的内容仍引用旧图片');
  library = new Library(files, await reopen());
  await makeBackup();
  assert.deepEqual(imageFiles(), saved);
});

test('导出完清理图片时，不会删掉正在保存的新图片', async () => {
  await library.create(richAsset(), photo);
  const write = files.write.bind(files);
  let finishSaving = (): void => undefined;
  files.write = async (name, content) => {
    if (name === LIBRARY_FILE) await new Promise<void>((resolve) => { finishSaving = resolve; });
    return write(name, content);
  };
  const parts = library.exportBackup();
  await parts.next();
  // 新图片已经写入，引用它的内容还没有写完。这时导出结束了。
  const newPhoto = 'data:image/jpeg;base64,/9j/4AAQ';
  const saving = library.update(only().id, (asset) => asset, newPhoto);
  const exporting = collect(parts);
  await new Promise(setImmediate);
  finishSaving();
  await Promise.all([saving, exporting]);
  assert.equal(await library.image(only().id), newPhoto);
});

test('导出时一次只读取一张图片，不会把全部图片同时放进内存', async () => {
  for (const name of ['甲', '乙', '丙']) await library.create(makeAsset(name), photo);
  const read = files.read.bind(files);
  let unsent = 0;
  let most = 0;
  files.read = async (name) => {
    unsent += 1;
    most = Math.max(most, unsent);
    return read(name);
  };
  for await (const part of library.exportBackup()) if (part.includes('iVBOR')) unsent -= 1;
  assert.deepEqual([most, unsent], [1, 0]);
});

// 写入的内容下次必须能读出来

test('覆盖导入没有设置的备份后，默认分类不会指向不存在的分类', async () => {
  await library.saveCategory(null, instrument);
  const custom = library.state.categories.at(-1)!.id;
  const backup = { ...await makeBackup(), settings: null, categories: PRESET_CATEGORIES };
  await library.updateSettings({ defaultCategoryID: custom });
  await library.replaceAll(backup);
  assert.equal(library.state.settings.defaultCategoryID, null);
});

test('已保存的数据里默认分类不存在时，读取后改为未分类', async () => {
  const state = emptyLibrary();
  files.files.set(LIBRARY_FILE, encodeLibrary({ ...state, settings: { ...state.settings, defaultCategoryID: newId() } }));
  assert.equal((await reopen()).settings.defaultCategoryID, null);
});

test('保存前先读一遍，读不回来的内容不会写入', async () => {
  await library.create(richAsset());
  const before = library.state;
  // 换算成 UTC 后是公元 10000 年，toISOString() 得到的格式无法再读取。
  const usage = [createUsage({ day: today, createdAt: '+010000-01-01T00:00:00.000Z' })];
  await assert.rejects(library.update(only().id, (asset) => ({ ...asset, usage })));
  assert.equal(library.state, before);
  assert.deepEqual(await reopen(), before);
});

test('备份里的排序值再极端，之后也能继续新增物品和分类', async () => {
  const extreme = { ...await makeBackup(), assets: [makeAsset('极端', { sortWeight: -Number.MAX_SAFE_INTEGER })] };
  const categories = extreme.categories.map((category) => ({ ...category, sortOrder: Number.MAX_SAFE_INTEGER }));
  await library.replaceAll(await readBack(encodeBackup({ ...extreme, categories })));
  await library.create(makeAsset('新物品'));
  await library.saveCategory(null, instrument);
  const { assets, categories: saved } = await reopen();
  assert.deepEqual(customOrder(assets).map((asset) => asset.name).toSorted(), ['新物品', '极端'].toSorted());
  assert.equal(saved.at(-1)?.name, '乐器');
});

test('会让数据无法读取的操作被拒绝，已有数据不变', async () => {
  await library.create(richAsset());
  const before = library.state;
  const { id, expenses } = only();
  // 分类不存在、退役早于购入、费用编号与本地物品重复。
  await assert.rejects(library.update(id, (asset) => ({ ...asset, categoryID: newId() })));
  await assert.rejects(library.retire(id, day('2000-01-01')));
  const backup = await makeBackup();
  await assert.rejects(library.merge({ ...backup, assets: [makeAsset('冲突', { expenses })] }));
  assert.equal(library.state, before);
  assert.deepEqual(await reopen(), before);
});
