import { isAmount } from './money.ts';
import { readAsset, readCategory, type Asset, type Category } from './models.ts';
import { FormatError, JsonReader } from './reader.ts';
import { readSettings, type AppSettings } from './settings.ts';

/** 改动备份格式时递增，并在 decodeBackup 里升级旧版本。 */
export const BACKUP_VERSION = 1;
const FORMAT_NAME = 'feel.backup';

export interface BackupDocument {
  readonly exportedAt: string;
  readonly settings: AppSettings | null;
  readonly categories: readonly Category[];
  readonly assets: readonly Asset[];
  /** 物品 ID → Base64 图片数据。 */
  readonly images: ReadonlyMap<string, string>;
}

/** 要写进备份文件的内容。图片可以一边读取一边给出。 */
export interface BackupSource extends Omit<BackupDocument, 'images'> {
  readonly images: Iterable<readonly [string, string]> | AsyncIterable<readonly [string, string]>;
}

export type BackupProblem =
  | 'unreadable' | 'notFeelBackup' | 'newerVersion' | 'duplicateIdentifier' | 'brokenReference' | 'invalidAsset';

export class BackupError extends Error {
  readonly problem: BackupProblem;
  /** 仅 invalidAsset：出错物品的名称。 */
  readonly assetName: string;

  constructor(problem: BackupProblem, assetName = '') {
    super(`${problem} ${assetName}`.trim());
    this.problem = problem;
    this.assetName = assetName;
  }
}

/**
 * 分段给出备份文件的内容，每张图片单独一段。
 * 图片多时整份有几百 MB，手机一次放不下，也放不进发给外壳的一条消息。
 */
export async function* encodeBackup({ images, ...content }: BackupSource): AsyncGenerator<string> {
  const text = JSON.stringify({ format: FORMAT_NAME, version: BACKUP_VERSION, ...content }, null, 2);
  // 去掉末尾的换行和“}”，接着写图片。
  yield `${text.slice(0, -2)},\n  "images": [`;
  let separator = '\n    ';
  for await (const [assetID, data] of images) {
    yield separator + JSON.stringify({ assetID, data });
    separator = ',\n    ';
  }
  yield '\n  ]\n}';
}

/** 解码并完整校验。只要抛出 BackupError，调用方就不应改动任何现有数据。 */
export function decodeBackup(text: string): BackupDocument {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new BackupError('unreadable');
  }
  const { format, version } = (json ?? {}) as { format?: unknown; version?: unknown };
  if (format !== FORMAT_NAME || !Number.isInteger(version) || (version as number) < 1) {
    throw new BackupError('notFeelBackup');
  }
  if ((version as number) > BACKUP_VERSION) throw new BackupError('newerVersion');
  try {
    const document = read(new JsonReader(json));
    validate(document);
    return document;
  } catch (error) {
    throw error instanceof FormatError ? new BackupError('unreadable') : error;
  }
}

function read(reader: JsonReader): BackupDocument {
  const images = reader.list('images', (item) => {
    const image = new JsonReader(item);
    const data = image.text('data');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length % 4 !== 0) throw new FormatError('Invalid image');
    return [image.id('assetID'), data] as const;
  });
  assertUnique(images.map(([id]) => id));
  return {
    exportedAt: reader.timestamp('exportedAt'),
    settings: reader.has('settings') ? readSettings(reader.raw('settings')) : null,
    categories: reader.list('categories', readCategory),
    assets: reader.list('assets', readAsset),
    images: new Map(images),
  };
}

export function validate({ categories, assets, images }: Pick<BackupDocument, 'categories' | 'assets' | 'images'>): void {
  assertUnique(categories.map((category) => category.id));
  assertUnique(assets.map((asset) => asset.id));
  assertUnique(assets.flatMap((asset) => asset.expenses.map((expense) => expense.id)));
  assertUnique(assets.flatMap((asset) => asset.usage.map((entry) => entry.id)));

  const categoryIDs = new Set(categories.map((category) => category.id));
  const assetIDs = new Set(assets.map((asset) => asset.id));
  const isLinked =
    assets.every((asset) => asset.categoryID === null || categoryIDs.has(asset.categoryID)) &&
    [...images.keys()].every((id) => assetIDs.has(id));
  if (!isLinked) throw new BackupError('brokenReference');

  const broken = assets.find((asset) => !isValid(asset));
  if (broken) throw new BackupError('invalidAsset', broken.name);
}

function assertUnique(ids: readonly string[]): void {
  if (new Set(ids).size !== ids.length) throw new BackupError('duplicateIdentifier');
}

function isValid(asset: Asset): boolean {
  const amounts = [
    asset.purchasePrice, asset.currentValuation, asset.soldPrice, asset.targetUnitCost, asset.currentMileage,
    asset.expectedYears, ...asset.expenses.map((expense) => expense.amount),
  ];
  const counts = [asset.initialUsageCount, ...asset.usage.map((entry) => entry.count)];
  if (!asset.name.trim() || !amounts.every((amount) => amount === null || isAmount(amount))) return false;
  if (!counts.every((count) => count >= 0 && count <= 1_000_000)) return false;
  switch (asset.status) {
    case 'active':
    case 'wishlist':
      return true;
    case 'retired':
      return asset.retiredDay !== null && asset.retiredDay >= asset.purchaseDay;
    case 'sold':
      return asset.soldDay !== null && asset.soldDay >= (asset.retiredDay ?? asset.purchaseDay);
  }
}

export interface MergePlan {
  readonly inserted: ReadonlySet<string>;
  readonly updated: ReadonlySet<string>;
  readonly skipped: ReadonlySet<string>;
}

/** 合并导入：按 ID 匹配，更新时间较新的一方胜出，整件物品（含费用和使用记录）一起替换。 */
export function planMerge(existing: readonly Asset[], incoming: readonly Asset[]): MergePlan {
  const updatedAt = new Map(existing.map((asset) => [asset.id, asset.updatedAt]));
  const plan = { inserted: new Set<string>(), updated: new Set<string>(), skipped: new Set<string>() };
  for (const asset of incoming) {
    const current = updatedAt.get(asset.id);
    const target = current === undefined ? plan.inserted : asset.updatedAt > current ? plan.updated : plan.skipped;
    target.add(asset.id);
  }
  return plan;
}
