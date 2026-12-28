import type { BackupError } from '../core/backup.ts';
import type { Day } from '../core/day.ts';
import type { DraftIssue } from '../core/draft.ts';
import type { AssetSort, AssetStatus, CostMode, ExpenseKind } from '../core/enums.ts';
import type { Category } from '../core/models.ts';
import { locale, t } from './index.ts';

// 枚举、日期和错误的显示文字。

export const statusTitle = (status: AssetStatus): string => t.status[status];
export const modeTitle = (mode: CostMode): string => t.mode[mode];
export const kindTitle = (kind: ExpenseKind): string => t.expenseType[kind];
export const issueText = (issue: DraftIssue): string => t.issue[issue];

export const unitCostTitle = (mode: CostMode): string =>
  ({ perDay: t.cost.daily, perUse: t.cost.perUse, perDistance: t.cost.perDistance })[mode];

export const targetTitle = (mode: CostMode): string =>
  ({ perDay: t.cost.targetDaily, perUse: t.cost.targetPerUse, perDistance: t.cost.targetPerDistance })[mode];

export const remainingText = (mode: CostMode, count: number): string =>
  ({ perDay: t.cost.remainingDays, perUse: t.cost.remainingUses, perDistance: t.cost.remainingDistance })[mode](count);

export const sortTitle = (sort: AssetSort): string =>
  ({
    dailyCost: t.cost.daily, purchasePrice: t.field.purchasePrice, purchaseDate: t.field.purchaseDate,
    heldDays: t.cost.heldDays, name: t.field.name, custom: t.sort.custom,
  })[sort];

export function backupProblemText({ problem, assetName }: BackupError): string {
  switch (problem) {
    case 'unreadable': return t.backup.unreadable;
    case 'notFeelBackup': return t.backup.notFeel;
    case 'newerVersion': return t.backup.newerVersion;
    case 'duplicateIdentifier':
    case 'brokenReference': return t.backup.inconsistent;
    case 'invalidAsset': return t.backup.invalidAsset(assetName);
  }
}

export function categoryTitle(category: Category | undefined): string {
  if (!category) return t.category.none;
  if (category.name) return category.name;
  return presetTitle(category.presetKey) ?? t.category.none;
}

export function presetTitle(key: string | null): string | null {
  // key 可能来自备份文件。用 in 判断会把 constructor 等对象自带的名称也算进去。
  return key !== null && Object.hasOwn(t.preset, key) ? t.preset[key as keyof typeof t.preset] : null;
}

const dayFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });

/** 按 UTC 格式化同一天的 UTC 正午，结果不受设备时区影响。 */
export function dayText(day: Day): string {
  return dayFormat.format(new Date(`${day}T12:00:00Z`));
}

export function timeText(timestamp: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timestamp));
}
