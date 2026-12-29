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
  /** 存下要导出的一段内容，接在前一段后面。isFirst 表示重新开始。 */
  | { readonly op: 'prepare'; readonly text: string; readonly isFirst: boolean }
  /** 打开系统的分享或保存界面，导出刚才存下的内容。用户取消时返回 false。 */
  | { readonly op: 'export'; readonly name: string; readonly mime: string }
  /** 让状态栏文字颜色与当前主题一致。 */
  | { readonly op: 'appearance'; readonly isDark: boolean };

/** 每种操作的结果。 */
interface HostResults {
  readonly read: string | null;
  readonly write: null;
  readonly list: string[];
  readonly remove: null;
  readonly prepare: null;
  readonly export: boolean;
  readonly appearance: null;
}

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
/**
 * 最近一次操作的编号，从随机数开始。手机内存不足时会结束网页再重新打开，之后还可能收到上一个页面的回复，
 * 例如用户这时才关闭分享面板。如果每次都从 1 开始，它会被当成新页面某个操作的结果。
 * 安卓外壳用 32 位整数保存编号，所以从十亿以内开始，留出继续增加的余地。
 */
let lastID = Math.floor(Math.random() * 1_000_000_000);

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

function send<Operation extends HostOperation>(operation: Operation): Promise<HostResults[Operation['op']]> {
  return new Promise((resolve, reject) => {
    lastID += 1;
    pending.set(lastID, { resolve, reject });
    target!.postMessage(JSON.stringify({ id: lastID, ...operation }));
  });
}

class HostFileStore implements FileStore {
  read(name: string): Promise<string | null> {
    return send({ op: 'read', name });
  }
  async write(name: string, text: string): Promise<void> {
    await send({ op: 'write', name, text });
  }
  list(): Promise<string[]> {
    return send({ op: 'list' });
  }
  async remove(names: readonly string[]): Promise<void> {
    await send({ op: 'remove', names });
  }
}

export function openFileStore(): FileStore {
  return isInsideApp ? new HostFileStore() : new BrowserFileStore();
}

/** 最近一次导出的编号。 */
let lastExport = 0;
/**
 * 完整的表情符号，或者单独的半个。半个不是有效的文字：苹果的 JSON 解析器遇到它会拒绝整条消息，外壳就不知道该回复哪个操作。
 * 不用 /\p{Surrogate}/gu 只找半个的：苹果的正则引擎会出错，iOS 15 把完整表情的后一半也算进去，较新的版本又会漏掉一些。
 */
const WHOLE_OR_HALF = /[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g;

/**
 * 手机上打开分享或保存界面，浏览器里直接下载。返回 false 表示用户取消，或者又开始了另一次导出。
 * 内容分段给出，一次只处理一段：图片多时整份有几百 MB，手机放不进一条消息。
 */
export async function exportFile(
  name: string, mime: string, parts: readonly string[] | AsyncIterable<string>,
): Promise<boolean> {
  lastExport += 1;
  const id = lastExport;
  const received: string[] = [];
  let isFirst = true;
  for await (const part of parts) {
    // 用户离开页面再回来，可能又导出一次。两次的内容不能混在一起，以后一次为准。
    if (id !== lastExport) return false;
    const text = part.replace(WHOLE_OR_HALF, (found) => (found.length === 2 ? found : '\ufffd'));
    if (isInsideApp) await send({ op: 'prepare', text, isFirst });
    else received.push(text);
    isFirst = false;
  }
  if (id !== lastExport) return false;
  if (isInsideApp) return send({ op: 'export', name, mime });
  download(name, new Blob(received, { type: mime }));
  return true;
}

function download(name: string, content: Blob): void {
  const url = URL.createObjectURL(content);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function reportAppearance(isDark: boolean): void {
  if (isInsideApp) send({ op: 'appearance', isDark }).catch(() => undefined);
}
