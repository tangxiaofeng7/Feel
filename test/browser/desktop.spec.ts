import { expect, test } from './support/app.ts';
import { idOf, TYPICAL } from './support/data.ts';

// 用鼠标和键盘操作时特有的问题。

test.use({ viewport: { width: 1280, height: 800 }, saved: { assets: TYPICAL } });

test.describe('弹出面板', () => {
  test.beforeEach(async ({ app }) => {
    await app.goTo(`asset/${idOf(2)}`);
    await app.button('添加费用').click();
    await app.sheet.getByLabel('备注').fill('一段较长的备注文字');
  });

  test('从面板内拖到面板外松手，不会关闭', async ({ app, page }) => {
    const box = (await app.sheet.getByLabel('备注').boundingBox())!;
    await page.mouse.move(box.x + box.width - 10, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(20, 300, { steps: 5 });
    await page.mouse.up();
    await expect(app.sheet.getByLabel('备注')).toHaveValue('一段较长的备注文字');
  });

  test('从面板外拖到面板内松手，也不会关闭', async ({ app, page }) => {
    const box = (await app.sheet.getByLabel('备注').boundingBox())!;
    await page.mouse.move(20, 300);
    await page.mouse.down();
    await page.mouse.move(box.x + 10, box.y + 10, { steps: 5 });
    await page.mouse.up();
    await expect(app.sheet.getByLabel('备注')).toHaveValue('一段较长的备注文字');
  });

  test('点面板外面或按 Esc 可以关闭', async ({ app, page }) => {
    await page.mouse.click(20, 300);
    await expect(app.sheet).toHaveCount(0);
    await app.button('添加费用').click();
    await page.keyboard.press('Escape');
    await expect(app.sheet).toHaveCount(0);
  });

  test('按回车提交', async ({ app, page }) => {
    await app.sheet.getByLabel('金额').fill('10');
    await page.keyboard.press('Enter');
    await expect(app.value('附加费用合计')).toHaveText('¥10.00');
  });
});

test('浏览器的后退和前进', async ({ app, page }) => {
  await app.openAsset('沙发');
  await page.goBack();
  await expect(app.title).toHaveText('资产');
  await page.goForward();
  await expect(app.title).toHaveText('沙发');
});

test('只用键盘也能操作主要流程', async ({ app, page }) => {
  await app.page.getByRole('link', { name: '添加物品' }).focus();
  await page.keyboard.press('Enter');
  await expect(app.title).toHaveText('添加物品');
  await app.field('名称').focus();
  await page.keyboard.type('键盘');
  await app.field('购入价格').focus();
  await page.keyboard.type('99');
  await app.button('保存').focus();
  await page.keyboard.press('Enter');
  await expect(app.tileNames.first()).toHaveText('键盘');
});
