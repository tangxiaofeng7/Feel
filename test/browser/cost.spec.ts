import { expect, test, type Entry } from './support/app.ts';

/**
 * 从录入到显示的完整计算。今天是 2026-12-28。
 * 预期值是按 README 的公式独立手算的，不要改成调用 src/core：那样公式写错时测不出来。
 */
const CASES: readonly {
  readonly entry: Entry;
  /** 详情页最显眼的单位成本。 */
  readonly unit: readonly [label: string, value: string];
  readonly rows?: Readonly<Record<string, string>>;
  readonly progress?: readonly [text: string, percent: string];
}[] = [
  {
    entry: { 名称: '当天购入', 购入价格: '365', 购入日期: '2026-12-28' },
    unit: ['日均成本', '¥365.00'], rows: { 持有天数: '1 天', 净投入: '¥365.00' },
  },
  {
    // 2024-02-28 到今天跨过两个 2 月底，共 1035 天；1000 ÷ 0.5 = 2000 天，第 2000 天是 2029-08-19。
    entry: { 名称: '跨过闰日', 购入价格: '1000', 购入日期: '2024-02-28', 目标: '0.5' },
    unit: ['日均成本', '¥0.97'], rows: { 持有天数: '1035 天', 预计达成日期: '2029年8月19日' }, progress: ['还差 965 天', '51%'],
  },
  {
    entry: { 名称: '小数金额', 购入价格: '0.3', 购入日期: '2026-12-26' },
    unit: ['日均成本', '¥0.10'], rows: { 净投入: '¥0.30' },
  },
  {
    entry: { 名称: '最大金额', 购入价格: '999999999999.99', 购入日期: '2026-12-28' },
    unit: ['日均成本', '¥999,999,999,999.99'], rows: { 净投入: '¥999,999,999,999.99' },
  },
  {
    entry: { 名称: '免费得到', 购入价格: '0', 购入日期: '2026-12-20', 目标: '1' },
    unit: ['日均成本', '¥0.00'], progress: ['已达成目标', '100%'],
  },
  {
    entry: { 名称: '按次未用过', 成本模式: '按次', 购入价格: '500', 购入日期: '2026-12-19', 目标: '50' },
    unit: ['单次成本', '¥500.00'], rows: { 日均成本: '¥50.00' }, progress: ['还差 10 次', '0%'],
  },
  {
    entry: { 名称: '按次用过三次', 成本模式: '按次', 购入价格: '100', 已使用次数: '3', 购入日期: '2026-12-19', 目标: '30' },
    unit: ['单次成本', '¥33.33'], progress: ['还差 1 次', '75%'],
  },
  {
    entry: { 名称: '按里程', 成本模式: '里程（实验）', 购入价格: '20000', '当前里程（公里）': '5000', 购入日期: '2026-12-19' },
    unit: ['每公里成本', '¥4.00'],
  },
  {
    entry: { 名称: '已退役', 购入价格: '1000', 购入日期: '2026-01-01', 状态: '已退役', 退役日期: '2026-01-10' },
    unit: ['日均成本', '¥100.00'], rows: { 持有天数: '10 天' },
  },
  {
    entry: { 名称: '已卖出', 购入价格: '1000', 购入日期: '2026-01-01', 状态: '已卖出', 卖出日期: '2026-01-20', 卖出价格: '600' },
    unit: ['日均成本', '¥20.00'], rows: { 持有天数: '20 天', 净投入: '¥400.00' },
  },
  {
    entry: {
      名称: '先退役后卖出', 购入价格: '1000', 购入日期: '2026-01-01',
      状态: '已卖出', 卖出前已退役: true, 退役日期: '2026-01-10', 卖出日期: '2026-03-01', 卖出价格: '500',
    },
    unit: ['日均成本', '¥50.00'], rows: { 持有天数: '10 天', 净投入: '¥500.00' },
  },
  {
    entry: { 名称: '当天转手盈利', 购入价格: '1000', 购入日期: '2026-01-01', 状态: '已卖出', 卖出日期: '2026-01-01', 卖出价格: '1500' },
    unit: ['日均成本', '-¥500.00'], rows: { 持有天数: '1 天', 净投入: '-¥500.00' },
  },
];

for (const { entry, unit: [label, value], rows = {}, progress } of CASES) {
  test(`单件物品：${entry.名称}`, async ({ app }) => {
    await app.add(entry);
    await app.openAsset(entry.名称);
    await expect(app.metric(label)).toHaveText(value);
    for (const [row, expected] of Object.entries(rows)) await expect(app.value(row)).toHaveText(expected);
    if (progress) await expect(app.page.locator('.target-text span')).toHaveText([...progress]);
  });
}

test('首页汇总：只算服役中，按次和按里程的物品不混入日均', async ({ app }) => {
  for (const { entry } of CASES) await app.add(entry);
  // 365 + 1000 + 0.3 + 999999999999.99 + 0 + 500 + 100 + 20000
  await expect(app.metric('总资产')).toHaveText('¥1,000,000,021,965.29');
  // 365 + 1000÷1035 + 0.1 + 999999999999.99 + 0
  await expect(app.metric('总日均成本')).toHaveText('¥1,000,000,000,366.06');
  // (500 + 100) ÷ 3
  await expect(app.metric('平均单次成本')).toHaveText('¥200.00');
  await expect(app.metric('累计使用')).toHaveText('3 次');
  await expect(app.page.locator('.metrics.is-centered strong')).toHaveText(['8', '1', '3']);
});

test('过了 30 天，只有服役中的物品继续累计天数', async ({ app, page }) => {
  await app.add({ 名称: '在用', 购入价格: '365', 购入日期: '2026-12-28' });
  await app.add({ 名称: '退役', 购入价格: '1000', 购入日期: '2026-01-01', 状态: '已退役', 退役日期: '2026-01-10' });
  await app.openAsset('在用');
  // 回到前台时更新日期，不需要重新打开 App。
  await page.clock.setFixedTime(new Date('2027-01-27T10:00:00+08:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(app.value('持有天数')).toHaveText('31 天');
  await expect(app.metric('日均成本')).toHaveText('¥11.77');
  await app.openAsset('退役');
  await expect(app.value('持有天数')).toHaveText('10 天');
});
