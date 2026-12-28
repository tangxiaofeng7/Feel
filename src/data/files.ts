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

/** 浏览器预览使用的 IndexedDB 实现，单次写入是一个事务。 */
export class BrowserFileStore implements FileStore {
  private readonly database: Promise<IDBDatabase>;

  constructor() {
    this.database = new Promise((resolve, reject) => {
      const request = indexedDB.open('feel', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('files');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async read(name: string): Promise<string | null> {
    const value: unknown = await this.run('readonly', (files) => files.get(name));
    return typeof value === 'string' ? value : null;
  }

  async write(name: string, text: string): Promise<void> {
    await this.run('readwrite', (files) => files.put(text, name));
  }

  async list(): Promise<string[]> {
    return (await this.run('readonly', (files) => files.getAllKeys())).map(String);
  }

  async remove(names: readonly string[]): Promise<void> {
    for (const name of names) await this.run('readwrite', (files) => files.delete(name));
  }

  private async run<T>(mode: IDBTransactionMode, action: (files: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const database = await this.database;
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('files', mode);
      const request = action(transaction.objectStore('files'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  }
}
