import { util } from '@kit.ArkTS';
import { fileIo } from '@kit.CoreFileKit';

const VALID_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/;
const TEMPORARY_SUFFIX = '.writing';

/** 在 App 私有目录里读写网页的数据文件。 */
export class LibraryFiles {
  private readonly directory: string;

  constructor(filesDirectory: string) {
    this.directory = `${filesDirectory}/library`;
    if (!fileIo.accessSync(this.directory)) fileIo.mkdirSync(this.directory);
  }

  /** 文件不存在时返回 null。其他读取错误会抛出，不能当作“没有数据”。 */
  async read(name: string): Promise<string | null> {
    const path = this.pathOf(name);
    return await fileIo.access(path) ? fileIo.readText(path) : null;
  }

  /** 先完整写入临时文件再改名，中途断电也不会损坏原文件。 */
  async write(name: string, text: string): Promise<void> {
    const path = this.pathOf(name);
    const temporary = path + TEMPORARY_SUFFIX;
    try {
      await writeText(temporary, text);
      await fileIo.rename(temporary, path);
    } catch (error) {
      // 没写完的文件占着空间，会让更小的保存也失败。
      await fileIo.unlink(temporary).catch(() => {});
      throw error as Error;
    }
  }

  async list(): Promise<string[]> {
    const names = await fileIo.listFile(this.directory);
    return names.filter((name) => !name.endsWith(TEMPORARY_SUFFIX));
  }

  async remove(names: string[]): Promise<void> {
    for (const name of names) {
      const path = this.pathOf(name);
      if (await fileIo.access(path)) await fileIo.unlink(path);
    }
  }

  private pathOf(name: string): string {
    if (!VALID_NAME.test(name)) throw new Error('Invalid file name');
    return `${this.directory}/${name}`;
  }
}

/** 覆盖写入整个文件，并确认已写到存储。 */
export async function writeText(path: string, text: string): Promise<void> {
  const bytes = new util.TextEncoder().encodeInto(text);
  const mode = fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC;
  const file = await fileIo.open(path, mode);
  try {
    const written = await fileIo.write(file.fd, bytes.buffer, { length: bytes.length });
    // 空间不足时可能只写进一部分，系统不会报错。
    if (written < bytes.length) throw new Error('Not enough storage');
    await fileIo.fsync(file.fd);
  } finally {
    await fileIo.close(file);
  }
}
