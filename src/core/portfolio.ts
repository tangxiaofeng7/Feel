import { CostCalculator } from './cost.ts';
import type { Day } from './day.ts';
import { Decimal } from './decimal.ts';
import type { AssetStatus, TotalScope, ValueBasis } from './enums.ts';
import { isTracked, usageCount, type Asset } from './models.ts';
import type { AppSettings } from './settings.ts';

export interface PortfolioSummary {
  readonly totalAssets: Decimal;
  /** 仅服役中且按天计算的物品。 */
  readonly totalDailyCost: Decimal;
  readonly counts: Readonly<Record<'active' | 'retired' | 'sold', number>>;
  /** 服役中按次计算的物品，单独汇总。 */
  readonly perUse: {
    readonly itemCount: number;
    readonly totalUses: number;
    readonly netCost: Decimal;
    /** 加权平均单次成本。 */
    readonly averageCost: Decimal;
  };
}

export interface RankedAsset {
  readonly asset: Asset;
  readonly dailyCost: Decimal;
}

export class PortfolioCalculator {
  readonly cost: CostCalculator;
  readonly scope: TotalScope;
  readonly basis: ValueBasis;

  constructor(settings: Pick<AppSettings, 'dayCounting' | 'totalScope' | 'valueBasis'>) {
    this.cost = new CostCalculator(settings.dayCounting);
    this.scope = settings.totalScope;
    this.basis = settings.valueBasis;
  }

  valueOf(asset: Asset): Decimal {
    return this.basis === 'preferValuation' ? (asset.currentValuation ?? asset.purchasePrice) : asset.purchasePrice;
  }

  /** 处于这个状态的物品是否计入总资产。 */
  countsToward(status: AssetStatus): boolean {
    return status === 'active' || (status === 'retired' && this.scope === 'allUnsold');
  }

  summary(assets: readonly Asset[], today: Day): PortfolioSummary {
    let totalAssets = Decimal.zero;
    let totalDailyCost = Decimal.zero;
    let perUseNetCost = Decimal.zero;
    let perUseItems = 0;
    let totalUses = 0;
    const counts = { active: 0, retired: 0, sold: 0 };
    for (const asset of assets) {
      if (!isTracked(asset) || asset.status === 'wishlist') continue;
      counts[asset.status] += 1;
      if (this.countsToward(asset.status)) totalAssets = totalAssets.plus(this.valueOf(asset));
      if (asset.status !== 'active') continue;
      if (asset.costMode === 'perDay') {
        totalDailyCost = totalDailyCost.plus(this.cost.evaluate(asset, today).dailyCost);
      } else if (asset.costMode === 'perUse') {
        perUseItems += 1;
        totalUses += usageCount(asset);
        perUseNetCost = perUseNetCost.plus(this.cost.netCost(asset));
      }
    }
    return {
      totalAssets,
      totalDailyCost,
      counts,
      perUse: {
        itemCount: perUseItems,
        totalUses,
        netCost: perUseNetCost,
        averageCost: perUseNetCost.dividedBy(Decimal.fromInt(Math.max(totalUses, 1))),
      },
    };
  }

  /** 服役中、按天计算的物品里日均成本最高的几件。 */
  topDailyCosts(assets: readonly Asset[], today: Day, limit: number): RankedAsset[] {
    return assets
      .filter((asset) => isTracked(asset) && asset.status === 'active' && asset.costMode === 'perDay')
      .map((asset) => ({ asset, dailyCost: this.cost.evaluate(asset, today).dailyCost }))
      .sort((a, b) => b.dailyCost.compare(a.dailyCost) || compareText(a.asset.name, b.asset.name))
      .slice(0, limit);
  }
}

export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
