import { addDays, daysBetween, earliest, isSameMonth, latest, type Day } from './day.ts';
import { Decimal, sum } from './decimal.ts';
import type { AssetStatus } from './enums.ts';
import { isTracked, usageCount, type Asset } from './models.ts';
import { compareText, type PortfolioCalculator } from './portfolio.ts';

export const TREND_RANGES = ['month', 'quarter', 'year', 'all'] as const;
export type TrendRange = (typeof TREND_RANGES)[number];

export const IDLE_THRESHOLD_DAYS = 90;
/** 未设目标时，使用次数不超过这个数就提示单次成本偏高。 */
export const LOW_USAGE_COUNT = 5;

export interface TrendPoint {
  readonly day: Day;
  readonly totalAssets: Decimal;
  readonly totalDailyCost: Decimal;
}

export interface CategoryShare {
  readonly categoryID: string | null;
  readonly value: Decimal;
  readonly fraction: number;
}

export type AssetHint =
  | { readonly kind: 'idle'; readonly asset: Asset; readonly days: number }
  | { readonly kind: 'highUnitCost'; readonly asset: Asset; readonly unitCost: Decimal };

export interface MonthlyActivity {
  readonly added: number;
  readonly addedAmount: Decimal;
  readonly retired: number;
  readonly sold: number;
  readonly soldAmount: Decimal;
}

/**
 * 由购入、退役、卖出和费用日期回推历史，不依赖每日快照，因此补录旧物品后历史也会正确。
 * 估值没有历史记录，历史点沿用当前估值。
 */
export function trend(
  assets: readonly Asset[], range: TrendRange, today: Day, portfolio: PortfolioCalculator, maxPoints = 60,
): TrendPoint[] {
  const tracked = assets.filter((asset) => isTracked(asset) && asset.purchaseDay <= today);
  if (tracked.length === 0) return [];
  const start = {
    month: () => addDays(today, -29),
    quarter: () => addDays(today, -89),
    year: () => addDays(today, -364),
    all: () => tracked.map((asset) => asset.purchaseDay).reduce(earliest),
  }[range]();
  const span = daysBetween(start, today);
  const step = Math.max(Math.ceil(span / Math.max(maxPoints - 1, 1)), 1);
  const points: TrendPoint[] = [];
  // 从今天往回取点，保证最后一点就是今天。
  for (let offset = 0; offset <= span; offset += step) {
    points.unshift(pointOn(addDays(today, -offset), tracked, portfolio));
  }
  return points;
}

function pointOn(day: Day, assets: readonly Asset[], portfolio: PortfolioCalculator): TrendPoint {
  let totalAssets = Decimal.zero;
  let totalDailyCost = Decimal.zero;
  for (const asset of assets) {
    const status = statusOn(day, asset);
    if (!status) continue;
    if (portfolio.countsToward(status)) totalAssets = totalAssets.plus(portfolio.valueOf(asset));
    if (status !== 'active' || asset.costMode !== 'perDay') continue;
    const expenses = asset.expenses.filter((expense) => expense.isIncludedInCost && expense.day <= day);
    const invested = asset.purchasePrice.plus(sum(expenses.map((expense) => expense.amount)));
    const days = portfolio.cost.daysHeldBetween(asset.purchaseDay, day);
    totalDailyCost = totalDailyCost.plus(invested.dividedBy(Decimal.fromInt(days)));
  }
  return { day, totalAssets, totalDailyCost };
}

/** 物品在某一天的状态；尚未购入时为 null。 */
export function statusOn(day: Day, asset: Asset): AssetStatus | null {
  if (asset.purchaseDay > day) return null;
  if (asset.status === 'sold' && asset.soldDay && asset.soldDay <= day) return 'sold';
  const hasEnded = asset.status === 'sold' || asset.status === 'retired';
  return hasEnded && asset.retiredDay && asset.retiredDay <= day ? 'retired' : 'active';
}

export function categoryShares(assets: readonly Asset[], portfolio: PortfolioCalculator): CategoryShare[] {
  const totals = new Map<string | null, Decimal>();
  for (const asset of assets) {
    if (!isTracked(asset) || !portfolio.countsToward(asset.status)) continue;
    const total = totals.get(asset.categoryID) ?? Decimal.zero;
    totals.set(asset.categoryID, total.plus(portfolio.valueOf(asset)));
  }
  const positive = [...totals].filter(([, value]) => value.isPositive);
  const whole = sum(positive.map(([, value]) => value));
  return positive
    .map(([categoryID, value]) => ({ categoryID, value, fraction: value.dividedBy(whole).toPlotValue() }))
    .sort((a, b) => b.value.compare(a.value) || compareText(b.categoryID ?? '', a.categoryID ?? ''));
}

/** 只检查服役中的按次物品：按天物品没有使用记录，无从判断是否闲置。 */
export function hints(assets: readonly Asset[], today: Day, portfolio: PortfolioCalculator): AssetHint[] {
  const result: AssetHint[] = [];
  for (const asset of assets) {
    if (!isTracked(asset) || asset.status !== 'active' || asset.costMode !== 'perUse') continue;
    const lastUse = asset.usage.map((entry) => entry.day).reduce(latest, asset.purchaseDay);
    const days = daysBetween(lastUse, today);
    if (days >= IDLE_THRESHOLD_DAYS) result.push({ kind: 'idle', asset, days });

    const { unitCost, netCost } = portfolio.cost.evaluate(asset, today);
    const target = asset.targetUnitCost;
    const isHigh = target?.isPositive
      ? unitCost.compare(target.plus(target)) > 0
      : netCost.isPositive && usageCount(asset) <= LOW_USAGE_COUNT;
    if (isHigh) result.push({ kind: 'highUnitCost', asset, unitCost });
  }
  return result;
}

export function monthlyActivity(assets: readonly Asset[], today: Day): MonthlyActivity {
  const tracked = assets.filter(isTracked);
  const inMonth = (day: Day | null) => day !== null && isSameMonth(day, today);
  const added = tracked.filter((asset) => inMonth(asset.purchaseDay));
  const sold = tracked.filter((asset) => asset.status === 'sold' && inMonth(asset.soldDay));
  return {
    added: added.length,
    addedAmount: sum(added.map((asset) => asset.purchasePrice)),
    retired: tracked.filter((asset) => asset.status !== 'active' && inMonth(asset.retiredDay)).length,
    sold: sold.length,
    soldAmount: sum(sold.map((asset) => asset.soldPrice ?? Decimal.zero)),
  };
}
