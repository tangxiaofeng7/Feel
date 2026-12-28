import { readFileSync } from 'node:fs';
import { expect, test, type App } from './support/app.ts';
import { asset, idOf, store, TYPICAL } from './support/data.ts';

// 数据安全：读写失败、文件损坏，以及备份和恢复。

const LIBRARY = 'library.json';
const photo = `data:image/jpeg;base64,${readFileSync('test/browser/support/photo.jpg').toString('base64')}`;

const exported = async (app: App, button: string): Promise<string> => {
  const count = app.shell.exports.length;
  await app.button(button).click();
  await expect.poll(() => app.shell.exports.length).toBe(count + 1);
  return app.shell.exports.at(-1)!.text;
};

test.describe('手机无法读写文件时', () => {
  // 打开 App 之前就要设置好失败，因此不使用 app。
  test('读取失败时说明原因，不当作没有数据，也不写入任何内容', async ({ page, shell }) => {
    store(shell, { assets: TYPICAL });
    const before = new Map(shell.files);
    shell.failure = ({ op }) => (op === 'read' ? 'Input/output error' : null);
    await page.goto('https://feel.invalid/index.html');
    await expect(page.getByRole('heading', { name: '无法打开数据' })).toBeVisible();
    await expect(page.locator('#app')).toContainText('Input/output error');
    await expect(page.locator('#app')).not.toContainText('还没有物品');
    expect(shell.files).toEqual(before);
  });

  test.describe(() => {
    test.use({ saved: { assets: TYPICAL } });
    test('保存失败时提示原因，界面和文件都保持原样，之后可以重试', async ({ app, shell }) => {
      const before = shell.files.get(LIBRARY);
      shell.failure = ({ op }) => (op === 'write' ? 'No space left on device' : null);
      await app.openAsset('沙发');
      await app.chooseFromMenu('归档');
      await expect(app.sheet).toContainText('操作没有完成，数据未改动：No space left on device');
      await app.button('好').click();
      await expect(app.content).not.toContainText('归档的物品');
      expect(shell.files.get(LIBRARY)).toBe(before);
      shell.failure = () => null;
      await app.chooseFromMenu('归档');
      await expect(app.content).toContainText('归档的物品');
    });
  });
});

test.describe('数据文件有问题时', () => {
  test('主文件损坏，恢复上一次的内容并告知用户', async ({ page, shell }) => {
    store(shell, { assets: TYPICAL });
    shell.files.set('library.previous.json', shell.files.get(LIBRARY)!);
    shell.files.set(LIBRARY, '{"format":"feel.lib');
    await page.goto('https://feel.invalid/index.html');
    await expect(page.locator('dialog[open]')).toContainText('已恢复到前一次的内容');
    await page.getByRole('button', { name: '好' }).click();
    await expect(page.locator('.tile')).toHaveCount(5);
    expect(shell.files.get('library.damaged.json')).toBe('{"format":"feel.lib');
  });

  test('由更新版本保存的数据不会被改动', async ({ page, shell }) => {
    const newer = '{"format":"feel.library","version":99}';
    shell.files.set(LIBRARY, newer);
    await page.goto('https://feel.invalid/index.html');
    await expect(page.locator('#app')).toContainText('请先升级 App');
    expect([...shell.files]).toEqual([[LIBRARY, newer]]);
  });
});

test.describe('备份里有不认识的分类代号时', () => {
  // constructor 是每个对象都有的属性，直接用它查表会得到一个函数。
  const category = { id: idOf(900), name: '', symbol: 'constructor', colorHex: 'xyz', sortOrder: 0, presetKey: 'constructor' };
  test.use({ saved: { categories: [category], assets: [asset(1, '相机', '100', '2026-12-01', { categoryID: category.id })] } });

  test('显示默认图标和“未分类”，搜索正常', async ({ app }) => {
    await expect(app.tiles.locator('.asset-image svg')).toBeVisible();
    await app.field('搜索名称、分类、标签、备注').fill('未分类');
    await expect(app.tileNames).toHaveText(['相机']);
  });
});

test.describe('导出带有很多图片的备份', () => {
  const data = photo.slice(photo.indexOf(',') + 1);
  test.use({ saved: { assets: TYPICAL, images: { [idOf(1)]: photo, [idOf(2)]: photo, [idOf(3)]: photo } } });
  const imagesIn = (text: string) => text.split(data).length - 1;

  // 安卓给一个 App 的内存通常只有 192 到 256 MB。整份内容放进一条消息，二十几张图片就会超出，点了导出没有任何反应。
  test('分几次交给手机，每次最多一张图片', async ({ app, shell }) => {
    await app.goTo('backup');
    const text = await exported(app, '导出完整备份（JSON）');
    expect(shell.exports[0]!.parts.map(imagesIn).filter((count) => count > 0)).toEqual([1, 1, 1]);
    expect(imagesIn(text)).toBe(3);
  });

  test('期间显示正在处理，不能重复点击；中途失败时说明原因，之后可以重试', async ({ app, shell }) => {
    await app.goTo('backup');
    shell.pause();
    await app.button('导出完整备份（JSON）').click();
    await expect(app.content).toContainText('正在处理…');
    await expect(app.button('导出物品清单（CSV）')).toBeDisabled();
    shell.failure = (request) => (request.op === 'prepare' && !request.isFirst ? 'No space left on device' : null);
    await shell.resume();
    await expect(app.sheet).toContainText('导出失败：No space left on device');
    await app.button('好').click();
    expect(shell.exports).toHaveLength(0);
    shell.failure = () => null;
    expect(imagesIn(await exported(app, '导出完整备份（JSON）'))).toBe(3);
  });
});

test.describe('备份与恢复', () => {
  test.use({
    saved: {
      assets: TYPICAL.map((asset) => (asset.name === '沙发' ? { ...asset, name: '沙发,"旧"', note: '=1+1' } : asset)),
      settings: { theme: 'light' }, images: { [idOf(1)]: photo },
    },
  });

  const importFile = (app: App, text: string) => app.field('从备份恢复')
    .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  const without = (text: string, key: string): unknown => ({ ...JSON.parse(text) as object, [key]: null });

  test('导出、清空、恢复，再次导出的内容完全相同', async ({ app }) => {
    await app.goTo('backup');
    const backup = await exported(app, '导出完整备份（JSON）');
    const content = JSON.parse(backup) as { assets: { purchasePrice: unknown }[]; images: { data: string }[]; settings: object };
    expect(content.assets).toHaveLength(TYPICAL.length);
    expect(content.assets[0]!.purchasePrice, '金额是字符串，不经过浮点数').toBe('7000');
    expect(content.images.map((image) => `data:image/jpeg;base64,${image.data}`)).toEqual([photo]);

    await app.button('清空全部数据').click();
    await app.button('继续').click();
    await expect(app.sheet).toContainText('确定要清空吗');
    await app.sheet.getByRole('button', { name: '清空全部数据' }).click();
    await expect(app.sheet).toContainText('数据已清空');
    await app.button('好').click();
    expect([...app.shell.files.values()].join('')).not.toContain('相机');

    await importFile(app, backup);
    await expect(app.value('物品与心愿')).toHaveText('8');
    await expect(app.value('图片')).toHaveText('1');
    await app.button('覆盖现有数据').click();
    await app.sheet.getByRole('button', { name: '覆盖现有数据' }).click();
    await expect(app.sheet).toContainText('导入完成');
    await app.button('好').click();
    expect(without(await exported(app, '导出完整备份（JSON）'), 'exportedAt')).toEqual(without(backup, 'exportedAt'));
  });

  test('合并时较新的一方胜出，不删除本地物品', async ({ app }) => {
    await app.goTo('backup');
    const backup = JSON.parse(await exported(app, '导出完整备份（JSON）')) as { assets: { name: string; updatedAt: string }[] };
    await app.add({ 名称: '仅在本机', 购入价格: '1' });
    const newer = backup.assets.map((item) =>
      (item.name === '相机' ? { ...item, name: '相机二代', updatedAt: '2027-01-01T00:00:00.000Z' } : item));
    await app.goTo('backup');
    await importFile(app, JSON.stringify({ ...backup, assets: newer }));
    await expect(app.sheet).toContainText('新增 0 件，更新 1 件，跳过 7 件');
    await app.button('合并到现有数据').click();
    await expect(app.sheet).toContainText('导入完成');
    await app.button('好').click();
    await app.goTo('home');
    await expect(app.tileNames.filter({ hasText: /相机二代|仅在本机/ })).toHaveCount(2);
    await expect(app.tiles).toHaveCount(6);
  });

  test('不合格的文件不会改动任何数据', async ({ app, shell }) => {
    await app.goTo('backup');
    const backup = await exported(app, '导出完整备份（JSON）');
    const before = shell.files.get(LIBRARY);
    const cases = {
      'not json': '无法读取这个文件',
      '{"a":1}': '这不是 Feel 的备份文件',
      [backup.replace('"version": 1', '"version": 99')]: '来自更新版本',
      [backup.replace('"7000"', '"x7"')]: '无法读取这个文件',
      [backup.replace('"purchasePrice": "3000"', '"purchasePrice": "-1"')]: '“沙发,"旧"”的数据无效',
    };
    for (const [text, message] of Object.entries(cases)) {
      await importFile(app, text);
      await expect(app.sheet).toContainText(message);
      await app.button('好').click();
    }
    expect(shell.files.get(LIBRARY)).toBe(before);
  });

  test('CSV 可以用 Excel 打开中文，且不会执行公式', async ({ app }) => {
    await app.goTo('backup');
    const csv = await exported(app, '导出物品清单（CSV）');
    expect(csv.codePointAt(0)).toBe(0xfeff);
    expect(csv).toContain('"沙发,""旧"""');
    expect(csv).toContain(",'=1+1\r\n");
    expect(csv.trim().split('\r\n'), '表头加 7 件，回收站里的不导出').toHaveLength(8);
    expect(app.shell.exports.at(-1)).toMatchObject({ name: 'Feel-2026-12-28.csv', mime: 'text/csv' });
  });
});
