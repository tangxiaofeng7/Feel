import { common } from '@kit.AbilityKit';
import { webview } from '@kit.ArkWeb';
import { encode, LibraryFiles } from './LibraryFiles';
import { saveDocument } from './Pickers';

interface HostRequest {
  id: number;
  op: string;
  name?: string;
  names?: string[];
  text?: string;
  isFirst?: boolean;
  isDark?: boolean;
}

type HostResult = string | string[] | boolean | null;

/** 执行网页发来的操作。协议见 docs/ARCHITECTURE.md。 */
export class HostBridge {
  private readonly controller: webview.WebviewController;
  private readonly context: common.UIAbilityContext;
  private readonly files: LibraryFiles;
  private readonly setAppearance: (isDark: boolean) => void;
  /** 前一个文件操作。依次执行，保证读写按网页发出的顺序完成。 */
  private last: Promise<void> = Promise.resolve();
  /** 网页分几次发来的、要导出的内容。 */
  private exported: Uint8Array[] = [];

  constructor(controller: webview.WebviewController, context: common.UIAbilityContext,
    setAppearance: (isDark: boolean) => void) {
    this.controller = controller;
    this.context = context;
    this.files = new LibraryFiles(context.filesDir);
    this.setAppearance = setAppearance;
  }

  /** 由网页调用。 */
  postMessage(message: string): void {
    const request = JSON.parse(message) as HostRequest;
    const answered = this.last.then(() => this.answer(request));
    // 导出要等用户选择位置，不能挡住后面的保存。
    if (request.op !== 'export') this.last = answered;
  }

  private async answer(request: HostRequest): Promise<void> {
    try {
      this.reply(request.id, true, await this.perform(request));
    } catch (error) {
      this.reply(request.id, false, (error as Error).message);
    }
  }

  private async perform(request: HostRequest): Promise<HostResult> {
    const name = request.name ?? '';
    const text = request.text ?? '';
    switch (request.op) {
      case 'read':
        return this.files.read(name);
      case 'write':
        await this.files.write(name, text);
        return null;
      case 'list':
        return this.files.list();
      case 'remove':
        await this.files.remove(request.names ?? []);
        return null;
      case 'prepare':
        if (request.isFirst === true) this.exported = [];
        this.exported.push(encode(text));
        return null;
      case 'export':
        return this.export(name);
      case 'appearance':
        this.setAppearance(request.isDark === true);
        return null;
      default:
        throw new Error('Unknown operation');
    }
  }

  private async export(name: string): Promise<boolean> {
    const parts = this.exported;
    this.exported = [];
    if (parts.length === 0) throw new Error('Nothing to export');
    return saveDocument(this.context, name, parts);
  }

  private reply(id: number, isSuccess: boolean, result: HostResult): void {
    this.controller.runJavaScript(`window.feelReply(${id},${isSuccess},${JSON.stringify(result)})`);
  }
}
