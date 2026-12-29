import { useLayoutEffect, useMemo } from 'preact/hooks';
import { useStore, type Store } from './store.ts';

/** 使用网址的 # 部分导航，系统返回手势和返回键无需额外处理。 */
export const TABS = ['home', 'wishlist', 'statistics', 'settings'] as const;
export type Tab = (typeof TABS)[number];

interface Address {
  readonly page: string;
  readonly param: string | null;
}

export interface Route extends Address {
  /** 刚显示时的滚动位置。 */
  readonly top: number;
}

/** 返回 false 表示暂时不能离开当前页面。 */
type LeaveGuard = () => boolean;

/** 存放在每条历史记录里，刷新后仍在。 */
interface Entry {
  /** 在它之前，App 自己打开过多少个页面。不包括同一个标签页里访问过的别的网页。 */
  readonly depth: number;
}

let guard: LeaveGuard | null = null;
/** 已确认离开，下一次导航不再询问。 */
let hasConfirmedLeave = false;
let current: Route = { ...parse(location.hash), top: 0 };
let depth = (history.state as Entry | null)?.depth ?? 0;
/** 各层页面离开时的滚动位置，下标是 depth。 */
const tops: number[] = [];
const listeners = new Set<() => void>();
markEntry();

window.addEventListener('hashchange', () => {
  const next = parse(location.hash);
  const isSamePage = next.page === current.page && next.param === current.param;
  if (!isSamePage && guard && !hasConfirmedLeave && !guard()) {
    // 离开被拦下：把刚才的页面放回去，地址与界面保持一致。
    history.pushState({ depth } satisfies Entry, '', toHash(current));
    return;
  }
  const previous = depth;
  tops[previous] = window.scrollY;
  // 新打开的页面还没有标记；后退、前进和替换到达的页面已经有了。
  const entry = history.state as Entry | null;
  depth = entry?.depth ?? depth + 1;
  markEntry();
  if (isSamePage) return;
  guard = null;
  hasConfirmedLeave = false;
  // 后退和前进时回到离开前的位置，其他情况从顶部开始。
  const isRevisit = entry !== null && depth !== previous;
  current = { ...next, top: isRevisit ? tops[depth] ?? 0 : 0 };
  for (const listener of listeners) listener();
});

function markEntry(): void {
  history.replaceState({ depth } satisfies Entry, '');
  // 滚动位置由 App 恢复。浏览器会在换成上一页的内容之前恢复，那时页面不够长，只能停在顶部附近。
  // 每个页面都要设置：Safari 新打开的页面不会沿用上一页的。
  history.scrollRestoration = 'manual';
}

function parse(hash: string): Address {
  const [page = '', param = null] = hash.replace(/^#\/?/, '').split('/');
  return { page: page || 'home', param };
}

function toHash({ page, param }: Address): string {
  return param === null ? `#/${page}` : `#/${page}/${param}`;
}

export function hrefTo(page: string, param: string | null = null): string {
  return toHash({ page, param });
}

function navigate(page: string, param: string | null = null): void {
  location.hash = hrefTo(page, param);
}

/** 切换标签页或离开已完成的页面时使用，不留下返回记录。 */
function replaceRoute(page: string, param: string | null = null): void {
  location.replace(hrefTo(page, param));
  markEntry();
}

/** 返回上一页。直接打开网址时 App 里没有上一页，改为前往 fallback。 */
function goBack(fallback = 'home'): void {
  if (depth > 0) history.back();
  else replaceRoute(fallback);
}

/** 不经过拦截直接返回上一页。startsAtTop 表示上一页从顶部开始，不回到离开前的位置。 */
function leave(fallback?: string, { startsAtTop = false } = {}): void {
  hasConfirmedLeave = true;
  if (startsAtTop) tops.length = 0;
  goBack(fallback);
}

const router: Store<Route> = {
  get state() {
    return current;
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

export function useRoute(): Route {
  return useStore(router);
}

/**
 * 离开当前页面的几种方式，只在仍停留在这一页时生效。
 * 有的跳转要等保存完成，那时用户可能已经自己去了别处，不能再把他带走。
 */
export function useNavigation() {
  const route = useRoute();
  return useMemo(() => {
    const ifStillHere = <Args extends unknown[]>(go: (...args: Args) => void) => (...args: Args) => {
      if (current === route) go(...args);
    };
    return {
      navigate: ifStillHere(navigate),
      replaceRoute: ifStillHere(replaceRoute),
      goBack: ifStillHere(goBack),
      leave: ifStillHere(leave),
    };
  }, [route]);
}

/** 每次渲染后立即换成最新的 check，离开时看到的就是用户刚输入的内容。 */
export function useLeaveGuard(check: LeaveGuard): void {
  useLayoutEffect(() => {
    guard = check;
    return () => {
      if (guard === check) guard = null;
    };
  });
}
