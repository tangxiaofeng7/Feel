import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CostCalculator, daysForYears, estimateWish, requiredUnits } from '../../src/core/cost.ts';
import { addDays } from '../../src/core/day.ts';
import { createExpense, createUsage } from '../../src/core/models.ts';
import { day, dec, makeAsset } from './support.ts';

const inclusive = new CostCalculator('inclusive');
const exclusive = new CostCalculator('exclusive');

test('持有天数：购入当天两种口径都是 1 天', () => {
  const asset = makeAsset();
  assert.equal(inclusive.heldDays(asset, day('2024-01-01')), 1);
  assert.equal(exclusive.heldDays(asset, day('2024-01-01')), 1);
});

test('持有天数：遵循计数口径并跨过闰日', () => {
  const asset = makeAsset('物品', { purchaseDay: day('2024-02-28') });
  assert.equal(inclusive.heldDays(asset, day('2024-03-01')), 3);
  assert.equal(exclusive.heldDays(asset, day('2024-03-01')), 2);
});

test('持有天数：未来的购入日期按 1 天计', () => {
  const result = inclusive.evaluate(makeAsset('物品', { purchaseDay: day('2030-01-01') }), day('2024-01-01'));
  assert.equal(result.heldDays, 1);
  assert.equal(result.dailyCost.toString(), '1000');
});

test('持有天数：退役后停止增长', () => {
  const asset = makeAsset('物品', { status: 'retired', retiredDay: day('2024-01-10') });
  assert.equal(inclusive.heldDays(asset, day('2024-01-10')), 10);
  assert.equal(inclusive.heldDays(asset, day('2026-01-10')), 10);
});

test('持有天数：卖出或更早的退役日停止增长', () => {
  const sold = makeAsset('物品', { status: 'sold', soldDay: day('2024-01-20'), soldPrice: dec(400) });
  assert.equal(inclusive.heldDays(sold, day('2026-01-01')), 20);
  assert.equal(inclusive.heldDays({ ...sold, retiredDay: day('2024-01-10') }, day('2026-01-01')), 10);
});

test('购入当天卖出', () => {
  const asset = makeAsset('物品', { status: 'sold', soldDay: day('2024-01-01'), soldPrice: dec(900) });
  const result = exclusive.evaluate(asset, day('2024-06-01'));
  assert.equal(result.heldDays, 1);
  assert.equal(result.dailyCost.toString(), '100');
});

test('净投入：只算计入成本的费用，卖出后才扣卖出价格', () => {
  const asset = makeAsset('物品', {
    expenses: [
      createExpense({ amount: dec('99.9'), day: day('2024-01-02') }),
      createExpense({ amount: dec(500), day: day('2024-01-02'), isIncludedInCost: false }),
    ],
    soldPrice: dec(300),
  });
  assert.equal(inclusive.netCost(asset).toString(), '1099.9');
  assert.equal(inclusive.netCost({ ...asset, status: 'sold' }).toString(), '799.9');
});

test('日均成本', () => {
  const asset = makeAsset('物品', { purchasePrice: dec(3650), purchaseDay: day('2023-01-01') });
  const result = inclusive.evaluate(asset, day('2023-12-31'));
  assert.equal(result.heldDays, 365);
  assert.equal(result.dailyCost.toString(), '10');
});

test('单次成本：初始次数加记录次数，0 次按 1 次计', () => {
  const asset = makeAsset('相机', {
    purchasePrice: dec(7499), costMode: 'perUse', initialUsageCount: 7,
    usage: [createUsage({ day: day('2024-02-01'), count: 2 }), createUsage({ day: day('2024-02-02') })],
  });
  assert.equal(inclusive.evaluate(asset, day('2024-03-01')).unitCost.toString(), '749.9');
  const unused = { ...asset, initialUsageCount: 0, usage: [] };
  assert.equal(inclusive.evaluate(unused, day('2024-03-01')).unitCost.toString(), '7499');
});

test('每公里成本', () => {
  const asset = makeAsset('车', { purchasePrice: dec(50000), costMode: 'perDistance', currentMileage: dec(25000) });
  assert.equal(inclusive.evaluate(asset, day('2024-03-01')).unitCost.toString(), '2');
});

test('目标：所需天数向上取整', () => {
  const target = inclusive.evaluate(makeAsset('物品', { targetUnitCost: dec(3) }), day('2024-04-09')).target;
  assert.equal(target?.requiredUnits, 334);
  assert.equal(target?.remainingUnits, 234);
  assert.equal(target?.fraction, 100 / 334);
});

test('目标：整除时不会多出一天', () => {
  assert.equal(requiredUnits(dec(1), dec('0.1')), 10);
  assert.equal(requiredUnits(dec('0.3'), dec('0.1')), 3);
  assert.equal(requiredUnits(dec('7999.99'), dec('7999.99')), 1);
});

test('目标：预计日期当天正好达成，前一天未达成', () => {
  for (const calculator of [inclusive, exclusive]) {
    const asset = makeAsset('物品', { targetUnitCost: dec(3) });
    const projected = calculator.evaluate(asset, day('2024-01-01')).target!.projectedDay!;
    assert.ok(calculator.evaluate(asset, projected).dailyCost.compare(dec(3)) <= 0);
    assert.ok(calculator.evaluate(asset, addDays(projected, -1)).dailyCost.compare(dec(3)) > 0);
    assert.equal(calculator.evaluate(asset, projected).target?.remainingUnits, 0);
  }
});

test('目标：达成后进度停在 100%', () => {
  const target = inclusive.evaluate(makeAsset('物品', { targetUnitCost: dec(100) }), day('2025-01-01')).target;
  assert.equal(target?.remainingUnits, 0);
  assert.equal(target?.fraction, 1);
});

test('目标：按次物品一次没用时进度为 0，且没有预计日期', () => {
  const asset = makeAsset('相机', { costMode: 'perUse', targetUnitCost: dec(10) });
  assert.deepEqual(inclusive.evaluate(asset, day('2025-01-01')).target, {
    requiredUnits: 100, remainingUnits: 100, fraction: 0, projectedDay: null,
  });
});

test('盈利卖出视为达成，目标无效时没有进度', () => {
  const asset = makeAsset('物品', {
    status: 'sold', soldDay: day('2024-01-10'), soldPrice: dec(1500), targetUnitCost: dec(1),
  });
  const result = inclusive.evaluate(asset, day('2024-02-01'));
  assert.equal(result.dailyCost.toString(), '-50');
  assert.equal(result.target?.remainingUnits, 0);
  assert.equal(result.target?.fraction, 1);
  assert.equal(inclusive.evaluate({ ...asset, targetUnitCost: dec(0) }, day('2024-02-01')).target, null);
});

test('极端比例不会溢出', () => {
  const asset = makeAsset('物品', { purchasePrice: dec('999999999999'), targetUnitCost: dec('0.0001') });
  const target = inclusive.evaluate(asset, day('2024-02-01')).target;
  assert.equal(target?.requiredUnits, 1_000_000_000);
  assert.equal(target?.projectedDay, '9999-12-31');
});

test('心愿试算', () => {
  const result = estimateWish(dec(7305), dec(5), dec(2));
  assert.equal(daysForYears(dec(2)), 731);
  assert.equal(result.projectedDailyCost?.toFixed(4), '9.9932');
  assert.equal(result.daysToTarget, 1461);
  assert.equal(result.meetsTarget, false);
  assert.equal(estimateWish(dec(7305), dec(5), dec(4)).meetsTarget, true);
  assert.equal(estimateWish(dec(100), null, dec(0)).projectedDailyCost, null);
});
