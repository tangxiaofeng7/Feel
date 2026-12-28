import { useEffect, useState } from 'preact/hooks';

/** 使用网址的 # 部分导航，系统返回手势和返回键无需额外处理。 */
export const TABS = ['home', 'wishlist', 'statistics', 'settings'] as const;
export type Tab = (typeof TABS)[number];

export interface Route {
  readonly page: string;
  readonly param: string | null;
}

/** 返回 false 表示暂时不能离开当前页面。 */
type LeaveGuard = () => boolean;

let guard: LeaveGuard | null = null;
/** 已确认离开，下一次导航不再询问。 */
let hasConfirmedLeave = false;
let current = parse(location.hash);
const listeners = new Set<() => void>();

window.addEventListener('hashchange', () => {
  const next = parse(location.hash);
  if (next.page === current.page && next.param === current.param) return;
  if (guard && !hasConfirmedLeave && !guard()) {
    // 离开被拦下：把刚才的页面放回去，地址与界面保持一致。
    history.pushState(null, '', toHash(current));
    return;
  }
  guard = null;
  hasConfirmedLeave = false;
  current = next;
  window.scrollTo(0, 0);
  for (const listener of listeners) listener();
});

function parse(hash: string): Route {
  const [page = '', param = null] = hash.replace(/^#\/?/, '').split('/');
  return { page: page || 'home', param };
}

function toHash({ page, param }: Route): string {
  return param === null ? `#/${page}` : `#/${page}/${param}`;
}

export function hrefTo(page: string, param: string | null = null): string {
  return toHash({ page, param });
}

export function navigate(page: string, param: string | null = null): void {
  location.hash = hrefTo(page, param);
}

/** 切换标签页或离开已完成的页面时使用，不留下返回记录。 */
export function replaceRoute(page: string, param: string | null = null): void {
  location.replace(hrefTo(page, param));
}

export function goBack(): void {
  if (history.length > 1) history.back();
  else replaceRoute('home');
}

/** 不经过拦截直接离开。 */
export function leave(go: () => void = goBack): void {
  hasConfirmedLeave = true;
  go();
}

export function useRoute(): Route {
  const [route, setRoute] = useState(current);
  useEffect(() => {
    const update = () => setRoute(current);
    listeners.add(update);
    // 首次渲染到开始监听之间网址可能已经变化。
    update();
    return () => void listeners.delete(update);
  }, []);
  return route;
}

export function useLeaveGuard(check: LeaveGuard): void {
  useEffect(() => {
    guard = check;
    return () => {
      if (guard === check) guard = null;
    };
  });
}
