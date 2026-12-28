/**
 * 不带时间和时区的“日历日”，直接用 `yyyy-MM-dd` 字符串表示，可以按字符串比较先后。
 *
 * 购入、退役、卖出日期都是用户心中的某一天，而不是某个瞬间。
 * 只保存年月日可以避免用户跨时区旅行后日期漂移一天。
 */
export type Day = string & { readonly __brand: 'Day' };

const MIN_NUMBER = -719162; // 0001-01-01
const MAX_NUMBER = 2932896; // 9999-12-31
const MS_PER_DAY = 86_400_000;

/** 日期不存在（例如 2023-02-29）或格式不对时返回 null。 */
export function parseDay(text: string): Day | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match || match[1] === '0000') return null;
  // 换算成天数再换回来，不存在的日期会变成另一天。
  return dayFromNumber(utcMs(text as Day) / MS_PER_DAY) === text ? (text as Day) : null;
}

/** 某个瞬间在设备当前时区里的日期。 */
export function dayOf(date: Date): Day {
  return format(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function today(): Day {
  return dayOf(new Date());
}

/** 距 1970-01-01 的天数。全程使用 UTC，不受夏令时影响。 */
export function dayNumber(day: Day): number {
  return Math.round(utcMs(day) / MS_PER_DAY);
}

/** 超出 0001–9999 年时夹到边界。 */
export function dayFromNumber(number: number): Day {
  const date = new Date(Math.min(Math.max(number, MIN_NUMBER), MAX_NUMBER) * MS_PER_DAY);
  return format(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function addDays(day: Day, days: number): Day {
  return dayFromNumber(dayNumber(day) + days);
}

/** 从 start 到 end 的天数，end 更早时为负。 */
export function daysBetween(start: Day, end: Day): number {
  return dayNumber(end) - dayNumber(start);
}

export function isSameMonth(a: Day, b: Day): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

export function earliest(a: Day, b: Day): Day {
  return a <= b ? a : b;
}

export function latest(a: Day, b: Day): Day {
  return a >= b ? a : b;
}

function utcMs(day: Day): number {
  // Date.UTC 会把 0–99 年当成 1900 年代，因此用 setUTCFullYear。
  return new Date(0).setUTCFullYear(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
}

function format(year: number, month: number, day: number): Day {
  const pad = (value: number, width: number) => String(value).padStart(width, '0');
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}` as Day;
}
