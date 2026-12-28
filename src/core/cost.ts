import { addDays, daysBetween, earliest, type Day } from './day.ts';
import { Decimal } from './decimal.ts';
import type { CostMode, DayCounting } from './enums.ts';
import { includedExpenses, usageCount, type Asset } from './models.ts';

export interface TargetProgress {
  /** 达到目标所需的总天数 / 次数 / 公里数。 */
  readonly requiredUnits: number;
  readonly remainingUnits: number;
  /** 0...1，仅用于绘制进度条。 */
  readonly fraction: number;
  /** 仅按天模式：预计达成日期。 */
  readonly projectedDay: Day | null;
}

export interface CostBreakdown {
  readonly netCost: Decimal;
  readonly heldDays: number;
  readonly usageCount: number;
  readonly mode: CostMode;
  readonly dailyCost: Decimal;
  /** 与 mode 对应的单位成本：每天、每次或每公里。 */
  readonly unitCost: Decimal;
  readonly target: TargetProgress | null;
}

/** 全部成本公式的唯一出处。 */
export class CostCalculator {
  readonly dayCounting: DayCounting;

  constructor(dayCounting: DayCounting = 'inclusive') {
    this.dayCounting = dayCounting;
  }

  /** 净投入 = 购入价格 + 计入成本的附加费用 - 卖出价格（已卖出时） */
  netCost(asset: Asset): Decimal {
    const invested = asset.purchasePrice.plus(includedExpenses(asset));
    return asset.status === 'sold' && asset.soldPrice ? invested.minus(asset.soldPrice) : invested;
  }

  /** 计时终点。退役后再卖出的物品以退役日为准，因为它从那天起就不再服役。 */
  endDay(asset: Asset, today: Day): Day {
    if (asset.status === 'active' || asset.status === 'wishlist') return today;
    const retired = earliest(asset.retiredDay ?? today, today);
    return asset.status === 'sold' ? earliest(retired, asset.soldDay ?? today) : retired;
  }

  /** 至少为 1 天，未来的购入日期也按 1 天计。 */
  daysHeldBetween(start: Day, end: Day): number {
    const elapsed = daysBetween(start, end);
    return Math.max(this.dayCounting === 'inclusive' ? elapsed + 1 : elapsed, 1);
  }

  heldDays(asset: Asset, today: Day): number {
    return this.daysHeldBetween(asset.purchaseDay, this.endDay(asset, today));
  }

  evaluate(asset: Asset, today: Day): CostBreakdown {
    const netCost = this.netCost(asset);
    const heldDays = this.heldDays(asset, today);
    const uses = usageCount(asset);
    const used = {
      perDay: () => Decimal.fromInt(heldDays),
      perUse: () => Decimal.fromInt(uses),
      perDistance: () => asset.currentMileage ?? Decimal.zero,
    }[asset.costMode]();
    return {
      netCost,
      heldDays,
      usageCount: uses,
      mode: asset.costMode,
      dailyCost: netCost.dividedBy(Decimal.fromInt(heldDays)),
      // 单位成本的分母至少为 1；进度则使用真实用量，一次都没用过时是 0。
      unitCost: netCost.dividedBy(used.compare(Decimal.one) < 0 ? Decimal.one : used),
      target:
        asset.targetUnitCost &&
        this.progress(netCost, asset.targetUnitCost, used, asset.costMode === 'perDay' ? asset.purchaseDay : null),
    };
  }

  /** 目标无效（≤ 0）时返回 null；净投入已不为正时视为已达成。 */
  progress(netCost: Decimal, target: Decimal, used: Decimal, startDay: Day | null): TargetProgress | null {
    if (!target.isPositive) return null;
    const required = requiredUnits(netCost, target);
    // “所需 N 天”在计入购入当天时，第 N 天是购入日 + N - 1。
    const offset = Math.max(this.dayCounting === 'inclusive' ? required - 1 : required, 0);
    return {
      requiredUnits: required,
      remainingUnits: Math.max(required - used.toClampedInt(), 0),
      fraction: required === 0 ? 1 : Math.min(used.toPlotValue() / required, 1),
      projectedDay: startDay && addDays(startDay, offset),
    };
  }
}

/** ceil(净投入 / 目标单位成本) */
export function requiredUnits(netCost: Decimal, target: Decimal): number {
  if (!netCost.isPositive || !target.isPositive) return 0;
  return netCost.dividedByCeil(target).toClampedInt();
}

export interface WishEstimate {
  /** 按预计使用年限试算的日均成本；未填年限时为 null。 */
  readonly projectedDailyCost: Decimal | null;
  /** 达到目标日均成本需要使用的天数；未填目标时为 null。 */
  readonly daysToTarget: number | null;
  /** 预计年限内能否达到目标。 */
  readonly meetsTarget: boolean | null;
}

const DAYS_PER_YEAR = Decimal.parse('365.25')!;

/** 一年按 365.25 天折算，四舍五入到整天，至少 1 天。 */
export function daysForYears(years: Decimal): number {
  return Math.max(years.times(DAYS_PER_YEAR).rounded(0).toClampedInt(), 1);
}

export function estimateWish(price: Decimal, target: Decimal | null, years: Decimal | null): WishEstimate {
  const plannedDays = years?.isPositive ? daysForYears(years) : null;
  const daysToTarget = target?.isPositive ? requiredUnits(price, target) : null;
  return {
    projectedDailyCost: plannedDays === null ? null : price.dividedBy(Decimal.fromInt(plannedDays)),
    daysToTarget,
    meetsTarget: plannedDays === null || daysToTarget === null ? null : daysToTarget <= plannedDays,
  };
}
