import { BrowserFileStore, type FileStore } from '../data/files.ts';

/**
 * 与手机外壳通信。三个平台的外壳都实现同一组操作（见 docs/ARCHITECTURE.md）：
 * 网页把 JSON 文本发给外壳，外壳用 window.feelReply(id, ok, result) 回复。
 */
export type HostOperation =
  | { readonly op: 'read'; readonly name: string }
  | { readonly op: 'write'; readonly name: string; readonly text: string }
  | { readonly op: 'list' }
  | { readonly op: 'remove'; readonly names: readonly string[] }
  /** 打开系统的分享或保存界面。用户取消时返回 false。 */
  | { readonly op: 'export'; readonly name: string; readonly mime: string; readonly text: string }
  /** 让状态栏文字颜色与当前主题一致。 */
  | { readonly op: 'appearance'; readonly isDark: boolean };

interface PostTarget {
  postMessage(message: string): void;
}

declare global {
  interface Window {
    /** 安卓和鸿蒙外壳注入。 */
    feelHost?: PostTarget;
    /** 苹果外壳注入。 */
    webkit?: { readonly messageHandlers?: { readonly feelHost?: PostTarget } };
    feelReply?: (id: number, ok: boolean, result: unknown) => void;
    /** 外壳收到系统返回键时先调用。返回 true 表示已处理（关闭了弹出面板）。 */
    feelBack?: () => boolean;
  }
}

const target: PostTarget | undefined = window.webkit?.messageHandlers?.feelHost ?? window.feelHost;
const pending = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
let lastID = 0;

window.feelReply = (id, ok, result) => {
  const request = pending.get(id);
  pending.delete(id);
  if (ok) request?.resolve(result as never);
  else request?.reject(new Error(String(result)));
};

window.feelBack = () => {
  const dialogs = document.querySelectorAll('dialog[open]');
  const top = dialogs[dialogs.length - 1];
  top?.dispatchEvent(new Event('cancel', { cancelable: true }));
  return top !== undefined;
};

export const isInsideApp = target !== undefined;

function send<T>(operation: HostOperation): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    lastID += 1;
    pending.set(lastID, { resolve, reject });
    target!.postMessage(JSON.stringify({ id: lastID, ...operation }));
  });
}

class HostFileStore implements FileStore {
  read(name: string): Promise<string | null> {
    return send({ op: 'read', name });
  }
  write(name: string, text: string): Promise<void> {
    return send({ op: 'write', name, text });
  }
  list(): Promise<string[]> {
    return send({ op: 'list' });
  }
  remove(names: readonly string[]): Promise<void> {
    return send({ op: 'remove', names });
  }
}

export function openFileStore(): FileStore {
  return isInsideApp ? new HostFileStore() : new BrowserFileStore();
}

/** 手机上打开分享或保存界面，浏览器里直接下载。返回 false 表示用户取消。 */
export async function exportFile(name: string, mime: string, text: string): Promise<boolean> {
  if (isInsideApp) return send<boolean>({ op: 'export', name, mime, text });
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

export function reportAppearance(isDark: boolean): void {
  if (isInsideApp) send({ op: 'appearance', isDark }).catch(() => undefined);
}
