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

/** 只实现 src/app/router.ts 用到的部分：网址的 # 部分、历史记录和 hashchange 事件。 */
export class FakeBrowser extends EventTarget {
  private entries: { readonly hash: string; readonly state: unknown }[];
  private index: number;

  /** visited：打开 App 之前，这个标签页访问过多少个别的网页。 */
  constructor(hash = '', visited = 0) {
    super();
    this.entries = [...Array.from({ length: visited }, () => ({ hash: '别的网页', state: null })), { hash, state: null }];
    this.index = visited;
  }

  readonly location = Object.defineProperties({} as { hash: string; replace: (hash: string) => void }, {
    hash: { get: () => this.entries[this.index]!.hash, set: (hash: string) => this.push(hash) },
    replace: { value: (hash: string) => this.replace(hash) },
  });

  // 与浏览器一致：pushState 和 replaceState 不触发 hashchange，后退要等一会儿才生效。
  readonly history = Object.defineProperties({} as Pick<History, 'length' | 'state' | 'back' | 'pushState' | 'replaceState'>, {
    length: { get: () => this.entries.length },
    state: { get: () => this.entries[this.index]!.state },
    back: { value: () => setImmediate(() => this.index > 0 && this.moveTo(this.index - 1)) },
    pushState: { value: (state: unknown, _title: string, hash: string) => this.append(hash, state) },
    replaceState: { value: (state: unknown) => (this.entries[this.index] = { hash: this.location.hash, state }) },
  });

  scrollTo(): void {
    // 滚动位置不影响导航。
  }

  private push(hash: string): void {
    if (hash === this.location.hash) return;
    this.append(hash, null);
    this.announce();
  }

  private replace(hash: string): void {
    const isChanged = hash !== this.location.hash;
    this.entries[this.index] = { hash, state: null };
    if (isChanged) this.announce();
  }

  private append(hash: string, state: unknown): void {
    this.entries = [...this.entries.slice(0, this.index + 1), { hash, state }];
    this.index += 1;
  }

  private moveTo(index: number): void {
    const isChanged = this.entries[index]!.hash !== this.location.hash;
    this.index = index;
    if (isChanged) this.announce();
  }

  private announce(): void {
    setImmediate(() => this.dispatchEvent(new Event('hashchange')));
  }
}
