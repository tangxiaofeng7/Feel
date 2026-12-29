import { expect, test, type App } from './support/app.ts';
import { asset, day, dec, photo, TYPICAL } from './support/data.ts';
import { presetCategoryId } from '../../src/core/models.ts';

const digital = presetCategoryId('digital');
const ASSETS = [
  asset(1, '背包', '300', '2026-12-01', { categoryID: presetCategoryId('clothing'), tags: ['旅行'] }),
  asset(2, '相机', '9000', '2026-06-01', { categoryID: presetCategoryId('camera'), note: '索尼微单' }),
  asset(3, 'iPhone 9', '4000', '2025-01-01', { categoryID: digital, status: 'retired', retiredDay: day('2025-02-01') }),
  asset(4, 'iPhone 12', '5000', '2026-12-20', { categoryID: digital }),
  asset(5, '旧电脑', '6000', '2024-01-01', {
    categoryID: digital, status: 'sold', soldDay: day('2024-12-31'), soldPrice: dec('1000'),
  }),
];

test.describe('查找物品', () => {
  test.use({ saved: { assets: ASSETS } });

  test('搜索名称、分类、标签和备注', async ({ app }) => {
    const search = app.field('搜索名称、分类、标签、备注');
    const cases = { iphone: ['iPhone 12', 'iPhone 9'], 摄影: ['相机'], 旅行: ['背包'], 索尼: ['相机'] };
    for (const [text, names] of Object.entries(cases)) {
      await search.fill(text);
      await expect(app.tileNames, text).toHaveText(names);
    }
    await search.fill('没有这样的东西');
    await expect(app.content).toContainText('没有符合条件的物品');
  });

  test('按状态和分类筛选，回到首页时保留', async ({ app }) => {
    for (const [status, count] of [['服役中', 3], ['已退役', 1], ['已卖出', 1], ['全部', 5]] as const) {
      await app.option('状态', status).click();
      await expect(app.tiles, status).toHaveCount(count);
    }
    await app.option('分类', '数码').click();
    await expect(app.tiles).toHaveCount(3);
    await app.goTo('settings');
    await app.goTo('home');
    await expect(app.tiles).toHaveCount(3);
    await app.button('全部分类').click();
    await expect(app.tiles).toHaveCount(5);
  });

  // 日均成本：5000÷9、4000÷32、9000÷211、5000÷366、300÷28
  const DESCENDING = {
    购入日期: ['iPhone 12', '背包', '相机', 'iPhone 9', '旧电脑'],
    购入价格: ['相机', '旧电脑', 'iPhone 12', 'iPhone 9', '背包'],
    日均成本: ['iPhone 12', 'iPhone 9', '相机', '旧电脑', '背包'],
    持有天数: ['旧电脑', '相机', 'iPhone 9', '背包', 'iPhone 12'],
    // 中文按拼音，数字按大小。
    名称: ['iPhone 12', 'iPhone 9', '相机', '旧电脑', '背包'],
  };
  for (const [sort, names] of Object.entries(DESCENDING)) {
    test(`按${sort}排序，两个方向相反`, async ({ app }) => {
      await app.page.locator('.sort-button').click();
      await app.sheet.getByRole('button', { name: sort, exact: true }).click();
      await app.option('顺序', '升序').click();
      await expect(app.tileNames).toHaveText([...names].reverse());
      await app.option('顺序', '降序').click();
      await expect(app.tileNames).toHaveText(names);
      await app.button('完成').click();
      await app.page.reload();
      await expect(app.tileNames, '重新打开后保持').toHaveText(names);
    });
  }

  test('自定义顺序：移动后保存，置顶始终在最前', async ({ app }) => {
    await app.goTo('home-settings');
    await app.select('默认排序').selectOption({ label: '自定义排序' });
    await app.goTo('reorder');
    const rows = app.page.locator('.reorder-row .row-text');
    const before = await rows.allInnerTexts();
    await app.page.locator('.reorder-row').nth(2).getByRole('button', { name: '上移' }).click();
    const after = [before[0]!, before[2]!, before[1]!, before[3]!, before[4]!];
    await expect(rows).toHaveText(after);
    await app.goTo('home');
    await expect(app.tileNames).toHaveText(after);

    await app.openAsset(after[4]!);
    await app.chooseFromMenu('置顶');
    await app.goTo('home');
    await expect(app.tileNames.first()).toHaveText(after[4]!);
    // 置顶的物品和其他物品各自排序，交界处不能互相越过。
    await app.goTo('reorder');
    await expect(app.page.locator('.reorder-row').nth(0).getByRole('button', { name: '下移' })).toBeDisabled();
    await expect(app.page.locator('.reorder-row').nth(1).getByRole('button', { name: '上移' })).toBeDisabled();
  });

  test('卡片和列表两种布局', async ({ app }) => {
    await app.button('切换为列表').click();
    await expect(app.page.locator('.tiles.is-list')).toBeVisible();
    await app.page.reload();
    await expect(app.page.locator('.tiles.is-list')).toBeVisible();
  });
});

test.describe('趋势统计', () => {
  test.use({ saved: { assets: TYPICAL } });
  test.beforeEach(({ app }) => app.goTo('statistics'));

  test('本月变动', async ({ app }) => {
    await expect(app.card('本月').locator('.metric strong')).toHaveText(['3', '1', '1']);
    // 沙发 3000 + 旧手机 1000 + 汽车 20000
    await expect(app.value('新增金额')).toHaveText('¥24,000.00');
    await expect(app.value('卖出收回')).toHaveText('¥1,200.00');
  });

  test('分类占比按估值计算', async ({ app }) => {
    const shares = app.card('分类占比').getByRole('listitem');
    await expect(shares).toHaveText([/每日通勤.*¥20,000\.00.*69%/, /摄影器材.*¥7,000\.00.*24%/, /家居家电.*¥2,000\.00.*7%/]);
  });

  test('排行只含按天计算的服役中物品，可以点进详情', async ({ app }) => {
    const rows = app.card('日均成本最高').getByRole('link');
    await expect(rows).toHaveText([/沙发.*¥157\.89/]);
    await rows.click();
    await expect(app.title).toHaveText('沙发');
  });

  test('提示闲置和单次成本偏高的物品', async ({ app }) => {
    await expect(app.card('值得留意').getByRole('link')).toHaveText([
      /相机.*已经 330 天没有使用记录/, /相机.*单次成本偏高：¥2,400\.00/,
    ]);
  });

  test('走势终点是今天，可以用键盘和指针查看过去', async ({ app, page }) => {
    const chart = page.getByRole('slider', { name: '总资产' });
    for (const range of ['30 天', '90 天', '1 年', '全部']) {
      await app.option('变化趋势', range).click();
      await expect(chart, range).toHaveAttribute('aria-valuetext', '2026年12月28日 ¥29,000.00');
    }
    await app.option('变化趋势', '30 天').click();
    await chart.focus();
    for (let step = 0; step < 23; step += 1) await page.keyboard.press('ArrowLeft');
    // 那天沙发和汽车还没买，旧手机和平板都还在用：7000 + 1000 + 2000
    await expect(chart).toHaveAttribute('aria-valuetext', '2026年12月5日 ¥10,000.00');
    const box = (await chart.boundingBox())!;
    await page.mouse.move(box.x + 2, box.y + 20);
    await expect(chart).toHaveAttribute('aria-valuetext', /^2026年11月29日/);
  });
});

test('没有数据时趋势页给出说明', async ({ app }) => {
  await app.goTo('statistics');
  await expect(app.content).toContainText('还没有可统计的数据');
});

test.describe('心愿清单', () => {
  test('先试算，再转为正式资产', async ({ app }) => {
    await app.goTo('wishlist');
    await expect(app.content).toContainText('还没有心愿');
    await app.goTo('new-wish');
    // 5 年按 1826 天计；7305 ÷ 4 需要 1827 天，差一天达不到。
    await app.fill({ 名称: '相机', 预计价格: '7305', 目标: '4', 预计使用年限: '5' });
    await expect(app.value('用 5 年的日均成本')).toHaveText('¥4.00');
    await expect(app.value('降到 ¥4.00/天需要')).toHaveText('1827 天');
    await expect(app.content).toContainText('预计年限内达不到目标');
    await app.save();
    await expect(app.title).toHaveText('心愿');
    await expect(app.metric('心愿总价')).toHaveText('¥7,305.00');

    await app.goTo('home');
    await expect(app.content, '心愿不计入资产').toContainText('还没有物品');
    await app.goTo('wishlist');
    await app.button('已购入').click();
    await app.sheet.getByRole('button', { name: '已购入' }).click();
    await expect(app.content).toContainText('还没有心愿');
    await app.openAsset('相机');
    await expect(app.value('购入日期')).toHaveText('2026年12月28日');
    await expect(app.metric('日均成本')).toHaveText('¥7,305.00');
  });
});

test.describe('物品很多时', () => {
  const many = Array.from({ length: 60 }, (_, index) => asset(index + 1, `物品 ${index + 1}`, '100', '2026-01-01'));
  test.use({ saved: { assets: many, images: Object.fromEntries(many.map(({ id }) => [id, photo])) } });

  /** 滚动到最后一件物品，打开它再返回。 */
  const visitLast = async (app: App) => {
    const last = app.tiles.last();
    await last.scrollIntoViewIfNeeded();
    await last.getByRole('link').click();
    await expect(app.page.locator('.detail-image img')).toBeVisible();
    await app.button('返回').click();
    await expect(last).toBeInViewport();
    return last;
  };

  test('从详情返回后，仍在原来的位置', async ({ app }) => {
    await visitLast(app);
  });

  test('从列表中间新增物品，保存后看得到它', async ({ app }) => {
    await app.tiles.last().scrollIntoViewIfNeeded();
    await app.page.getByRole('link', { name: '添加物品' }).click();
    await app.fill({ 名称: '新相机', 购入价格: '1' });
    await app.save();
    await expect(app.tiles.filter({ hasText: '新相机' })).toBeInViewport();
  });

  // 手机上把一百多张图片全部读一遍要十几秒。
  test('只读屏幕附近的图片，从详情返回后不必等前面的读完', async ({ app, shell }) => {
    await expect(app.tiles.first().locator('img')).toBeVisible();
    await shell.settled();
    expect(shell.reads.length, '刚打开时').toBeLessThan(20);
    const last = await visitLast(app);
    await expect(last.locator('img')).toBeVisible();
    await shell.settled();
    expect(shell.reads.length, '滚动到底部再返回之后').toBeLessThan(40);
  });
});
