import {
  ACCENTS, ASSET_SORTS, CARD_STYLES, DAY_COUNTINGS, DENSITIES, HOME_MODULES, LAYOUTS, THEMES, TOTAL_SCOPES, VALUE_BASES,
  type AccentChoice, type AssetSort, type CardStyle, type DayCounting, type Density, type HomeLayout, type HomeModule,
  type ThemeChoice, type TotalScope, type ValueBasis,
} from './enums.ts';
import { CURRENCIES } from './money.ts';
import { normalizeId } from './reader.ts';

export interface HomeModuleSetting {
  readonly module: HomeModule;
  readonly isVisible: boolean;
}

export interface AppSettings {
  readonly theme: ThemeChoice;
  readonly accent: AccentChoice;
  readonly layout: HomeLayout;
  readonly cardStyle: CardStyle;
  readonly density: Density;
  readonly currencyCode: string;
  readonly fractionDigits: number;
  readonly dayCounting: DayCounting;
  readonly totalScope: TotalScope;
  readonly valueBasis: ValueBasis;
  readonly homeModules: readonly HomeModuleSetting[];
  readonly defaultSort: AssetSort;
  readonly sortAscending: boolean;
  readonly defaultCategoryID: string | null;
  readonly showsRetired: boolean;
  readonly showsSold: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  accent: 'neonGreen',
  layout: 'grid',
  cardStyle: 'sticker',
  density: 'comfortable',
  currencyCode: 'CNY',
  fractionDigits: 2,
  dayCounting: 'inclusive',
  totalScope: 'activeOnly',
  valueBasis: 'preferValuation',
  homeModules: HOME_MODULES.map((module) => ({ module, isVisible: true })),
  defaultSort: 'purchaseDate',
  sortAscending: false,
  defaultCategoryID: null,
  showsRetired: true,
  showsSold: true,
};

/** 单个字段缺失或取值未知时退回默认值，不让整份偏好作废。新增字段时在这里补一行。 */
export function readSettings(value: unknown): AppSettings {
  const json = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const base = DEFAULT_SETTINGS;
  const choice = <T extends string>(key: keyof AppSettings, values: readonly T[]): T =>
    values.find((item) => item === json[key]) ?? (base[key] as T);
  const flag = (key: keyof AppSettings): boolean =>
    typeof json[key] === 'boolean' ? json[key] : (base[key] as boolean);
  const digits = json['fractionDigits'];
  return {
    theme: choice('theme', THEMES),
    accent: choice('accent', ACCENTS),
    layout: choice('layout', LAYOUTS),
    cardStyle: choice('cardStyle', CARD_STYLES),
    density: choice('density', DENSITIES),
    currencyCode: choice('currencyCode', CURRENCIES),
    fractionDigits: Number.isInteger(digits) ? Math.min(Math.max(digits as number, 0), 2) : base.fractionDigits,
    dayCounting: choice('dayCounting', DAY_COUNTINGS),
    totalScope: choice('totalScope', TOTAL_SCOPES),
    valueBasis: choice('valueBasis', VALUE_BASES),
    homeModules: readModules(json['homeModules']),
    defaultSort: choice('defaultSort', ASSET_SORTS),
    sortAscending: flag('sortAscending'),
    defaultCategoryID: normalizeId(json['defaultCategoryID']),
    showsRetired: flag('showsRetired'),
    showsSold: flag('showsSold'),
  };
}

/** 去掉重复和未知模块，并把新版本增加的模块补到末尾。 */
function readModules(value: unknown): HomeModuleSetting[] {
  const result = new Map<HomeModule, HomeModuleSetting>();
  for (const item of Array.isArray(value) ? value : []) {
    const module = HOME_MODULES.find((name) => name === item?.module);
    if (module && !result.has(module)) result.set(module, { module, isVisible: item.isVisible !== false });
  }
  for (const setting of DEFAULT_SETTINGS.homeModules) {
    if (!result.has(setting.module)) result.set(setting.module, setting);
  }
  return [...result.values()];
}
