import { BackupError, validate } from '../core/backup.ts';
import { PRESET_CATEGORIES, readAsset, readCategory, type Asset, type Category } from '../core/models.ts';
import { JsonReader } from '../core/reader.ts';
import { DEFAULT_SETTINGS, readSettings, type AppSettings } from '../core/settings.ts';
import type { FileStore } from './files.ts';

/** 全部数据。图片单独存成文件，这里只记录文件名。 */
export interface LibraryState {
  readonly settings: AppSettings;
  readonly categories: readonly Category[];
  readonly assets: readonly Asset[];
  /** 物品 ID → 图片文件名。 */
  readonly images: ReadonlyMap<string, string>;
}

export const LIBRARY_FILE = 'library.json';
export const PREVIOUS_FILE = 'library.previous.json';
export const DAMAGED_FILE = 'library.damaged.json';
const FORMAT_NAME = 'feel.library';
const VERSION = 1;

export class NewerLibraryError extends Error {}

export function emptyLibrary(): LibraryState {
  return { settings: DEFAULT_SETTINGS, categories: PRESET_CATEGORIES, assets: [], images: new Map() };
}

export function encodeLibrary(state: LibraryState): string {
  return JSON.stringify({ format: FORMAT_NAME, version: VERSION, ...state, images: Object.fromEntries(state.images) });
}

export function decodeLibrary(text: string): LibraryState {
  const reader = new JsonReader(JSON.parse(text));
  if (reader.text('format') !== FORMAT_NAME) throw new BackupError('unreadable');
  if (reader.int('version') > VERSION) throw new NewerLibraryError();
  const assets = reader.list('assets', readAsset);
  const names = new JsonReader(reader.raw('images'));
  const images = new Map<string, string>();
  for (const { id } of assets) if (names.has(id)) images.set(id, names.text(id));
  const state: LibraryState = {
    settings: readSettings(reader.raw('settings')),
    categories: reader.list('categories', readCategory),
    assets,
    images,
  };
  validate(state);
  return dropDanglingReferences(state);
}

/** 去掉指向已不存在的物品和分类的引用，例如刚删除的物品的图片。 */
export function dropDanglingReferences(state: LibraryState): LibraryState {
  const { settings: { defaultCategoryID }, categories, images } = state;
  const assetIDs = new Set(state.assets.map((asset) => asset.id));
  const isKnown = defaultCategoryID === null || categories.some((category) => category.id === defaultCategoryID);
  return {
    ...state,
    settings: isKnown ? state.settings : { ...state.settings, defaultCategoryID: null },
    images: new Map([...images].filter(([id]) => assetIDs.has(id))),
  };
}

export interface LoadedLibrary {
  readonly state: LibraryState;
  /** 主文件损坏，已改用上一次保存的内容。 */
  readonly wasRecovered: boolean;
}

/**
 * 读取数据。主文件损坏时退回上一次保存的内容，并保留损坏的文件；
 * 两份都无法读取时抛错，绝不用空数据覆盖。
 */
export async function loadLibrary(files: FileStore): Promise<LoadedLibrary> {
  const text = await files.read(LIBRARY_FILE);
  const previous = await files.read(PREVIOUS_FILE);
  if (text === null && previous === null) return { state: emptyLibrary(), wasRecovered: false };
  if (text === null) return { state: decodeLibrary(previous!), wasRecovered: true };
  try {
    return { state: decodeLibrary(text), wasRecovered: false };
  } catch (error) {
    if (error instanceof NewerLibraryError || previous === null) throw error;
    const state = decodeLibrary(previous);
    await files.write(DAMAGED_FILE, text);
    return { state, wasRecovered: true };
  }
}

/** 先留存上一次的内容，再替换主文件。 */
export async function saveLibrary(files: FileStore, previous: LibraryState, next: LibraryState): Promise<void> {
  const text = encodeLibrary(next);
  // 写入之前先读一遍。读不回来的内容一旦写入，下次就打不开了，宁可让这次操作失败。
  decodeLibrary(text);
  await files.write(PREVIOUS_FILE, encodeLibrary(previous));
  await files.write(LIBRARY_FILE, text);
}
