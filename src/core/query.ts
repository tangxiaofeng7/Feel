import type { CostCalculator } from './cost.ts';
import type { Day } from './day.ts';
import type { AssetSort, AssetStatus } from './enums.ts';
import { isTracked, type Asset } from './models.ts';
import { toHalfWidth } from './money.ts';
import { compareText } from './portfolio.ts';

/** 首页的搜索、筛选与排序条件。 */
export interface AssetQuery {
  readonly text: string;
  /** null 表示全部分类。 */
  readonly categoryID: string | null;
  /** null 表示全部状态，此时遵循“是否显示已退役 / 已卖出”偏好。 */
  readonly status: AssetStatus | null;
  readonly sort: AssetSort;
  readonly ascending: boolean;
  readonly showsRetired: boolean;
  readonly showsSold: boolean;
}

export interface QueryContext {
  readonly categoryNames: ReadonlyMap<string, string>;
  readonly calculator: CostCalculator;
  readonly today: Day;
}

export function queryAssets(assets: readonly Asset[], query: AssetQuery, context: QueryContext): Asset[] {
  const keywords = foldText(query.text).split(/\s+/).filter(Boolean);
  const matches = assets.filter(
    (asset) =>
      isTracked(asset) &&
      matchesStatus(asset, query) &&
      (query.categoryID === null || asset.categoryID === query.categoryID) &&
      matchesKeywords(asset, keywords, context.categoryNames),
  );
  const compare = comparator(query.sort, context);
  const direction = query.ascending || query.sort === 'custom' ? 1 : -1;
  return sortAssets(matches, (a, b) => compare(a, b) * direction);
}

/** 全部真实拥有的物品按自定义排序的顺序。 */
export function customOrder(assets: readonly Asset[]): Asset[] {
  return sortAssets(assets.filter(isTracked), byWeight);
}

function matchesStatus(asset: Asset, query: AssetQuery): boolean {
  if (query.status) return asset.status === query.status;
  if (asset.status === 'retired') return query.showsRetired;
  if (asset.status === 'sold') return query.showsSold;
  return true;
}

/** 每个关键词都要命中名称、分类、标签或备注之一。 */
function matchesKeywords(asset: Asset, keywords: string[], categoryNames: ReadonlyMap<string, string>): boolean {
  if (keywords.length === 0) return true;
  const category = categoryNames.get(asset.categoryID ?? '') ?? '';
  const fields = [asset.name, category, asset.note, ...asset.tags].map(foldText);
  return keywords.every((keyword) => fields.some((field) => field.includes(keyword)));
}

/** 忽略大小写、重音和全半角。 */
function foldText(text: string): string {
  return toHalfWidth(text).normalize('NFD').replace(/\p{Mn}/gu, '').normalize('NFC').toLowerCase();
}

/** 中文按拼音，数字按大小（iPhone 9 在 iPhone 12 前）。 */
const nameOrder = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

type Comparator = (a: Asset, b: Asset) => number;

const byWeight: Comparator = (a, b) => a.sortWeight - b.sortWeight;

/** 置顶始终在前；排序值相同时按创建时间、ID 保证顺序稳定。 */
function sortAssets(assets: Asset[], compare: Comparator): Asset[] {
  return assets.sort(
    (a, b) =>
      Number(b.isPinned) - Number(a.isPinned) ||
      compare(a, b) ||
      compareText(b.createdAt, a.createdAt) ||
      compareText(a.id, b.id),
  );
}

function comparator(sort: AssetSort, { calculator, today }: QueryContext): Comparator {
  switch (sort) {
    case 'dailyCost': {
      const costs = new Map<Asset, ReturnType<CostCalculator['evaluate']>>();
      const costOf = (asset: Asset) => {
        const cost = costs.get(asset) ?? calculator.evaluate(asset, today);
        costs.set(asset, cost);
        return cost.dailyCost;
      };
      return (a, b) => costOf(a).compare(costOf(b));
    }
    case 'purchasePrice':
      return (a, b) => a.purchasePrice.compare(b.purchasePrice);
    case 'purchaseDate':
      return (a, b) => compareText(a.purchaseDay, b.purchaseDay);
    case 'heldDays':
      return (a, b) => calculator.heldDays(a, today) - calculator.heldDays(b, today);
    case 'name':
      return (a, b) => nameOrder.compare(a.name, b.name);
    case 'custom':
      return byWeight;
  }
}
