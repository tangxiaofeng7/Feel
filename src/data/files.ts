/** 文本文件读写。手机外壳和浏览器各有一个实现，业务代码只依赖这个接口。 */
export interface FileStore {
  /** 文件不存在时返回 null；读取失败时抛错，绝不能把失败当成“没有数据”。 */
  read(name: string): Promise<string | null>;
  /** 整体替换。必须是原子的：要么写完，要么保持旧内容。 */
  write(name: string, text: string): Promise<void>;
  list(): Promise<string[]>;
  remove(names: readonly string[]): Promise<void>;
}

/** 测试和无法持久化的环境使用。 */
export class MemoryFileStore implements FileStore {
  readonly files = new Map<string, string>();

  async read(name: string): Promise<string | null> {
    return this.files.get(name) ?? null;
  }

  async write(name: string, text: string): Promise<void> {
    this.files.set(name, text);
  }

  async list(): Promise<string[]> {
    return [...this.files.keys()];
  }

  async remove(names: readonly string[]): Promise<void> {
    for (const name of names) this.files.delete(name);
  }
}

/** 其他标签页保存过数据，本页的内容已经过时。 */
export class ChangedElsewhereError extends Error {}

/** 记录保存次数的键。含有文件名不允许的字符，不会与文件重名。 */
const REVISION = '#revision';

/** 浏览器版使用的 IndexedDB 实现，每次修改是一个事务。 */
export class BrowserFileStore implements FileStore {
  private readonly database: Promise<IDBDatabase>;
  /** 本页所知的保存次数。数据库里的数字不同，说明其他标签页保存过。 */
  private revision = 0;

  constructor() {
    this.database = openDatabase().then(async (database) => {
      this.revision = (await resultOf<number | undefined>(filesIn(database).get(REVISION))) ?? 0;
      return database;
    });
  }

  async read(name: string): Promise<string | null> {
    const files = filesIn(await this.database);
    const [value, revision] = await Promise.all([
      resultOf<unknown>(files.get(name)), resultOf<number | undefined>(files.get(REVISION)),
    ]);
    if (typeof value === 'string') return value;
    // 其他标签页保存时会清理不再使用的图片，不能当作从来没有。
    if ((revision ?? 0) !== this.revision) throw new ChangedElsewhereError();
    if (value !== undefined) throw new Error(`${name} is not a text file`);
    return null;
  }

  write(name: string, text: string): Promise<void> {
    return this.change((files) => void files.put(text, name));
  }

  async list(): Promise<string[]> {
    const keys = await resultOf(filesIn(await this.database).getAllKeys());
    return keys.map(String).filter((name) => name !== REVISION);
  }

  remove(names: readonly string[]): Promise<void> {
    return this.change((files) => {
      for (const name of names) files.delete(name);
    });
  }

  /** 核对和修改在同一个事务里，两个标签页同时保存时只有一个会成功。 */
  private async change(action: (files: IDBObjectStore) => void): Promise<void> {
    const files = filesIn(await this.database, 'readwrite');
    const { transaction } = files;
    const saved = files.get(REVISION);
    let isStale = false;
    saved.onsuccess = () => {
      isStale = (saved.result ?? 0) !== this.revision;
      if (isStale) {
        transaction.abort();
        return;
      }
      files.put(this.revision + 1, REVISION);
      action(files);
    };
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(isStale ? new ChangedElsewhereError() : transaction.error);
    });
    this.revision += 1;
  }
}

function openDatabase(): Promise<IDBDatabase> {
  const request = indexedDB.open('feel', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('files');
  return resultOf(request);
}

function filesIn(database: IDBDatabase, mode: IDBTransactionMode = 'readonly'): IDBObjectStore {
  return database.transaction('files', mode).objectStore('files');
}

function resultOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
