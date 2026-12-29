import { readFileSync } from 'node:fs';
import { parseDay } from '../../../src/core/day.ts';
import { Decimal } from '../../../src/core/decimal.ts';
import {
  createAsset, createExpense, createUsage, PRESET_CATEGORIES, presetCategoryId, type Asset, type Category,
} from '../../../src/core/models.ts';
import { DEFAULT_SETTINGS, type AppSettings } from '../../../src/core/settings.ts';
import { encodeLibrary, LIBRARY_FILE } from '../../../src/data/library-file.ts';
import type { Shell } from './shell.ts';

// 直接准备好数据文件，不必逐个点击录入。

export const day = (text: string) => parseDay(text)!;
export const dec = (text: string) => Decimal.parse(text)!;
/** 固定的 ID，便于直接打开某个物品的页面。 */
export const idOf = (number: number) => `ABCDEF00-0000-4000-8000-${String(number).padStart(12, '0')}`;

let created = 0;

export function asset(number: number, name: string, price: string, purchased: string, fields: Partial<Asset> = {}): Asset {
  created += 1;
  return createAsset({
    id: idOf(number), name, purchasePrice: dec(price), purchaseDay: day(purchased),
    createdAt: new Date(Date.UTC(2026, 0, 1) + created * 1000).toISOString(), ...fields,
  });
}

/** 一张真实照片的 data URL。 */
export const photo = `data:image/jpeg;base64,${readFileSync(new URL('photo.jpg', import.meta.url)).toString('base64')}`;

export interface SavedData {
  readonly assets?: readonly Asset[];
  readonly categories?: readonly Category[];
  readonly settings?: Partial<AppSettings>;
  /** 物品 ID → data URL。 */
  readonly images?: Readonly<Record<string, string>>;
}

export function store(
  shell: Shell, { assets = [], categories = PRESET_CATEGORIES, settings = {}, images = {} }: SavedData,
): void {
  const names = new Map(Object.keys(images).map((id) => [id, `image-${id}.txt`]));
  for (const [id, url] of Object.entries(images)) shell.files.set(`image-${id}.txt`, url);
  shell.files.set(LIBRARY_FILE, encodeLibrary({
    assets, categories, settings: { ...DEFAULT_SETTINGS, ...settings }, images: names,
  }));
}

/** 每种状态和成本模式各有一件，数额便于手算。 */
export const TYPICAL: readonly Asset[] = [
  asset(1, '相机', '7000', '2026-01-10', {
    costMode: 'perUse', initialUsageCount: 2, targetUnitCost: dec('100'), categoryID: presetCategoryId('camera'),
    tags: ['旅行'], note: '索尼微单',
    usage: [createUsage({ id: idOf(11), day: day('2026-02-01'), count: 1, createdAt: '2026-02-01T00:00:00.000Z' })],
    expenses: [createExpense({ id: idOf(12), amount: dec('200'), day: day('2026-02-01'), kind: 'accessory', note: '镜头盖' })],
  }),
  asset(2, '沙发', '3000', '2026-12-10', { currentValuation: dec('2000'), categoryID: presetCategoryId('home') }),
  asset(3, '旧手机', '1000', '2026-12-01', { status: 'retired', retiredDay: day('2026-12-10'), categoryID: presetCategoryId('digital') }),
  asset(4, '平板', '2000', '2026-10-01', {
    status: 'sold', soldDay: day('2026-12-20'), soldPrice: dec('1200'), categoryID: presetCategoryId('digital'),
  }),
  asset(5, '汽车', '20000', '2026-12-19', {
    costMode: 'perDistance', currentMileage: dec('5000'), categoryID: presetCategoryId('commute'),
  }),
  asset(6, '投影仪', '3999', '2026-12-28', { status: 'wishlist', targetUnitCost: dec('2'), expectedYears: dec('4') }),
  asset(7, '旧书桌', '500', '2020-01-01', { isArchived: true }),
  asset(8, '坏耳机', '300', '2024-01-01', { deletedAt: '2026-12-20T00:00:00.000Z' }),
];

/** 全部页面，包括各种物品的详情和编辑页。 */
export const ROUTES: readonly string[] = [
  'home', 'wishlist', 'statistics', 'settings', 'appearance', 'home-settings', 'calculation', 'categories', 'reorder',
  'backup', 'archive', 'trash', 'new', 'new-wish',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((number) => `asset/${idOf(number)}`),
  ...[1, 2, 3, 4, 5, 6].map((number) => `edit/${idOf(number)}`),
];
