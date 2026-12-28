import { addDays, type Day } from '../core/day.ts';
import { Decimal } from '../core/decimal.ts';
import { createAsset, presetCategoryId, type Asset, type PresetKey } from '../core/models.ts';
import { t } from '../i18n/index.ts';

/** 仅在用户主动点击“导入示例数据”时使用。 */
export function sampleAssets(today: Day): Asset[] {
  const make = (
    index: number, name: string, price: number, daysAgo: number, category: PresetKey, target: number,
    fields: Partial<Asset> = {},
  ): Asset =>
    createAsset({
      id: `FEE10000-0000-4000-8001-${String(index).padStart(12, '0')}`,
      name,
      purchasePrice: Decimal.fromInt(price),
      purchaseDay: addDays(today, -daysAgo),
      categoryID: presetCategoryId(category),
      targetUnitCost: Decimal.fromInt(target),
      sortWeight: index,
      isSample: true,
      ...fields,
    });
  return [
    make(1, t.sample.car, 245_000, 1100, 'commute', 100),
    make(2, t.sample.laptop, 10_499, 720, 'digital', 8),
    make(3, t.sample.phone, 7999, 400, 'digital', 10),
    make(4, t.sample.camera, 7499, 260, 'camera', 100, { costMode: 'perUse', initialUsageCount: 10 }),
  ];
}
