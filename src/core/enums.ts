// 这些取值会原样写进备份文件，改名等于改动备份格式。

export const ASSET_STATUSES = ['active', 'retired', 'sold', 'wishlist'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
/** 真实拥有过的状态，不含心愿。 */
export const OWNED_STATUSES = ['active', 'retired', 'sold'] as const satisfies readonly AssetStatus[];

/** perDistance 为预留：目前以“当前里程”作为分母，暂不支持里程记录。 */
export const COST_MODES = ['perDay', 'perUse', 'perDistance'] as const;
export type CostMode = (typeof COST_MODES)[number];

export const EXPENSE_KINDS = ['accessory', 'repair', 'insurance', 'fuel', 'maintenance', 'other'] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number];

/** inclusive：购入当天计为第 1 天；exclusive：不计购入当天。 */
export const DAY_COUNTINGS = ['inclusive', 'exclusive'] as const;
export type DayCounting = (typeof DAY_COUNTINGS)[number];

export const TOTAL_SCOPES = ['activeOnly', 'allUnsold'] as const;
export type TotalScope = (typeof TOTAL_SCOPES)[number];

/** preferValuation：填写了当前估值就用估值，否则用购入价格。 */
export const VALUE_BASES = ['preferValuation', 'purchasePrice'] as const;
export type ValueBasis = (typeof VALUE_BASES)[number];

export const ASSET_SORTS = ['dailyCost', 'purchasePrice', 'purchaseDate', 'heldDays', 'name', 'custom'] as const;
export type AssetSort = (typeof ASSET_SORTS)[number];

export const THEMES = ['dark', 'light', 'system'] as const;
export type ThemeChoice = (typeof THEMES)[number];

export const ACCENTS = ['neonGreen', 'sky', 'amber', 'coral', 'violet'] as const;
export type AccentChoice = (typeof ACCENTS)[number];

export const LAYOUTS = ['grid', 'list'] as const;
export type HomeLayout = (typeof LAYOUTS)[number];

export const CARD_STYLES = ['sticker', 'plain'] as const;
export type CardStyle = (typeof CARD_STYLES)[number];

export const DENSITIES = ['comfortable', 'compact'] as const;
export type Density = (typeof DENSITIES)[number];

export const HOME_MODULES = ['totals', 'statusBar', 'perUse', 'categories'] as const;
export type HomeModule = (typeof HOME_MODULES)[number];
