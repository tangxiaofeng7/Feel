import { common } from '@kit.AbilityKit';
import { webview } from '@kit.ArkWeb';
import { window } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { HostBridge } from '../host/HostBridge';
import { pickDocument, pickImage, takePhoto } from '../host/Pickers';

/** 只在 App 内部使用的地址，不会发出网络请求。 */
const ORIGIN = 'https://feel.invalid/';
// 与 src/styles.css 的 --background 一致。
const DARK_BACKGROUND = '#0D0E10';
const LIGHT_BACKGROUND = '#F3F4EF';

/** 显示网页界面，并提供网页做不到的能力：选图、拍照、保存文件、返回键。 */
@Entry
@Component
struct Index {
  @State private isDark: boolean = true;
  private readonly controller: webview.WebviewController = new webview.WebviewController();
  private readonly context: common.UIAbilityContext =
    this.getUIContext().getHostContext() as common.UIAbilityContext;
  private readonly bridge: HostBridge =
    new HostBridge(this.controller, this.context, (isDark: boolean) => this.setAppearance(isDark));

  aboutToAppear(): void {
    this.setAppearance(true);
  }

  build() {
    Column() {
      Web({ src: `${ORIGIN}index.html`, controller: this.controller })
        .width('100%')
        .height('100%')
        .backgroundColor(this.isDark ? DARK_BACKGROUND : LIGHT_BACKGROUND)
        .darkMode(WebDarkMode.Auto)
        .fileAccess(false)
        .geolocationAccess(false)
        .zoomAccess(false)
        .keyboardAvoidMode(WebKeyboardAvoidMode.RESIZE_CONTENT)
        .javaScriptProxy({
          object: this.bridge,
          name: 'feelHost',
          methodList: ['postMessage'],
          controller: this.controller
        })
        .onInterceptRequest((event) => this.respond(event.request.getRequestUrl()))
        .onLoadIntercept((event) => this.handleLink(event.data.getRequestUrl()))
        .onShowFileSelector((event) => {
          this.chooseFile(event.fileSelector, event.result);
          return true;
        })
        // 系统内存不足时可能结束网页进程。数据都已保存，重新打开页面即可。
        .onRenderExited(() => this.controller.loadUrl(`${ORIGIN}index.html`))
    }
    .backgroundColor(this.isDark ? DARK_BACKGROUND : LIGHT_BACKGROUND)
  }

  /** 先交给网页关闭弹出面板，再返回上一页，最后退到后台。 */
  onBackPress(): boolean {
    this.controller.runJavaScript('window.feelBack()').then((handled) => {
      if (handled === 'true') return;
      if (this.controller.accessBackward()) this.controller.backward();
      else this.context.moveAbilityToBackground();
    });
    return true;
  }

  /** 只提供打包在 App 里的网页文件，其他请求一律拒绝。 */
  private respond(url: string): WebResourceResponse {
    const response = new WebResourceResponse();
    const name = url.substring(ORIGIN.length).split(/[?#]/)[0];
    const mime = mimeType(name);
    if (!url.startsWith(ORIGIN) || mime === null) {
      response.setResponseCode(404);
      response.setReasonMessage('Not Found');
      response.setResponseData('');
      return response;
    }
    response.setResponseCode(200);
    response.setReasonMessage('OK');
    response.setResponseEncoding('utf-8');
    response.setResponseMimeType(mime);
    response.setResponseData($rawfile(`web/${name}`));
    return response;
  }

  /** 外部链接交给系统浏览器。返回 true 表示网页自身不再加载。 */
  private handleLink(url: string): boolean {
    if (url.startsWith(ORIGIN)) return false;
    if (url.startsWith('https://')) {
      this.context.openLink(url).catch((error: Error) => logFailure('open the link', error));
    }
    return true;
  }

  private async chooseFile(request: FileSelectorParam, result: FileSelectorResult): Promise<void> {
    const wantsImage = request.getAcceptType().some((type) => type.startsWith('image/') || type === '.jpg');
    let chosen: string[] = [];
    try {
      if (request.isCapture()) chosen = await takePhoto(this.context);
      else chosen = wantsImage ? await pickImage() : await pickDocument(this.context);
    } catch (error) {
      logFailure('choose a file', error as Error);
    }
    // 必须回复，否则网页不会再打开选择器。
    result.handleFileList(chosen);
  }

  private setAppearance(isDark: boolean): void {
    this.isDark = isDark;
    const background = isDark ? DARK_BACKGROUND : LIGHT_BACKGROUND;
    const content = isDark ? '#FFFFFF' : '#000000';
    window.getLastWindow(this.context).then((current) => current.setWindowSystemBarProperties({
      statusBarColor: background,
      statusBarContentColor: content,
      navigationBarColor: background,
      navigationBarContentColor: content
    })).catch((error: Error) => logFailure('set the status bar', error));
  }
}

function mimeType(name: string): string | null {
  if (name.endsWith('.html')) return 'text/html';
  if (name.endsWith('.js')) return 'text/javascript';
  if (name.endsWith('.css')) return 'text/css';
  if (name.endsWith('.png')) return 'image/png';
  return null;
}

function logFailure(action: string, error: Error): void {
  hilog.error(0, 'Feel', 'Could not %{public}s: %{public}s', action, error.message);
}
