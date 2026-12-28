import type { Day } from './day.ts';
import { Decimal } from './decimal.ts';
import type { AssetStatus, CostMode } from './enums.ts';
import type { Asset } from './models.ts';
import { editableAmount, parseAmount, plainNumbers, type NumberStyle } from './money.ts';

export type DraftIssue =
  | 'emptyName' | 'invalidPrice' | 'invalidValuation' | 'invalidTarget' | 'invalidUsage' | 'invalidMileage'
  | 'invalidYears' | 'purchaseInFuture' | 'retiredInFuture' | 'retiredBeforePurchase' | 'soldInFuture'
  | 'soldBeforePurchase' | 'soldBeforeRetired' | 'invalidSoldPrice';

/** 添加 / 编辑表单的状态。金额保留用户输入的原文，保存时统一解析和校验。 */
export interface AssetDraft {
  readonly name: string;
  readonly categoryID: string | null;
  readonly tags: readonly string[];
  readonly note: string;
  readonly priceText: string;
  readonly purchaseDay: Day;
  readonly valuationText: string;
  readonly status: AssetStatus;
  readonly retiredDay: Day;
  /** 已卖出的物品在卖出前是否先退役。 */
  readonly wasRetiredBeforeSale: boolean;
  readonly soldDay: Day;
  readonly soldPriceText: string;
  readonly costMode: CostMode;
  readonly usageText: string;
  readonly mileageText: string;
  readonly targetText: string;
  readonly yearsText: string;
  readonly isPinned: boolean;
}

export function newDraft(status: AssetStatus, categoryID: string | null, today: Day): AssetDraft {
  return {
    name: '', categoryID, tags: [], note: '', priceText: '', purchaseDay: today, valuationText: '', status,
    retiredDay: today, wasRetiredBeforeSale: false, soldDay: today, soldPriceText: '', costMode: 'perDay',
    usageText: '', mileageText: '', targetText: '', yearsText: '', isPinned: false,
  };
}

/** 表单文本与物品记录之间的转换。 */
export class DraftForm {
  private readonly style: NumberStyle;

  constructor(style: NumberStyle = plainNumbers) {
    this.style = style;
  }

  fromAsset(asset: Asset, today: Day): AssetDraft {
    const text = (value: Decimal | null) => this.editable(value);
    return {
      name: asset.name,
      categoryID: asset.categoryID,
      tags: asset.tags,
      note: asset.note,
      priceText: text(asset.purchasePrice),
      purchaseDay: asset.purchaseDay,
      valuationText: text(asset.currentValuation),
      status: asset.status,
      retiredDay: asset.retiredDay ?? today,
      wasRetiredBeforeSale: asset.status === 'sold' && asset.retiredDay !== null,
      soldDay: asset.soldDay ?? today,
      soldPriceText: text(asset.soldPrice),
      costMode: asset.costMode,
      usageText: asset.initialUsageCount === 0 ? '' : String(asset.initialUsageCount),
      mileageText: text(asset.currentMileage),
      targetText: text(asset.targetUnitCost),
      yearsText: text(asset.expectedYears),
      isPinned: asset.isPinned,
    };
  }

  validate(draft: AssetDraft, today: Day): DraftIssue[] {
    const checks: [DraftIssue, boolean][] = [
      ['emptyName', !draft.name.trim()],
      ['invalidPrice', !this.parse(draft.priceText)],
      ['invalidTarget', !this.isBlankOrPositive(draft.targetText)],
    ];
    if (draft.status === 'wishlist') {
      const years = this.parse(draft.yearsText);
      const isTooLong = years !== null && years.compare(Decimal.fromInt(100)) > 0;
      checks.push(['invalidYears', !this.isBlankOrPositive(draft.yearsText) || isTooLong]);
    } else {
      checks.push(...this.ownedChecks(draft, today));
    }
    return checks.filter(([, isBroken]) => isBroken).map(([issue]) => issue);
  }

  private ownedChecks(draft: AssetDraft, today: Day): [DraftIssue, boolean][] {
    const { purchaseDay, retiredDay, soldDay } = draft;
    const isSold = draft.status === 'sold';
    const hasRetiredDay = usesRetiredDay(draft);
    return [
      ['invalidValuation', !this.isBlankOrValid(draft.valuationText)],
      ['invalidUsage', draft.costMode === 'perUse' && this.parseCount(draft.usageText) === null],
      ['invalidMileage', draft.costMode === 'perDistance' && !this.isBlankOrValid(draft.mileageText)],
      ['purchaseInFuture', purchaseDay > today],
      ['retiredInFuture', hasRetiredDay && retiredDay > today],
      ['retiredBeforePurchase', hasRetiredDay && retiredDay < purchaseDay],
      ['soldInFuture', isSold && soldDay > today],
      ['soldBeforePurchase', isSold && soldDay < purchaseDay],
      ['soldBeforeRetired', isSold && hasRetiredDay && soldDay < retiredDay],
      ['invalidSoldPrice', isSold && !this.parse(draft.soldPriceText)],
    ];
  }

  /**
   * 把表单写到已有记录上；未出现在表单里的字段（费用、使用记录等）保持不变。
   * 无法解析的可选金额按空处理，因此未通过校验时也能用于实时预览。
   */
  apply(draft: AssetDraft, base: Asset): Asset {
    const target = this.parse(draft.targetText);
    const isSold = draft.status === 'sold';
    return {
      ...base,
      name: draft.name.trim(),
      categoryID: draft.categoryID,
      tags: normalizeTags(draft.tags),
      note: draft.note.trim(),
      purchasePrice: this.parse(draft.priceText) ?? Decimal.zero,
      purchaseDay: draft.purchaseDay,
      currentValuation: this.parse(draft.valuationText),
      status: draft.status,
      retiredDay: usesRetiredDay(draft) ? draft.retiredDay : null,
      soldDay: isSold ? draft.soldDay : null,
      soldPrice: isSold ? this.parse(draft.soldPriceText) : null,
      costMode: draft.costMode,
      initialUsageCount: this.parseCount(draft.usageText) ?? 0,
      currentMileage: this.parse(draft.mileageText),
      targetUnitCost: target?.isPositive ? target : null,
      expectedYears: this.parse(draft.yearsText),
      isPinned: draft.isPinned,
    };
  }

  parse(text: string): Decimal | null {
    return parseAmount(text, this.style);
  }

  editable(value: Decimal | null): string {
    return editableAmount(value, this.style);
  }

  /** 0 到 100 万之间的整数，留空为 0；无效时返回 null。 */
  parseCount(text: string): number | null {
    if (!text.trim()) return 0;
    const value = this.parse(text);
    return value?.isInteger && value.compare(Decimal.fromInt(1_000_000)) <= 0 ? value.toClampedInt() : null;
  }

  private isBlankOrValid(text: string): boolean {
    return !text.trim() || this.parse(text) !== null;
  }

  private isBlankOrPositive(text: string): boolean {
    return !text.trim() || (this.parse(text)?.isPositive ?? false);
  }
}

function usesRetiredDay(draft: AssetDraft): boolean {
  return draft.status === 'retired' || (draft.status === 'sold' && draft.wasRetiredBeforeSale);
}

/** 去掉首尾空白、换行、空标签和重复标签（不区分大小写）。 */
export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  return tags
    .map((tag) => tag.replace(/[\r\n]+/g, ' ').trim())
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (!tag || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
