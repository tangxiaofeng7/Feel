import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DraftForm, newDraft, normalizeTags, type AssetDraft } from '../../src/core/draft.ts';
import { createExpense, createUsage } from '../../src/core/models.ts';
import { day, dec, makeAsset } from './support.ts';

const today = day('2024-06-01');
const form = new DraftForm();
const validate = (fields: Partial<AssetDraft>) =>
  form.validate({ ...newDraft('active', null, today), name: '手机', priceText: '7999', ...fields }, today);

test('有效的表单没有问题', () => assert.deepEqual(validate({}), []));

test('基本校验', () => {
  const issues = validate({ name: '  ', priceText: 'abc', targetText: '0', purchaseDay: day('2024-06-02') });
  assert.deepEqual(issues, ['emptyName', 'invalidPrice', 'invalidTarget', 'purchaseInFuture']);
});

test('退役日期', () => {
  assert.deepEqual(validate({ status: 'retired' }), []);
  assert.deepEqual(validate({ status: 'retired', retiredDay: day('2024-05-31') }), ['retiredBeforePurchase']);
  assert.deepEqual(validate({ status: 'retired', retiredDay: day('2024-06-02') }), ['retiredInFuture']);
});

test('卖出信息', () => {
  assert.deepEqual(validate({ status: 'sold' }), ['invalidSoldPrice']);
  assert.deepEqual(validate({ status: 'sold', soldPriceText: '0' }), []);
  const issues = validate({
    status: 'sold', soldPriceText: '1', purchaseDay: day('2024-01-01'), soldDay: day('2024-02-01'),
    wasRetiredBeforeSale: true, retiredDay: day('2024-03-01'),
  });
  assert.deepEqual(issues, ['soldBeforeRetired']);
});

test('使用次数必须是整数', () => {
  assert.deepEqual(validate({ costMode: 'perUse', usageText: '1.5' }), ['invalidUsage']);
  assert.deepEqual(validate({ costMode: 'perUse', usageText: '10' }), []);
});

test('心愿不检查购入日期', () => {
  assert.deepEqual(validate({ status: 'wishlist', purchaseDay: day('2030-01-01'), yearsText: '0.5' }), []);
  assert.deepEqual(validate({ status: 'wishlist', yearsText: '0' }), ['invalidYears']);
  assert.deepEqual(validate({ status: 'wishlist', yearsText: '101' }), ['invalidYears']);
});

test('编辑时保留表单以外的字段', () => {
  const base = makeAsset('相机', {
    status: 'sold', retiredDay: day('2024-02-01'), soldDay: day('2024-03-01'), soldPrice: dec('12.34'),
    currentValuation: dec(500), costMode: 'perUse', initialUsageCount: 3, targetUnitCost: dec('1.5'), tags: ['a', 'b'],
    expenses: [createExpense({ amount: dec(1), day: day('2024-01-02') })],
    usage: [createUsage({ day: day('2024-01-02') })], isSample: true, sortWeight: 9,
  });
  assert.deepEqual(form.apply(form.fromAsset(base, today), base), base);
});

test('恢复服役会清除退役日期', () => {
  const base = makeAsset('手机', { status: 'retired', retiredDay: day('2024-02-01') });
  assert.equal(form.apply({ ...form.fromAsset(base, today), status: 'active' }, base).retiredDay, null);
});

test('标签去重和清理', () => {
  assert.deepEqual(normalizeTags([' 旅行 ', '旅行', '', 'A\nB', 'a b']), ['旅行', 'A B']);
});
