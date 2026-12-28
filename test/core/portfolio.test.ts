import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AssetSort } from '../../src/core/enums.ts';
import { presetCategoryId, type Asset } from '../../src/core/models.ts';
import { queryAssets, type AssetQuery } from '../../src/core/query.ts';
import { day, dec, makeAsset, portfolio } from './support.ts';

const today = day('2024-01-10');
const camera = presetCategoryId('camera');
const assets: Asset[] = [
  makeAsset('手机', { currentValuation: dec(800) }),
  makeAsset('相机', { purchasePrice: dec(600), costMode: 'perUse', initialUsageCount: 6 }),
  makeAsset('旧手机', { purchasePrice: dec(500), status: 'retired', retiredDay: day('2024-01-05') }),
  makeAsset('耳机', { purchasePrice: dec(300), status: 'sold', soldDay: day('2024-01-08'), soldPrice: dec(100) }),
  makeAsset('心愿', { purchasePrice: dec(9999), status: 'wishlist' }),
  makeAsset('归档', { purchasePrice: dec(9999), isArchived: true }),
  makeAsset('回收站', { purchasePrice: dec(9999), deletedAt: '2024-01-01T00:00:00.000Z' }),
];

test('默认汇总：按次物品不混入日均', () => {
  const summary = portfolio().summary(assets, today);
  assert.equal(summary.totalAssets.toString(), '1400');
  assert.equal(summary.totalDailyCost.toString(), '100');
  assert.deepEqual(summary.counts, { active: 2, retired: 1, sold: 1 });
  assert.equal(summary.perUse.itemCount, 1);
  assert.equal(summary.perUse.averageCost.toString(), '100');
});

test('总资产范围与计价方式', () => {
  const all = portfolio({ totalScope: 'allUnsold', valueBasis: 'purchasePrice' });
  assert.equal(all.summary(assets, today).totalAssets.toString(), '2100');
});

test('没有物品时全部为 0', () => {
  const summary = portfolio().summary([], today);
  assert.equal(summary.totalAssets.toString(), '0');
  assert.equal(summary.perUse.averageCost.toString(), '0');
});

test('日均成本排行只含服役中的按天物品', () => {
  const extra = makeAsset('汽车', { purchasePrice: dec(5000) });
  const ranked = portfolio().topDailyCosts([...assets, extra], today, 3);
  assert.deepEqual(ranked.map((item) => [item.asset.name, item.dailyCost.toString()]), [['汽车', '500'], ['手机', '100']]);
});

function names(fields: Partial<AssetQuery>, list = assets): string[] {
  const query: AssetQuery = {
    text: '', categoryID: null, status: null, sort: 'purchaseDate', ascending: false, showsRetired: true,
    showsSold: true, ...fields,
  };
  const context = { categoryNames: new Map([[camera, '摄影器材']]), calculator: portfolio().cost, today };
  return queryAssets(list, query, context).map((asset) => asset.name);
}

test('状态筛选与显示偏好', () => {
  assert.deepEqual(new Set(names({})), new Set(['手机', '相机', '旧手机', '耳机']));
  assert.deepEqual(new Set(names({ showsRetired: false, showsSold: false })), new Set(['手机', '相机']));
  assert.deepEqual(names({ showsRetired: false, status: 'retired' }), ['旧手机'], '明确选择状态时优先');
});

test('搜索覆盖名称、分类、标签和备注，忽略大小写、重音和全半角', () => {
  const list = [
    makeAsset('Fuji X100V', { categoryID: camera }), makeAsset('背包', { tags: ['旅行', 'Café'] }),
    makeAsset('台灯', { note: '生日礼物 Ａ' }),
  ];
  assert.deepEqual(names({ text: 'fuji' }, list), ['Fuji X100V']);
  assert.deepEqual(names({ text: '摄影' }, list), ['Fuji X100V']);
  assert.deepEqual(names({ text: 'cafe' }, list), ['背包']);
  assert.deepEqual(names({ text: '礼物 a' }, list), ['台灯']);
  assert.deepEqual(names({ text: '礼物 fuji' }, list), []);
  assert.deepEqual(names({ categoryID: camera }, list), ['Fuji X100V']);
});

test('每种排序的两个方向', () => {
  const list = [
    makeAsset('B', { purchasePrice: dec(300), sortWeight: 2 }),
    makeAsset('A', { purchasePrice: dec(100), purchaseDay: day('2024-01-05'), sortWeight: 3 }),
    makeAsset('C', { purchasePrice: dec(200), purchaseDay: day('2024-01-10'), sortWeight: 1 }),
  ];
  const ascending: [AssetSort, string][] = [
    ['dailyCost', 'ABC'], ['purchasePrice', 'ACB'], ['purchaseDate', 'BAC'], ['heldDays', 'CAB'], ['name', 'ABC'],
  ];
  for (const [sort, expected] of ascending) {
    assert.equal(names({ sort, ascending: true }, list).join(''), expected, sort);
    assert.equal(names({ sort }, list).join(''), [...expected].reverse().join(''), sort);
  }
  assert.equal(names({ sort: 'custom' }, list).join(''), 'CBA');
});

test('名称按拼音和数字大小排序，置顶始终在前', () => {
  const list = ['iPhone 12', '相机', 'iPhone 9', '背包'].map((name) => makeAsset(name));
  assert.deepEqual(names({ sort: 'name', ascending: true }, list), ['背包', '相机', 'iPhone 9', 'iPhone 12']);
  const pinned = makeAsset('置顶', { purchasePrice: dec(1), isPinned: true });
  assert.equal(names({ sort: 'purchasePrice' }, [...list, pinned])[0], '置顶');
});
