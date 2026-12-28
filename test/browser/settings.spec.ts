import { expect, test } from './support/app.ts';
import { TYPICAL } from './support/data.ts';

const DARK = 'rgb(13, 14, 16)';
const LIGHT = 'rgb(243, 244, 239)';

test.describe('外观', () => {
  test('主题切换后立即生效，并告诉外壳状态栏该用什么颜色', async ({ app, shell, page }) => {
    const body = page.locator('body');
    await expect(body).toHaveCSS('background-color', DARK);
    await app.goTo('appearance');
    await app.option('主题', '浅色').click();
    await expect(body).toHaveCSS('background-color', LIGHT);
    await expect.poll(() => shell.isDark).toBe(false);
    await app.restart();
    await expect(body, '重新打开后保持').toHaveCSS('background-color', LIGHT);
  });

  test('跟随系统时，系统切换后立即改变', async ({ app, page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await app.goTo('appearance');
    await app.option('主题', '跟随系统').click();
    await expect(page.locator('body')).toHaveCSS('background-color', LIGHT);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('body')).toHaveCSS('background-color', DARK);
  });

  test('强调色', async ({ app, page }) => {
    await app.goTo('appearance');
    const colors = { 天空蓝: 'sky', 琥珀黄: 'amber', 珊瑚红: 'coral', 雾紫: 'violet', 荧光绿: 'neonGreen' };
    for (const [name, accent] of Object.entries(colors)) {
      await app.button(name).click();
      await expect(app.button(name)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('html')).toHaveAttribute('data-accent', accent);
    }
  });
});

test.describe('首页与列表', () => {
  test.use({ saved: { assets: TYPICAL } });

  test('图片样式和信息密度', async ({ app, page }) => {
    await expect(page.locator('.is-sticker').first()).toBeVisible();
    await app.goTo('appearance');
    await app.option('图片样式', '平整').click();
    await app.option('信息密度', '紧凑').click();
    await app.goTo('home');
    await expect(page.locator('.is-sticker')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
  });

  test('隐藏模块并调整顺序', async ({ app, page }) => {
    await app.goTo('home-settings');
    await app.field('按次物品汇总').uncheck();
    const categories = page.locator('.reorder-row', { hasText: '分类筛选' }).getByRole('button', { name: '上移' });
    for (let step = 0; step < 3; step += 1) await categories.click();
    await expect(categories, '已经在最前面').toBeDisabled();
    await app.goTo('home');
    await expect(app.metric('平均单次成本')).toHaveCount(0);
    await expect(app.content.locator('> *').first()).toHaveAttribute('aria-label', '分类');
  });

  test('“全部”中不显示已退役和已卖出，明确筛选时仍能看到', async ({ app }) => {
    await app.goTo('home-settings');
    await app.field('在“全部”中显示已退役').uncheck();
    await app.field('在“全部”中显示已卖出').uncheck();
    await app.goTo('home');
    await expect(app.tileNames).toHaveText(['汽车', '沙发', '相机']);
    await app.option('状态', '已退役').click();
    await expect(app.tileNames).toHaveText(['旧手机']);
  });
});

test.describe('计算与金额', () => {
  test.use({ saved: { assets: TYPICAL } });

  test('不计入购入当天', async ({ app }) => {
    await app.goTo('calculation');
    await app.option('购入当天', '不计入').click();
    await app.openAsset('沙发');
    await expect(app.value('持有天数')).toHaveText('18 天');
    // 3000 ÷ 18
    await expect(app.metric('日均成本')).toHaveText('¥166.67');
  });

  test('总资产的范围和计价方式', async ({ app }) => {
    // 相机 7000 + 沙发估值 2000 + 汽车 20000
    await expect(app.metric('总资产')).toHaveText('¥29,000.00');
    await app.goTo('calculation');
    await app.option('总资产范围', '全部未卖出').click();
    await app.goTo('home');
    await expect(app.metric('总资产'), '加上已退役的 1000').toHaveText('¥30,000.00');
    await app.goTo('calculation');
    await app.option('物品计价', '购入价格').click();
    await app.goTo('home');
    await expect(app.metric('总资产'), '沙发改按 3000 计').toHaveText('¥31,000.00');
  });

  test('币种和小数位', async ({ app }) => {
    await app.goTo('calculation');
    await app.select('币种').selectOption('USD');
    await app.option('小数位', '0').click();
    await expect(app.value('示例')).toHaveText('$12,346');
    await app.goTo('home');
    await expect(app.metric('总资产')).toHaveText('$29,000');
    await expect(app.metric('总日均成本'), '单位成本至少两位小数').toHaveText('$157.89');
  });
});

test.describe('分类管理', () => {
  test.use({ saved: { assets: TYPICAL } });

  test('新增、排序、改名和删除', async ({ app, page }) => {
    const rows = page.locator('.reorder-row .row-text');
    await app.goTo('categories');
    await app.button('新增分类').click();
    await app.field('名称').fill('乐器');
    await app.button('吉他').click();
    await app.button('紫色').click();
    await app.sheet.getByRole('button', { name: '保存' }).click();
    await expect(rows.last()).toHaveText('乐器');
    await page.locator('.reorder-row').last().getByRole('button', { name: '上移' }).click();
    await expect(rows.nth(-2)).toHaveText('乐器');

    await page.getByRole('button', { name: /^数码/ }).click();
    await app.field('名称').fill('电子');
    await app.sheet.getByRole('button', { name: '保存' }).click();
    await expect(rows.first()).toHaveText('电子');

    await page.getByRole('button', { name: /^电子/ }).click();
    await app.sheet.getByRole('button', { name: '删除' }).click();
    await expect(app.sheet).toContainText('删除分类“电子”？');
    await app.sheet.getByRole('button', { name: '删除' }).click();
    await expect(rows.first()).toHaveText('桌面设备');
    await app.openAsset('旧手机');
    await expect(app.value('分类')).toHaveText('未分类');
  });
});

test('关于页显示版本、协议和仓库', async ({ app, page }) => {
  await app.goTo('settings');
  await expect(app.value('版本')).toHaveText(process.env['npm_package_version'] ?? /^\d+\.\d+\.\d+$/);
  await expect(app.value('开源协议')).toHaveText('MIT');
  await expect(page.getByRole('link', { name: 'GitHub 仓库' })).toHaveAttribute('href', /^https:\/\/github\.com\//);
});
