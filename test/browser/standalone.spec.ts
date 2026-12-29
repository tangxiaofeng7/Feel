import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './support/app.ts';

/**
 * 双击就能打开的单文件版 build/Feel.html。它没有外壳，数据保存在浏览器的 IndexedDB 里。
 * 其他测试都在模拟的手机外壳里运行，这里只检查两者不同的部分。
 */
const FILE = new URL('../../build/Feel.html', import.meta.url).href;

const open = async (page: Page) => {
  await page.goto(FILE);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('资产');
};
const add = async (page: Page, name: string) => {
  await page.getByRole('link', { name: '添加物品' }).click();
  await page.getByLabel('名称', { exact: true }).fill(name);
  await page.getByLabel('购入价格', { exact: true }).fill('100');
  await page.getByRole('button', { name: '保存' }).click();
};
const names = (page: Page) => page.locator('.tile-name');

test('可以直接打开使用，不联网，导出的文件能重新导入', async ({ page, problems }) => {
  await open(page);
  await add(page, '相机');
  await expect(names(page)).toHaveText(['相机']);
  await page.goto(`${FILE}#/backup`);
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: '导出完整备份（JSON）' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('Feel-2026-12-28.json');
  const backup = await readFile(await download.path(), 'utf8');
  await page.getByLabel('从备份恢复').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  await expect(page.locator('dialog[open]')).toContainText('跳过 1 件');
  expect(problems).toEqual([]);
});

test('关闭网页后重新打开，数据仍在', async ({ page, context }) => {
  await open(page);
  await add(page, '相机');
  await expect(names(page)).toHaveText(['相机']);
  await page.close();
  const reopened = await context.newPage();
  await open(reopened);
  await expect(names(reopened)).toHaveText(['相机']);
});

test('另一个标签页改过数据后，旧标签页不会把改动盖掉', async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await open(other);
  await add(other, '另一页添加的');
  await expect(names(other)).toHaveText(['另一页添加的']);

  await add(page, '本页添加的');
  await expect(page.locator('dialog[open]')).toContainText('数据已在另一个标签页中修改。请刷新本页');
  await page.getByRole('button', { name: '好' }).click();
  await expect(page.getByLabel('名称', { exact: true }), '刚才的输入还在').toHaveValue('本页添加的');

  await open(page);
  await page.reload();
  await expect(names(page)).toHaveText(['另一页添加的']);
  await add(page, '本页添加的');
  await expect(names(page)).toHaveCount(2);
});

test('另一个标签页换过图片后，旧标签页不会导出缺少图片的备份', async ({ page, context }) => {
  // 处理图片期间不能保存，随后点“保存”时会自动等到处理完。
  const pickPhoto = (tab: Page) =>
    tab.getByLabel('从相册选择').or(tab.getByLabel('更换图片')).setInputFiles('test/browser/support/photo.jpg');
  await page.clock.resume();
  await open(page);
  await page.getByRole('link', { name: '添加物品' }).click();
  await pickPhoto(page);
  await page.getByLabel('名称', { exact: true }).fill('带图');
  await page.getByLabel('购入价格', { exact: true }).fill('100');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.tile img')).toBeVisible();

  const other = await context.newPage();
  await open(other);
  // 换图片后再保存一次，旧图片这时才会被清理。
  await other.getByRole('link', { name: '带图' }).click();
  await other.getByRole('button', { name: '编辑' }).click();
  await pickPhoto(other);
  await other.getByRole('button', { name: '保存' }).click();
  await expect(other.locator('.detail-image img')).toBeVisible();
  await other.getByRole('button', { name: '退役' }).click();
  await other.locator('dialog').getByRole('button', { name: '保存' }).click();
  await expect(other.locator('.detail-badges')).toContainText('已退役');

  await page.goto(`${FILE}#/backup`);
  await page.getByRole('button', { name: '导出完整备份（JSON）' }).click();
  await expect(page.locator('dialog[open]')).toContainText('导出失败：数据已在另一个标签页中修改');
});

test('网页版和安装包都带有自己和第三方依赖的协议全文', async () => {
  const text = (name: string) => readFile(new URL(`../../${name}`, import.meta.url), 'utf8');
  const { dependencies } = JSON.parse(await text('package.json')) as { dependencies: Record<string, string> };
  // 安装包里的网页就是 dist 里的文件。
  for (const copy of ['build/Feel.html', 'dist/app.js']) {
    const content = await text(copy);
    for (const name of ['LICENSE', ...Object.keys(dependencies).map((dependency) => `node_modules/${dependency}/LICENSE`)]) {
      expect(content.includes((await text(name)).trim()), `${copy} 里没有 ${name} 的内容`).toBe(true);
    }
  }
});

test('页面只允许执行自己的脚本，不能访问任何网络地址', async () => {
  const html = await readFile(fileURLToPath(FILE), 'utf8');
  const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1];
  expect(policy?.replace(/'sha256-[A-Za-z0-9+/]{43}='/, '<脚本的校验和>')).toBe(
    "default-src 'none'; script-src <脚本的校验和>; style-src 'self' 'unsafe-inline'; "
    + "img-src 'self' data: blob:; base-uri 'none'; form-action 'none'",
  );
});
