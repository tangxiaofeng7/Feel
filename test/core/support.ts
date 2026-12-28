import { parseDay, type Day } from '../../src/core/day.ts';
import { Decimal } from '../../src/core/decimal.ts';
import { createAsset, type Asset } from '../../src/core/models.ts';
import { PortfolioCalculator } from '../../src/core/portfolio.ts';
import { DEFAULT_SETTINGS, type AppSettings } from '../../src/core/settings.ts';

export function day(text: string): Day {
  const value = parseDay(text);
  if (!value) throw new Error(`Bad test date ${text}`);
  return value;
}

export function dec(text: string | number): Decimal {
  const value = Decimal.parse(String(text));
  if (!value) throw new Error(`Bad test amount ${text}`);
  return value;
}

export function makeAsset(name = '物品', fields: Partial<Asset> = {}): Asset {
  return createAsset({
    name, purchasePrice: dec(1000), purchaseDay: day('2024-01-01'), createdAt: '2023-11-14T22:13:20.000Z', ...fields,
  });
}

export function portfolio(settings: Partial<AppSettings> = {}): PortfolioCalculator {
  return new PortfolioCalculator({ ...DEFAULT_SETTINGS, ...settings });
}
