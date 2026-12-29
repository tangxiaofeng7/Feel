import { h, render, type ContainerNode } from 'preact';

/**
 * 在没有浏览器的环境里运行 hook，返回每次渲染得到的结果。
 * 组件不输出任何元素，因此只需要一个空的容器，不需要模拟 DOM。
 */
export function runHook<T>(hook: () => T): { readonly results: readonly T[]; readonly stop: () => void } {
  const results: T[] = [];
  const container = { childNodes: [], firstChild: null, namespaceURI: 'http://www.w3.org/1999/xhtml' } as unknown as ContainerNode;
  const Probe = () => {
    results.push(hook());
    return null;
  };
  render(h(Probe, null), container);
  return { results, stop: () => render(null, container) };
}

/** 等待 Preact 完成已经安排的渲染，它使用微任务。 */
export const rendered = () => new Promise<void>((resolve) => setImmediate(resolve));

interface HistoryEntry {
  readonly hash: string;
  readonly state: unknown;
  readonly scrollRestoration: ScrollRestoration;
}

/** 与 Safari 一致：新打开的页面不沿用上一页的 scrollRestoration。Chrome 会沿用。 */
const newEntry = (hash: string): HistoryEntry => ({ hash, state: null, scrollRestoration: 'auto' });

/** 只实现 src/app/router.ts 用到的部分：网址的 # 部分、历史记录、hashchange 事件和当前的滚动位置。 */
export class FakeBrowser extends EventTarget {
  scrollY = 0;
  private entries: HistoryEntry[];
  private index: number;

  /** visited：打开 App 之前，这个标签页访问过多少个别的网页。 */
  constructor(hash = '', visited = 0) {
    super();
    this.entries = [...Array.from({ length: visited }, () => '别的网页'), hash].map(newEntry);
    this.index = visited;
  }

  readonly location = Object.defineProperties({} as { hash: string; replace: (hash: string) => void }, {
    hash: { get: () => this.entry.hash, set: (hash: string) => this.push(hash) },
    replace: { value: (hash: string) => this.replace(hash) },
  });

  // 与浏览器一致：pushState 和 replaceState 不触发 hashchange，后退和前进要等一会儿才生效。
  readonly history = Object.defineProperties({} as Omit<History, 'go'>, {
    length: { get: () => this.entries.length },
    state: { get: () => this.entry.state },
    scrollRestoration: {
      get: () => this.entry.scrollRestoration,
      set: (scrollRestoration: ScrollRestoration) => (this.entry = { ...this.entry, scrollRestoration }),
    },
    back: { value: () => setImmediate(() => this.moveTo(this.index - 1)) },
    forward: { value: () => setImmediate(() => this.moveTo(this.index + 1)) },
    pushState: { value: (state: unknown, _title: string, hash: string) => this.append({ ...this.entry, hash, state }) },
    replaceState: { value: (state: unknown) => (this.entry = { ...this.entry, state }) },
  });

  private get entry(): HistoryEntry {
    return this.entries[this.index]!;
  }

  private set entry(entry: HistoryEntry) {
    this.entries[this.index] = entry;
  }

  private push(hash: string): void {
    if (hash === this.entry.hash) return;
    this.append(newEntry(hash));
    this.announce();
  }

  private replace(hash: string): void {
    const isChanged = hash !== this.entry.hash;
    this.entry = newEntry(hash);
    if (isChanged) this.announce();
  }

  private append(entry: HistoryEntry): void {
    this.entries = [...this.entries.slice(0, this.index + 1), entry];
    this.index += 1;
  }

  private moveTo(index: number): void {
    const next = this.entries[index];
    if (!next) return;
    const isChanged = next.hash !== this.entry.hash;
    this.index = index;
    if (isChanged) this.announce();
  }

  private announce(): void {
    setImmediate(() => this.dispatchEvent(new Event('hashchange')));
  }
}
