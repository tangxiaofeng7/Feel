import { type Day, parseDay } from './day.ts';
import { Decimal } from './decimal.ts';

/** 备份内容不符合格式。 */
export class FormatError extends Error {}

const UUID = /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/;

/** 不是合法 UUID 时返回 null。ID 会用作图片文件名的一部分，因此必须严格校验。 */
export function normalizeId(value: unknown): string | null {
  const text = typeof value === 'string' ? value.toUpperCase() : '';
  return UUID.test(text) ? text : null;
}

/** 按类型读取 JSON 对象，字段缺失或类型不符时抛出 FormatError。 */
export class JsonReader {
  private readonly json: Record<string, unknown>;

  constructor(value: unknown) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new FormatError('Expected an object');
    this.json = value as Record<string, unknown>;
  }

  has(key: string): boolean {
    return this.json[key] !== undefined && this.json[key] !== null;
  }

  raw(key: string): unknown {
    return this.json[key];
  }

  text(key: string): string {
    const value = this.json[key];
    return typeof value === 'string' ? value : this.fail(key);
  }

  flag(key: string): boolean {
    const value = this.json[key];
    return typeof value === 'boolean' ? value : this.fail(key);
  }

  int(key: string): number {
    const value = this.json[key];
    return typeof value === 'number' && Number.isSafeInteger(value) ? value : this.fail(key);
  }

  id(key: string): string {
    return normalizeId(this.json[key]) ?? this.fail(key);
  }

  day(key: string): Day {
    return parseDay(this.text(key)) ?? this.fail(key);
  }

  /** 带时区的 ISO 8601 时间，统一换算成毫秒精度的 UTC。 */
  timestamp(key: string): string {
    const text = this.text(key);
    const isComplete = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/.test(text);
    const time = isComplete ? Date.parse(text) : NaN;
    return Number.isNaN(time) ? this.fail(key) : new Date(time).toISOString();
  }

  /** 金额以字符串保存；同时兼容手写的数字。 */
  amount(key: string): Decimal {
    const value = this.json[key];
    if (typeof value !== 'string' && typeof value !== 'number') return this.fail(key);
    return Decimal.parse(String(value)) ?? this.fail(key);
  }

  choice<T extends string>(key: string, values: readonly T[]): T {
    return values.find((value) => value === this.json[key]) ?? this.fail(key);
  }

  list<T>(key: string, read: (item: unknown) => T): T[] {
    const value = this.json[key];
    return Array.isArray(value) ? value.map(read) : this.fail(key);
  }

  /** 字段缺失或为 null 时返回 null，存在时按 read 严格读取。 */
  optional<T>(key: string, read: (key: string) => T): T | null {
    return this.has(key) ? read.call(this, key) : null;
  }

  private fail(key: string): never {
    throw new FormatError(`Invalid or missing "${key}"`);
  }
}
