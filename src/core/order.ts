/** 上移为 -1，下移为 1。 */
export type Step = -1 | 1;

/** 把一项移动一位。已经在边上或找不到时，顺序不变。 */
export function moved<T>(items: readonly T[], isItem: (item: T) => boolean, step: Step): T[] {
  const from = items.findIndex(isItem);
  const to = from + step;
  const item = items[from];
  const neighbor = items[to];
  if (item === undefined || neighbor === undefined) return [...items];
  return items.map((current, index) => (index === from ? neighbor : index === to ? item : current));
}
