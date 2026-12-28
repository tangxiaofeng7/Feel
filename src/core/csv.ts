import type { CostCalculator } from './cost.ts';
import type { Day } from './day.ts';
import type { AssetStatus, CostMode } from './enums.ts';
import { totalExpenses, type Asset } from './models.ts';

export const CSV_COLUMN_COUNT = 18;

/** 列标题和枚举名称由界面层传入，便于国际化。 */
export interface CsvLabels {
  /** 顺序与 row() 一致。 */
  readonly headers: readonly string[];
  readonly status: (status: AssetStatus) => string;
  readonly mode: (mode: CostMode) => string;
  readonly categoryNames: ReadonlyMap<string, string>;
}

/** 带 BOM、CRLF 换行，Excel 可直接打开中文。回收站中的物品不导出。 */
export function exportCsv(assets: readonly Asset[], today: Day, calculator: CostCalculator, labels: CsvLabels): string {
  const rows = assets.filter((asset) => asset.deletedAt === null).map((asset) => row(asset, today, calculator, labels));
  return `\uFEFF${[labels.headers, ...rows].map((cells) => `${cells.map(escape).join(',')}\r\n`).join('')}`;
}

function row(asset: Asset, today: Day, calculator: CostCalculator, labels: CsvLabels): string[] {
  const cost = calculator.evaluate(asset, today);
  const text = (value: { toString(): string } | null) => value?.toString() ?? '';
  const owned = (value: { toString(): string }) => (asset.status === 'wishlist' ? '' : value.toString());
  return [
    asset.name,
    labels.categoryNames.get(asset.categoryID ?? '') ?? '',
    asset.tags.join(' / '),
    labels.status(asset.status),
    text(asset.purchasePrice),
    owned(asset.purchaseDay),
    text(asset.currentValuation),
    text(totalExpenses(asset)),
    text(asset.retiredDay),
    text(asset.soldDay),
    text(asset.soldPrice),
    labels.mode(asset.costMode),
    owned(cost.heldDays),
    owned(cost.usageCount),
    owned(cost.netCost),
    owned(cost.unitCost.rounded(4)),
    text(asset.targetUnitCost),
    asset.note,
  ];
}

/** 按 RFC 4180 转义，并给会被表格软件当成公式的文本加单引号；普通负数不受影响。 */
function escape(text: string): string {
  const isFormula = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text);
  const value = isFormula ? `'${text}` : text;
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}
