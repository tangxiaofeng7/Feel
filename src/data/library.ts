import { planMerge, type BackupDocument } from '../core/backup.ts';
import type { Day } from '../core/day.ts';
import type { Decimal } from '../core/decimal.ts';
import {
  createAsset, newId, now, type Asset, type Category, type Expense, type UsageEntry,
} from '../core/models.ts';
import { compareText } from '../core/portfolio.ts';
import type { AppSettings } from '../core/settings.ts';
import type { FileStore } from './files.ts';
import { emptyLibrary, saveLibrary, type LibraryState } from './library-file.ts';

export const TRASH_RETENTION_DAYS = 30;

/** undefined 表示不改动图片，null 表示移除，字符串为新的 data URL。 */
export type ImageChange = string | null | undefined;

const IMAGE_FILE = /^image-.+\.txt$/;

/**
 * 所有写操作的唯一入口。每个方法要么整体成功并落盘，要么抛错并保持原状。
 * 操作按调用顺序依次执行，不会互相覆盖。
 */
export class Library {
  private readonly files: FileStore;
  private current: LibraryState;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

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

  asset(id: string): Asset | undefined {
    return this.current.assets.find((asset) => asset.id === id);
  }

  /** 物品图片的 data URL；没有图片时返回 null。 */
  async image(assetID: string): Promise<string | null> {
    const name = this.current.images.get(assetID);
    return name === undefined ? null : this.files.read(name);
  }

  // 物品

  /** 新物品排在自定义排序的最前面。 */
  create(asset: Asset, image: ImageChange = null): Promise<void> {
    return this.commit(async (state) => {
      const sortWeight = Math.min(0, ...state.assets.map((item) => item.sortWeight)) - 1;
      const added = { ...state, assets: [...state.assets, { ...asset, sortWeight }] };
      return this.withImage(added, asset.id, image);
    });
  }

  update(asset: Asset, image?: ImageChange): Promise<void> {
    return this.commit(async (state) => {
      const updated = replaceAsset(state, asset.id, () => ({ ...asset, updatedAt: now() }));
      return this.withImage(updated, asset.id, image);
    });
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

  /** 复制基本信息和图片。费用、使用记录和退役 / 卖出信息属于原物品，不复制。 */
  async duplicate(source: Asset, name: string): Promise<string> {
    const { purchasePrice, purchaseDay, categoryID, tags, note, currentValuation, costMode } = source;
    const copy = createAsset({
      name, purchasePrice, purchaseDay, categoryID, tags, note, currentValuation, costMode,
      status: source.status === 'wishlist' ? 'wishlist' : 'active',
      targetUnitCost: source.targetUnitCost, expectedYears: source.expectedYears, isSample: source.isSample,
    });
    await this.create(copy, await this.image(source.id));
    return copy.id;
  }

  reorder(ids: readonly string[]): Promise<void> {
    return this.commit((state) => {
      const weights = new Map(ids.map((id, index) => [id, index]));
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

  saveExpense(id: string, expense: Expense): Promise<void> {
    return this.edit(id, (asset) => ({ ...asset, expenses: upsert(asset.expenses, expense) }));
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

  deletePermanently(ids: Iterable<string>): Promise<void> {
    const removed = new Set(ids);
    return this.commit((state) => ({ ...state, assets: state.assets.filter((asset) => !removed.has(asset.id)) }));
  }

  /** 启动时调用，清理超过保留期的物品。 */
  async purgeExpiredTrash(): Promise<void> {
    const deadline = new Date(Date.now() - TRASH_RETENTION_DAYS * 86_400_000).toISOString();
    const expired = this.current.assets.filter((asset) => asset.deletedAt !== null && asset.deletedAt < deadline);
    if (expired.length > 0) await this.deletePermanently(expired.map((asset) => asset.id));
  }

  // 分类

  saveCategory(category: Category): Promise<void> {
    return this.commit((state) => {
      const isNew = !state.categories.some((item) => item.id === category.id);
      const saved = isNew ? { ...category, sortOrder: nextSortOrder(state.categories) } : category;
      return { ...state, categories: upsert(state.categories, saved) };
    });
  }

  /** 分类下的物品会变成“未分类”，不会被删除。 */
  deleteCategory(id: string): Promise<void> {
    return this.commit((state) => ({
      ...state,
      settings: state.settings.defaultCategoryID === id ? { ...state.settings, defaultCategoryID: null } : state.settings,
      categories: state.categories.filter((category) => category.id !== id),
      assets: state.assets.map((asset) =>
        asset.categoryID === id ? { ...asset, categoryID: null, updatedAt: now() } : asset,
      ),
    }));
  }

  reorderCategories(ids: readonly string[]): Promise<void> {
    return this.commit((state) => ({
      ...state,
      categories: state.categories
        .map((category) => ({ ...category, sortOrder: ids.indexOf(category.id) }))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    }));
  }

  // 设置、示例与清空

  updateSettings(change: Partial<AppSettings>): Promise<void> {
    return this.commit((state) => ({ ...state, settings: { ...state.settings, ...change } }));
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

  async makeBackup(): Promise<BackupDocument> {
    const { settings, categories, assets, images } = this.current;
    const data = new Map<string, string>();
    for (const [id, name] of images) {
      const url = await this.files.read(name);
      if (url) data.set(id, url.slice(url.indexOf(',') + 1));
    }
    return { exportedAt: now(), settings, categories, assets, images: data };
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
      const firstOrder = nextSortOrder(state.categories);
      const addedCategories = document.categories
        .filter((category) => !knownCategories.has(category.id))
        .map((category, index) => ({ ...category, sortOrder: firstOrder + index }));
      return this.withImages({
        ...state,
        categories: [...state.categories, ...addedCategories],
        assets: [...state.assets.filter((asset) => !written.has(asset.id)), ...incoming],
        images: new Map([...state.images].filter(([id]) => !written.has(id))),
      }, { ...document, assets: incoming });
    });
  }

  // 内部实现

  private edit(id: string, change: (asset: Asset) => Asset): Promise<void> {
    return this.commit((state) => replaceAsset(state, id, (asset) => ({ ...change(asset), updatedAt: now() })));
  }

  private commit(
    change: (state: LibraryState) => LibraryState | Promise<LibraryState>, { keepsPrevious = true } = {},
  ): Promise<void> {
    const task = this.queue.then(async () => {
      const previous = this.current;
      const changed = await change(previous);
      const ids = new Set(changed.assets.map((asset) => asset.id));
      const next = { ...changed, images: new Map([...changed.images].filter(([id]) => ids.has(id))) };
      await saveLibrary(this.files, keepsPrevious ? previous : next, next);
      this.current = next;
      for (const listener of this.listeners) listener();
      await this.removeUnusedImages(keepsPrevious ? [previous, next] : [next]);
    });
    this.queue = task.catch(() => undefined);
    return task;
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

  /** 上一次保存的内容仍可能用于恢复，因此它引用的图片也要保留。清理失败不影响数据，下次保存会重试。 */
  private async removeUnusedImages(states: readonly LibraryState[]): Promise<void> {
    try {
      const used = new Set(states.flatMap((state) => [...state.images.values()]));
      const unused = (await this.files.list()).filter((name) => IMAGE_FILE.test(name) && !used.has(name));
      if (unused.length > 0) await this.files.remove(unused);
    } catch (error) {
      console.warn('Could not remove unused images', error);
    }
  }
}

export function latestUsage(asset: Asset): UsageEntry | undefined {
  return [...asset.usage].sort((a, b) => compareText(b.createdAt, a.createdAt))[0];
}

function replaceAsset(state: LibraryState, id: string, change: (asset: Asset) => Asset): LibraryState {
  if (!state.assets.some((asset) => asset.id === id)) throw new Error('This item no longer exists');
  return { ...state, assets: state.assets.map((asset) => (asset.id === id ? change(asset) : asset)) };
}

function upsert<T extends { readonly id: string }>(items: readonly T[], item: T): T[] {
  return items.some(({ id }) => id === item.id)
    ? items.map((existing) => (existing.id === item.id ? item : existing))
    : [...items, item];
}

function nextSortOrder(categories: readonly Category[]): number {
  return Math.max(-1, ...categories.map((category) => category.sortOrder)) + 1;
}

/** 按 Base64 开头几个字符识别图片格式。 */
function imageType(base64: string): string {
  if (base64.startsWith('iVBOR')) return 'image/png';
  if (base64.startsWith('UklGR')) return 'image/webp';
  return 'image/jpeg';
}
