import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import type { HostOperation } from '../../../src/platform/host.ts';

const dist = fileURLToPath(new URL('../../../dist', import.meta.url));
/** 与安卓、鸿蒙外壳相同的地址。 */
export const ORIGIN = 'https://feel.invalid';

type Request = HostOperation & { readonly id: number };

/** 与三个外壳相同的文件名规则，由 test/project/protocol.test.ts 核对。 */
const VALID_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/;

declare global {
  interface Window {
    feelShellReceive: (message: string) => Promise<void>;
  }
}

/**
 * 模拟手机外壳：提供打包好的网页，并按 docs/ARCHITECTURE.md 的协议读写文件。
 * 文件保存在测试进程里，刷新网页后仍在。可以暂停或制造失败，重现很慢或出错的设备。
 */
export class Shell {
  readonly files = new Map<string, string>();
  /** parts 是网页分几次发来的内容，text 是接起来的完整文件。 */
  readonly exports: { readonly name: string; readonly mime: string; readonly parts: readonly string[]; readonly text: string }[] = [];
  /** 网页要读的文件名，按发来的顺序，包括还没有处理的。 */
  readonly reads: string[] = [];
  isDark: boolean | null = null;
  /** 返回错误说明时，这次操作失败。 */
  failure: (request: HostOperation) => string | null = () => null;

  private readonly page: Page;
  private prepared: readonly string[] = [];
  /** 与真实外壳一样逐个执行。 */
  private queue: Promise<void> = Promise.resolve();
  private gate: Promise<void> = Promise.resolve();
  private open: () => void = () => undefined;

  constructor(page: Page) {
    this.page = page;
  }

  /** 在打开网页之前调用。 */
  async install(): Promise<void> {
    const { page } = this;
    await page.route(`${ORIGIN}/*`, (route) => {
      const name = new URL(route.request().url()).pathname.slice(1);
      return route.fulfill({ path: join(dist, name || 'index.html') });
    });
    await page.exposeFunction('feelShellReceive', (message: string) => {
      const request = JSON.parse(message) as Request;
      if (request.op === 'read') this.reads.push(request.name);
      this.queue = this.queue.then(() => this.gate).then(() => this.answer(request));
    });
    await page.addInitScript(() => {
      window.feelHost = { postMessage: (message) => void window.feelShellReceive(message) };
    });
  }

  /** 从现在起不再处理任何操作，直到 resume()。 */
  pause(): void {
    this.gate = new Promise((resolve) => {
      this.open = resolve;
    });
  }

  /** 继续处理，并等已收到的操作全部完成。 */
  async resume(): Promise<void> {
    this.open();
    await this.settled();
  }

  async settled(): Promise<void> {
    let seen: Promise<void>;
    do {
      seen = this.queue;
      await seen;
      // 网页收到回复后可能马上发来下一个操作。与网页往返一次，确保它已经到达。
      await this.page.evaluate(() => undefined);
    } while (seen !== this.queue);
  }

  private async answer(request: Request): Promise<void> {
    const names = 'names' in request ? request.names : 'name' in request ? [request.name] : [];
    const problem = names.every((name) => VALID_NAME.test(name)) ? this.failure(request) : 'Invalid file name';
    const result = problem ?? this.perform(request);
    await this.page.evaluate(
      ([id, isSuccess, value]) => window.feelReply?.(id, isSuccess, value),
      [request.id, problem === null, result] as const,
    ).catch((error: unknown) => {
      // 网页已经刷新或关闭，或者测试已经结束，没有谁在等这个回复。
      if (!/context was destroyed|has been closed|Target closed|Test ended/.test(String(error))) throw error;
    });
  }

  private perform(request: HostOperation): string | string[] | boolean | null {
    switch (request.op) {
      case 'read':
        return this.files.get(request.name) ?? null;
      case 'write':
        this.files.set(request.name, request.text);
        return null;
      case 'list':
        return [...this.files.keys()];
      case 'remove':
        for (const name of request.names) this.files.delete(name);
        return null;
      case 'prepare':
        this.prepared = request.isFirst ? [request.text] : [...this.prepared, request.text];
        return null;
      case 'export':
        this.exports.push({ name: request.name, mime: request.mime, parts: this.prepared, text: this.prepared.join('') });
        this.prepared = [];
        return true;
      case 'appearance':
        this.isDark = request.isDark;
        return null;
    }
  }
}
