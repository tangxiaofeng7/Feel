import type { Day } from './day.ts';
import { Decimal, sum } from './decimal.ts';
import {
  ASSET_STATUSES, COST_MODES, EXPENSE_KINDS, type AssetStatus, type CostMode, type ExpenseKind,
} from './enums.ts';
import { FormatError, JsonReader } from './reader.ts';

// 所有记录都是只读的普通对象，修改时用展开语法得到新对象。

export interface Expense {
  readonly id: string;
  readonly amount: Decimal;
  readonly day: Day;
  readonly kind: ExpenseKind;
  readonly note: string;
  readonly isIncludedInCost: boolean;
}

export interface UsageEntry {
  readonly id: string;
  readonly day: Day;
  readonly count: number;
  readonly note: string;
  readonly createdAt: string;
}

export interface Asset {
  readonly id: string;
  readonly name: string;
  readonly categoryID: string | null;
  readonly tags: readonly string[];
  readonly note: string;
  /** 心愿状态下表示预计价格。 */
  readonly purchasePrice: Decimal;
  readonly purchaseDay: Day;
  readonly currentValuation: Decimal | null;
  readonly status: AssetStatus;
  readonly retiredDay: Day | null;
  readonly soldDay: Day | null;
  readonly soldPrice: Decimal | null;
  readonly costMode: CostMode;
  /** 录入时已有的使用次数，后续增量在 usage 里。 */
  readonly initialUsageCount: number;
  readonly currentMileage: Decimal | null;
  /** 目标日均成本，或目标单次（每公里）成本，取决于 costMode。 */
  readonly targetUnitCost: Decimal | null;
  /** 仅心愿使用。 */
  readonly expectedYears: Decimal | null;
  readonly expenses: readonly Expense[];
  readonly usage: readonly UsageEntry[];
  readonly isPinned: boolean;
  readonly isArchived: boolean;
  readonly isSample: boolean;
  readonly sortWeight: number;
  /** 毫秒精度的 UTC 时间，`toISOString()` 格式，可以按字符串比较先后。 */
  readonly createdAt: string;
  readonly updatedAt: string;
  /** 非空表示在回收站中。 */
  readonly deletedAt: string | null;
}

export interface Category {
  readonly id: string;
  /** 预置分类未改名时为空，由界面按 presetKey 显示当前语言的名称。 */
  readonly name: string;
  /** 图标代号，界面层负责换成具体图标。 */
  readonly symbol: string;
  readonly colorHex: string;
  readonly sortOrder: number;
  readonly presetKey: string | null;
}

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function now(): string {
  return new Date().toISOString();
}

export function createAsset(fields: Pick<Asset, 'name' | 'purchasePrice' | 'purchaseDay'> & Partial<Asset>): Asset {
  const createdAt = fields.createdAt ?? now();
  return {
    id: newId(),
    categoryID: null,
    tags: [],
    note: '',
    currentValuation: null,
    status: 'active',
    retiredDay: null,
    soldDay: null,
    soldPrice: null,
    costMode: 'perDay',
    initialUsageCount: 0,
    currentMileage: null,
    targetUnitCost: null,
    expectedYears: null,
    expenses: [],
    usage: [],
    isPinned: false,
    isArchived: false,
    isSample: false,
    sortWeight: 0,
    createdAt,
    updatedAt: createdAt,
    deletedAt: null,
    ...fields,
  };
}

export function createExpense(fields: Pick<Expense, 'amount' | 'day'> & Partial<Expense>): Expense {
  return { id: newId(), kind: 'other', note: '', isIncludedInCost: true, ...fields };
}

export function createUsage(fields: Pick<UsageEntry, 'day'> & Partial<UsageEntry>): UsageEntry {
  return { id: newId(), count: 1, note: '', createdAt: now(), ...fields };
}

export function usageCount(asset: Asset): number {
  return asset.usage.reduce((total, entry) => total + entry.count, asset.initialUsageCount);
}

export function totalExpenses(asset: Asset): Decimal {
  return sum(asset.expenses.map((expense) => expense.amount));
}

export function includedExpenses(asset: Asset): Decimal {
  return sum(asset.expenses.filter((expense) => expense.isIncludedInCost).map((expense) => expense.amount));
}

/** 参与首页列表与汇总：真实拥有、未归档、不在回收站。 */
export function isTracked(asset: Asset): boolean {
  return asset.status !== 'wishlist' && !asset.isArchived && asset.deletedAt === null;
}

export function readAsset(json: unknown): Asset {
  const reader = new JsonReader(json);
  return {
    id: reader.id('id'),
    name: reader.text('name'),
    categoryID: reader.optional('categoryID', reader.id),
    tags: reader.list('tags', (tag) => {
      if (typeof tag !== 'string') throw new FormatError('Invalid tag');
      return tag;
    }),
    note: reader.text('note'),
    purchasePrice: reader.amount('purchasePrice'),
    purchaseDay: reader.day('purchaseDay'),
    currentValuation: reader.optional('currentValuation', reader.amount),
    status: reader.choice('status', ASSET_STATUSES),
    retiredDay: reader.optional('retiredDay', reader.day),
    soldDay: reader.optional('soldDay', reader.day),
    soldPrice: reader.optional('soldPrice', reader.amount),
    costMode: reader.choice('costMode', COST_MODES),
    initialUsageCount: reader.int('initialUsageCount'),
    currentMileage: reader.optional('currentMileage', reader.amount),
    targetUnitCost: reader.optional('targetUnitCost', reader.amount),
    expectedYears: reader.optional('expectedYears', reader.amount),
    expenses: reader.list('expenses', readExpense),
    usage: reader.list('usage', readUsage),
    isPinned: reader.flag('isPinned'),
    isArchived: reader.flag('isArchived'),
    isSample: reader.flag('isSample'),
    sortWeight: reader.int('sortWeight'),
    createdAt: reader.timestamp('createdAt'),
    updatedAt: reader.timestamp('updatedAt'),
    deletedAt: reader.optional('deletedAt', reader.timestamp),
  };
}

function readExpense(json: unknown): Expense {
  const reader = new JsonReader(json);
  return {
    id: reader.id('id'),
    amount: reader.amount('amount'),
    day: reader.day('day'),
    kind: reader.choice('kind', EXPENSE_KINDS),
    note: reader.text('note'),
    isIncludedInCost: reader.flag('isIncludedInCost'),
  };
}

function readUsage(json: unknown): UsageEntry {
  const reader = new JsonReader(json);
  return {
    id: reader.id('id'),
    day: reader.day('day'),
    count: reader.int('count'),
    note: reader.text('note'),
    createdAt: reader.timestamp('createdAt'),
  };
}

export function readCategory(json: unknown): Category {
  const reader = new JsonReader(json);
  return {
    id: reader.id('id'),
    name: reader.text('name'),
    symbol: reader.text('symbol'),
    colorHex: reader.text('colorHex'),
    sortOrder: reader.int('sortOrder'),
    presetKey: reader.optional('presetKey', reader.text),
  };
}

const PRESETS = [
  ['digital', 'phone', '4DA3FF'],
  ['desktop', 'monitor', '7C8CFF'],
  ['camera', 'camera', 'FF9F45'],
  ['entertainment', 'gamepad', 'C77DFF'],
  ['commute', 'car', '2EC4B6'],
  ['home', 'sofa', 'F2C14E'],
  ['clothing', 'shirt', 'FF6F91'],
  ['collectible', 'gem', 'E07A5F'],
  ['other', 'box', '8D99AE'],
] as const;

export type PresetKey = (typeof PRESETS)[number][0];

/** 系统预置分类。ID 固定，两台设备的备份合并时不会产生重复分类。 */
export const PRESET_CATEGORIES: readonly Category[] = PRESETS.map(([presetKey, symbol, colorHex], index) => ({
  id: `FEE10000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  name: '',
  symbol,
  colorHex,
  sortOrder: index,
  presetKey,
}));

export function presetCategoryId(key: PresetKey): string {
  return PRESET_CATEGORIES[PRESETS.findIndex(([presetKey]) => presetKey === key)]!.id;
}
