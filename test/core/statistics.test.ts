import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createExpense, createUsage, presetCategoryId } from '../../src/core/models.ts';
import { categoryShares, hints, monthlyActivity, TREND_RANGES, trend } from '../../src/core/statistics.ts';
import { day, dec, makeAsset, portfolio } from './support.ts';

test('没有真实拥有的物品时趋势为空', () => {
  assert.deepEqual(trend([], 'all', day('2024-01-01'), portfolio()), []);
  assert.deepEqual(trend([makeAsset('心愿', { status: 'wishlist' })], 'all', day('2024-06-01'), portfolio()), []);
});

test('趋势按日期回推历史', () => {
  const kept = makeAsset('A', { purchasePrice: dec(100) });
  const sold = makeAsset('B', {
    purchasePrice: dec(50), purchaseDay: day('2024-01-03'), status: 'sold', soldDay: day('2024-01-05'), soldPrice: dec(40),
  });
  const points = trend([kept, sold], 'all', day('2024-01-06'), portfolio());
  assert.deepEqual(points.map((point) => point.day.slice(8)), ['01', '02', '03', '04', '05', '06']);
  assert.deepEqual(points.map((point) => point.totalAssets.toString()), ['100', '100', '150', '150', '100', '100']);
  assert.equal(points[1]?.totalDailyCost.toString(), '50');
});

test('趋势最后一点等于当前汇总', () => {
  const today = day('2024-06-15');
  const assets = [
    makeAsset('A', { purchasePrice: dec(100), purchaseDay: day('2020-01-01'), currentValuation: dec(30) }),
    makeAsset('B', {
      purchasePrice: dec(990), purchaseDay: day('2023-07-07'),
      expenses: [createExpense({ amount: dec(10), day: day('2024-02-02') })],
    }),
    makeAsset('C', { purchasePrice: dec(70), purchaseDay: day('2024-06-01'), status: 'retired', retiredDay: today }),
  ];
  const summary = portfolio().summary(assets, today);
  for (const range of TREND_RANGES) {
    const points = trend(assets, range, today, portfolio());
    const last = points.at(-1);
    assert.ok(points.length <= 61);
    assert.equal(last?.day, today);
    assert.equal(last?.totalAssets.toString(), summary.totalAssets.toString());
    assert.equal(last?.totalDailyCost.toString(), summary.totalDailyCost.toString());
  }
});

test('分类占比', () => {
  const digital = presetCategoryId('digital');
  const shares = categoryShares([
    makeAsset('A', { purchasePrice: dec(300), categoryID: digital }), makeAsset('B', { purchasePrice: dec(100) }),
    makeAsset('C', { purchasePrice: dec(0), categoryID: presetCategoryId('home') }),
  ], portfolio());
  assert.deepEqual(shares.map((share) => [share.categoryID, share.fraction]), [[digital, 0.75], [null, 0.25]]);
});

test('闲置与高单次成本提示', () => {
  const perUse = (name: string, count: number, last: string, target: number | null = null) =>
    makeAsset(name, {
      costMode: 'perUse', targetUnitCost: target === null ? null : dec(target),
      usage: [createUsage({ day: day(last), count })],
    });
  const result = hints([
    perUse('常用', 100, '2024-05-30'), perUse('闲置', 100, '2024-03-03'), perUse('偏贵', 10, '2024-05-30', 40),
    makeAsset('按天', { purchaseDay: day('2020-01-01') }),
  ], day('2024-06-01'), portfolio());
  assert.deepEqual(
    result.map((hint) => [hint.asset.name, hint.kind === 'idle' ? hint.days : hint.unitCost.toString()]),
    [['闲置', 90], ['偏贵', '100']],
  );
});

test('本月统计', () => {
  const result = monthlyActivity([
    makeAsset('A', { purchasePrice: dec(10), purchaseDay: day('2024-06-01') }),
    makeAsset('B', { purchaseDay: day('2023-06-01'), status: 'retired', retiredDay: day('2024-06-02') }),
    makeAsset('C', { purchaseDay: day('2024-05-31'), status: 'sold', soldDay: day('2024-06-03'), soldPrice: dec(5) }),
  ], day('2024-06-30'));
  assert.deepEqual([result.added, result.retired, result.sold], [1, 1, 1]);
  assert.equal(result.addedAmount.toString(), '10');
  assert.equal(result.soldAmount.toString(), '5');
});
