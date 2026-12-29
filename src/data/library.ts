import { encodeBackup, planMerge, type BackupDocument } from '../core/backup.ts';
import type { Day } from '../core/day.ts';
import type { Decimal } from '../core/decimal.ts';
import {
  createAsset, createExpense, newId, now, type Asset, type Category, type Expense, type UsageEntry,
} from '../core/models.ts';
import { moved, type Step } from '../core/order.ts';
import { compareText } from '../core/portfolio.ts';
import { customOrder } from '../core/query.ts';
import { INTEGER_LIMIT } from '../core/reader.ts';
import type { AppSettings } from '../core/settings.ts';
import type { FileStore } from './files.ts';
import { dropDanglingReferences, emptyLibrary, saveLibrary, type LibraryState } from './library-file.ts';

export const TRASH_RETENTION_DAYS = 30;

/** undefined 表示不改动图片，null 表示移除，字符串为新的 data URL。 */
export type ImageChange = string | null | undefined;

/** 要修改的内容不存在，可能刚被前一个操作删除。 */
export class MissingItemError extends Error {}

/** 首页模块要在现有顺序上修改，因此只能用函数形式。 */
export type SettingsChange =
  | (Partial<Omit<AppSettings, 'homeModules'>> & { readonly homeModules?: never })
  | ((current: AppSettings) => Partial<AppSettings>);

const IMAGE_FILE = /^image-.+\.txt$/;

/** 按加入的顺序依次执行，前一个结束后才开始下一个。失败的不影响后面的。 */
class Queue {
  private last: Promise<unknown> = Promise.resolve();

  add<T>(work: () => Promise<T>): Promise<T> {
    const result = this.last.then(work);
    this.last = result.catch(() => undefined);
    return result;
  }
}

/**
 * 所有写操作的唯一入口。每个方法要么整体成功并落盘，要么抛错并保持原状。
 *
 * 操作按调用顺序依次执行。界面上的数据可能已经过时：前一个操作也许还没有保存完。
 * 因此参数只描述改动，不接收整份旧数据；要参照现有内容时传入函数，执行时才得到最新的一份。
 */
export class Library {
  private readonly files: FileStore;
  private current: LibraryState;
  private readonly changes = new Queue();
  /** 要显示的图片。与写操作分开排队，读得慢时不耽误保存。 */
  private readonly imageReads = new Queue();
  private readonly listeners = new Set<() => void>();
  /** 最近一次保存留下的内容，它们引用的图片要保留。打开后还没有保存过时为 null，这时不知道上一份数据引用了哪些图片。 */
  private saved: readonly LibraryState[] | null = null;
  /** 正在导出的内容。它引用的图片要留到导出完。 */
  private readonly exporting = new Set<LibraryState>();

  constructor(files: FileStore, state: LibraryState) {
    this.files = files;
    this.current = state;
  }

  get state(): LibraryState {
    return this.current;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * 物品图片的 data URL；没有图片时返回 null。
   *
   * 读完一张再读下一张：如果同时要很多张，手机外壳读得比网页收得快时，
   * 还没送出的内容会占满系统给 App 的内存。轮到时已经不用显示的跳过，返回 null。
   */
  image(assetID: string, isNeeded: () => boolean = () => true): Promise<string | null> {
    return this.imageReads.add(async () => (isNeeded() ? this.readImage(assetID) : null));
  }

  // 物品

  /** 新物品排在自定义排序的最前面。 */
  create(asset: Asset, image: ImageChange = null): Promise<void> {
    return this.commit(async (state) => {
      const added = { ...asset, sortWeight: firstWeight(state.assets) };
      return this.withImage({ ...state, assets: [...state.assets, added] }, asset.id, image);
    });
  }

  update(id: string, change: (asset: Asset) => Asset, image?: ImageChange): Promise<void> {
    return this.commit((state) => this.withImage(replaceAsset(state, id, change), id, image));
  }

  retire(id: string, retiredDay: Day): Promise<void> {
    return this.edit(id, (asset) => ({ ...asset, status: 'retired', retiredDay }));
  }

  /** 先退役后卖出的物品会保留退役日期。 */
  sell(id: string, soldDay: Day, soldPrice: Decimal): Promise<void> {
    return this.edit(id, (asset) => ({ ...asset, status: 'sold', soldDay, soldPrice }));
  }

  reactivate(id: string): Promise<void> {
    return this.edit(id, (asset) => ({ ...asset, status: 'active', retiredDay: null, soldDay: null, soldPrice: null }));
  }

  /** 心愿转为正式资产：预计价格作为购入价格。 */
  convertWish(id: string, purchaseDay: Day): Promise<void> {
    return this.edit(id, (asset) => ({ ...asset, status: 'active', purchaseDay }));
  }

  setPinned(id: string, isPinned: boolean): Promise<void> {
    return this.edit(id, (asset) => ({ ...asset, isPinned }));
  }

  setArchived(id: string, isArchived: boolean): Promise<void> {
    return this.edit(id, (asset) => ({ ...asset, isArchived }));
  }

  /** 复制基本信息和图片，返回新物品的 ID。费用、使用记录和退役 / 卖出信息属于原物品，不复制。 */
  async duplicate(id: string, rename: (name: string) => string): Promise<string> {
    const copyID = newId();
    await this.commit(async (state) => {
      const source = itemWith(state.assets, id);
      const { purchasePrice, purchaseDay, categoryID, tags, note, currentValuation, costMode } = source;
      const copy = createAsset({
        id: copyID, name: rename(source.name),
        purchasePrice, purchaseDay, categoryID, tags, note, currentValuation, costMode,
        status: source.status === 'wishlist' ? 'wishlist' : 'active',
        targetUnitCost: source.targetUnitCost, expectedYears: source.expectedYears, isSample: source.isSample,
        sortWeight: firstWeight(state.assets),
      });
      return this.withImage({ ...state, assets: [...state.assets, copy] }, copyID, await this.readImage(id));
    });
    return copyID;
  }

  /** 在自定义排序中移动一位。 */
  moveAsset(id: string, step: Step): Promise<void> {
    return this.commit((state) => {
      const order = moved(customOrder(state.assets), (asset) => asset.id === id, step);
      const weights = new Map(order.map((asset, index) => [asset.id, index]));
      const assets = state.assets.map((asset) => {
        const sortWeight = weights.get(asset.id) ?? asset.sortWeight;
        return sortWeight === asset.sortWeight ? asset : { ...asset, sortWeight, updatedAt: now() };
      });
      return { ...state, assets };
    });
  }

  // 使用记录与费用

  addUsage(id: string, entry: UsageEntry): Promise<void> {
    return this.edit(id, (asset) => ({ ...asset, usage: [...asset.usage, entry] }));
  }

  undoLastUsage(id: string): Promise<void> {
    return this.edit(id, (asset) => {
      const latest = latestUsage(asset);
      return { ...asset, usage: asset.usage.filter((entry) => entry !== latest) };
    });
  }

  deleteUsage(id: string, entryID: string): Promise<void> {
    return this.edit(id, (asset) => ({ ...asset, usage: asset.usage.filter((entry) => entry.id !== entryID) }));
  }

  /** expenseID 为 null 时新增。 */
  saveExpense(id: string, expenseID: string | null, fields: Omit<Expense, 'id'>): Promise<void> {
    return this.edit(id, (asset) => ({
      ...asset,
      expenses: expenseID === null
        ? [...asset.expenses, createExpense(fields)]
        : replaceItem(asset.expenses, expenseID, (expense) => ({ ...expense, ...fields })),
    }));
  }

  deleteExpense(id: string, expenseID: string): Promise<void> {
    return this.edit(id, (asset) => ({
      ...asset, expenses: asset.expenses.filter((expense) => expense.id !== expenseID),
    }));
  }

  // 回收站

  moveToTrash(id: string, deletedAt = now()): Promise<void> {
    return this.edit(id, (asset) => ({ ...asset, deletedAt }));
  }

  restoreFromTrash(id: string): Promise<void> {
    return this.edit(id, (asset) => ({ ...asset, deletedAt: null }));
  }

  /** 只删除仍在回收站里的物品，刚刚恢复的不受影响。 */
  deletePermanently(ids: Iterable<string>): Promise<void> {
    const removed = new Set(ids);
    return this.commit((state) => ({
      ...state, assets: state.assets.filter((asset) => asset.deletedAt === null || !removed.has(asset.id)),
    }));
  }

  /** 启动时调用，清理超过保留期的物品。 */
  async purgeExpiredTrash(): Promise<void> {
    const deadline = new Date(Date.now() - TRASH_RETENTION_DAYS * 86_400_000).toISOString();
    const expired = this.current.assets.filter((asset) => asset.deletedAt !== null && asset.deletedAt < deadline);
    if (expired.length > 0) await this.deletePermanently(expired.map((asset) => asset.id));
  }

  // 分类

  /** id 为 null 时新增，排在最后。 */
  saveCategory(id: string | null, fields: Pick<Category, 'name' | 'symbol' | 'colorHex'>): Promise<void> {
    return this.commit((state) => ({
      ...state,
      categories: id === null
        ? numbered([...state.categories, { id: newId(), sortOrder: 0, presetKey: null, ...fields }])
        : replaceItem(state.categories, id, (category) => ({ ...category, ...fields })),
    }));
  }

  /** 分类下的物品会变成“未分类”，不会被删除。 */
  deleteCategory(id: string): Promise<void> {
    return this.commit((state) => ({
      ...state,
      categories: state.categories.filter((category) => category.id !== id),
      assets: state.assets.map((asset) =>
        asset.categoryID === id ? { ...asset, categoryID: null, updatedAt: now() } : asset,
      ),
    }));
  }

  moveCategory(id: string, step: Step): Promise<void> {
    return this.commit((state) => ({
      ...state,
      categories: numbered(moved(state.categories, (category) => category.id === id, step)),
    }));
  }

  // 设置、示例与清空

  updateSettings(change: SettingsChange): Promise<void> {
    return this.commit((state) => {
      const changed = typeof change === 'function' ? change(state.settings) : change;
      return { ...state, settings: { ...state.settings, ...changed } };
    });
  }

  /** ID 固定，重复导入不会产生重复物品；还在回收站里的示例会被恢复。 */
  importSamples(samples: readonly Asset[]): Promise<void> {
    return this.commit((state) => {
      const existing = new Set(state.assets.map((asset) => asset.id));
      const sampleIDs = new Set(samples.map((sample) => sample.id));
      const knownCategories = new Set(state.categories.map((category) => category.id));
      const restored = state.assets.map((asset) =>
        sampleIDs.has(asset.id) && asset.deletedAt ? { ...asset, deletedAt: null, updatedAt: now() } : asset,
      );
      const added = samples
        .filter((sample) => !existing.has(sample.id))
        .map((sample) => (knownCategories.has(sample.categoryID ?? '') ? sample : { ...sample, categoryID: null }));
      return { ...state, assets: [...restored, ...added] };
    });
  }

  deleteSamples(): Promise<void> {
    return this.commit((state) => ({ ...state, assets: state.assets.filter((asset) => !asset.isSample) }));
  }

  /** 清空物品、图片和自定义分类，界面偏好保留。 */
  deleteEverything(): Promise<void> {
    return this.commit((state) => ({
      ...emptyLibrary(), settings: { ...state.settings, defaultCategoryID: null },
    }), { keepsPrevious: false });
  }

  // 备份

  /**
   * 分段给出备份文件的内容。等前面的操作保存完再开始，刚做的改动也会包含在内。
   * 导出期间仍可保存其他改动，备份里始终是开始时的内容。
   */
  async *exportBackup(): AsyncGenerator<string> {
    const state = await this.changes.add(async () => {
      const snapshot = { ...this.current };
      this.exporting.add(snapshot);
      return snapshot;
    });
    try {
      const { settings, categories, assets } = state;
      yield* encodeBackup({ exportedAt: now(), settings, categories, assets, images: this.imagesOf(state) });
    } finally {
      this.exporting.delete(state);
      // 导出期间删除的图片，现在可以清理了。
      await this.changes.add(() => this.removeUnusedImages());
    }
  }

  /** 让本地数据与备份完全一致。 */
  replaceAll(document: BackupDocument): Promise<void> {
    return this.commit((state) =>
      this.withImages({
        settings: document.settings ?? state.settings,
        categories: [...document.categories].sort((a, b) => a.sortOrder - b.sortOrder),
        assets: document.assets,
        images: new Map(),
      }, document),
    );
  }

  /** 只新增或更新，不删除本地数据；已有分类和设置保留本地版本。 */
  merge(document: BackupDocument): Promise<void> {
    return this.commit(async (state) => {
      const plan = planMerge(state.assets, document.assets);
      const incoming = document.assets.filter((asset) => !plan.skipped.has(asset.id));
      const written = new Set(incoming.map((asset) => asset.id));
      const knownCategories = new Set(state.categories.map((category) => category.id));
      const addedCategories = document.categories.filter((category) => !knownCategories.has(category.id));
      return this.withImages({
        ...state,
        categories: numbered([...state.categories, ...addedCategories]),
        assets: [...state.assets.filter((asset) => !written.has(asset.id)), ...incoming],
        images: new Map([...state.images].filter(([id]) => !written.has(id))),
      }, { ...document, assets: incoming });
    });
  }

  // 内部实现

  /** 物品 ID 和 Base64 图片数据。取走一张再读下一张，不会同时占用内存。 */
  private async *imagesOf(state: LibraryState): AsyncGenerator<readonly [string, string]> {
    for (const [assetID, name] of state.images) {
      const url = await this.files.read(name);
      if (url) yield [assetID, url.slice(url.indexOf(',') + 1)];
    }
  }

  private edit(id: string, change: (asset: Asset) => Asset): Promise<void> {
    return this.commit((state) => replaceAsset(state, id, change));
  }

  private async readImage(assetID: string): Promise<string | null> {
    const name = this.current.images.get(assetID);
    return name === undefined ? null : this.files.read(name);
  }

  private commit(
    change: (state: LibraryState) => LibraryState | Promise<LibraryState>, { keepsPrevious = true } = {},
  ): Promise<void> {
    return this.changes.add(async () => {
      const previous = this.current;
      const next = dropDanglingReferences(await change(previous));
      await saveLibrary(this.files, keepsPrevious ? previous : next, next);
      this.current = next;
      // 上一次保存的内容仍可能用于恢复。
      this.saved = keepsPrevious ? [previous, next] : [next];
      for (const listener of this.listeners) listener();
      await this.removeUnusedImages();
    });
  }

  /** 图片每次写成新文件，保存失败时旧数据引用的图片不受影响。 */
  private async withImage(state: LibraryState, assetID: string, image: ImageChange): Promise<LibraryState> {
    if (image === undefined) return state;
    const images = new Map(state.images);
    images.delete(assetID);
    if (image !== null) {
      const name = `image-${newId()}.txt`;
      await this.files.write(name, image);
      images.set(assetID, name);
    }
    return { ...state, images };
  }

  private async withImages(state: LibraryState, document: BackupDocument): Promise<LibraryState> {
    let result = state;
    for (const { id } of document.assets) {
      const data = document.images.get(id);
      if (data) result = await this.withImage(result, id, `data:${imageType(data)};base64,${data}`);
    }
    return result;
  }

  /** 清理失败不影响数据，下次保存会重试。必须排队执行：保存时会先写入新图片，那时还没有内容引用它。 */
  private async removeUnusedImages(): Promise<void> {
    if (!this.saved) return;
    try {
      const names = await this.files.list();
      const used = new Set([...this.saved, ...this.exporting].flatMap((state) => [...state.images.values()]));
      const unused = names.filter((name) => IMAGE_FILE.test(name) && !used.has(name));
      if (unused.length > 0) await this.files.remove(unused);
    } catch (error) {
      console.warn('Could not remove unused images', error);
    }
  }
}

export function latestUsage(asset: Asset): UsageEntry | undefined {
  return [...asset.usage].sort((a, b) => compareText(b.createdAt, a.createdAt))[0];
}

/** 找不到时抛错，不能让已经删除的内容重新出现。 */
function itemWith<T extends { readonly id: string }>(items: readonly T[], id: string): T {
  const found = items.find((item) => item.id === id);
  if (!found) throw new MissingItemError(id);
  return found;
}

function replaceItem<T extends { readonly id: string }>(items: readonly T[], id: string, change: (item: T) => T): T[] {
  const changed = change(itemWith(items, id));
  return items.map((item) => (item.id === id ? changed : item));
}

function replaceAsset(state: LibraryState, id: string, change: (asset: Asset) => Asset): LibraryState {
  return { ...state, assets: replaceItem(state.assets, id, (asset) => ({ ...change(asset), updatedAt: now() })) };
}

/** 排在自定义排序最前面的位置。 */
function firstWeight(assets: readonly Asset[]): number {
  return Math.max(Math.min(0, ...assets.map((asset) => asset.sortWeight)) - 1, -INTEGER_LIMIT);
}

/** 分类的排序值就是它在列表中的位置。 */
function numbered(categories: readonly Category[]): Category[] {
  return categories.map((category, sortOrder) => ({ ...category, sortOrder }));
}

/** 按 Base64 开头几个字符识别图片格式。 */
function imageType(base64: string): string {
  if (base64.startsWith('iVBOR')) return 'image/png';
  if (base64.startsWith('UklGR')) return 'image/webp';
  return 'image/jpeg';
}
