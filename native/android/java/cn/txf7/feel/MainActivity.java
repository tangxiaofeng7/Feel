package cn.txf7.feel;

import android.app.Activity;
import android.app.Dialog;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.AssetFileDescriptor;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.Executor;

/** 显示网页界面，并提供网页做不到的能力：选图、拍照、保存文件、返回键。 */
public final class MainActivity extends Activity implements HostBridge.Screen, ExportedFile.Screen {
    private static final int PICK_FILE = 1;
    private static final int TAKE_PHOTO = 2;
    private static final int SAVE_FILE = 3;
    /** 系统字号为标准大小时，网页里 1rem 对应的像素数。 */
    private static final int BASE_FONT_SIZE = 16;
    /** 多数文件一瞬间就复制完，等这么多毫秒再显示进度，避免闪烁。 */
    private static final int WAITING_DELAY = 300;

    private FrameLayout container;
    private WebView webView;
    private HostBridge bridge;
    private PickedFiles pickedFiles;
    private Dialog waiting;
    private ExportedFile exported;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Executor background = work -> new Thread(work).start();
        pickedFiles = new PickedFiles(CaptureProvider.directory(this),
                background, this::runOnUiThread, this::setWaiting, HeicPhotos::toJpeg);
        pickedFiles.clear();
        // 0.2.0 把拍下的照片留在这里。
        new File(getCacheDir(), "capture.jpg").delete();
        exported = new ExportedFile(new File(getFilesDir(), "export"), state != null, background, this);
        container = new FrameLayout(this);
        container.setOnApplyWindowInsetsListener((view, insets) -> avoidSystemBars(insets));
        setContentView(container);
        setAppearance(true);
        openPage();
    }

    @Override
    protected void onResume() {
        super.onResume();
        exported.setInFront(true);
    }

    @Override
    protected void onPause() {
        exported.setInFront(false);
        super.onPause();
    }

    @Override
    protected void onStop() {
        super.onStop();
        pickedFiles.clear();
    }

    @Override
    protected void onDestroy() {
        closePage();
        super.onDestroy();
    }

    @Override
    public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        followFontScale(configuration);
    }

    /** 先交给网页关闭弹出面板，再返回上一页，最后退到后台。 */
    @Override
    public void onBackPressed() {
        webView.evaluateJavascript("window.feelBack ? window.feelBack() : false", handled -> {
            if ("true".equals(handled)) return;
            if (webView.canGoBack()) webView.goBack();
            else moveTaskToBack(true);
        });
    }

    // region 网页

    private void openPage() {
        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        followFontScale(getResources().getConfiguration());
        webView.setBackgroundColor(0);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setWebViewClient(new PackagedPages(this, () -> {
            closePage();
            openPage();
        }));
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams parameters) {
                chooseFile(callback, parameters);
                return true;
            }
        });
        bridge = new HostBridge(webView, new LibraryFiles(new File(getFilesDir(), "library")), exported, this);
        webView.addJavascriptInterface(bridge, "feelHost");
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        container.addView(webView);
        webView.loadUrl(PackagedPages.ORIGIN + "/index.html");
    }

    private void closePage() {
        pickedFiles.cancel();
        exported.forgetPage();
        bridge.close();
        container.removeView(webView);
        webView.destroy();
    }

    // endregion
    // region 外观

    /**
     * 让网页的 rem 跟随系统字号，和 iPhone 一样。WebView 默认在样式算完之后再放大文字，
     * 间距不变，样式里防止文字超出屏幕的上限也会失效。
     */
    private void followFontScale(Configuration configuration) {
        WebSettings settings = webView.getSettings();
        settings.setTextZoom(100);
        settings.setDefaultFontSize(Math.round(BASE_FONT_SIZE * configuration.fontScale));
    }

    private WindowInsets avoidSystemBars(WindowInsets insets) {
        if (Build.VERSION.SDK_INT >= 30) {
            Insets edges = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            container.setPadding(edges.left, edges.top, edges.right, edges.bottom);
            return WindowInsets.CONSUMED;
        }
        container.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
        return insets.consumeSystemWindowInsets();
    }

    @Override
    public void setAppearance(boolean isDark) {
        container.setBackgroundColor(getColor(isDark ? R.color.background_dark : R.color.background_light));
        if (Build.VERSION.SDK_INT >= 30) {
            int lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(isDark ? 0 : lightBars, lightBars);
        } else {
            int layout = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
            int lightBars = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            getWindow().getDecorView().setSystemUiVisibility(isDark ? layout : layout | lightBars);
        }
    }

    // endregion
    // region 选图、拍照与保存

    private void chooseFile(ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams parameters) {
        pickedFiles.begin(file -> callback.onReceiveValue(file == null ? null : new Uri[] {Uri.fromFile(file)}));
        String[] types = parameters.getAcceptTypes();
        boolean wantsImage = types.length > 0 && types[0].startsWith("image/");
        if (parameters.isCaptureEnabled()) {
            Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                    .putExtra(MediaStore.EXTRA_OUTPUT, CaptureProvider.PHOTO)
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (open(camera, TAKE_PHOTO)) return;
        }
        // 备份文件不限定类型：不少文件管理器不认识 .json，会把它显示为不可选。
        Intent picker = new Intent(Intent.ACTION_GET_CONTENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(wantsImage ? "image/*" : "*/*");
        if (!open(picker, PICK_FILE)) pickedFiles.cancel();
    }

    @Override
    public boolean chooseLocation(String name, String mime) {
        return open(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime)
                .putExtra(Intent.EXTRA_TITLE, name), SAVE_FILE);
    }

    @Override
    public void showFailure(String reason) {
        runOnUiThread(() -> Toast.makeText(this, getString(R.string.export_failed, reason), Toast.LENGTH_LONG).show());
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri chosen = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == PICK_FILE) receiveFile(chosen);
        if (request == TAKE_PHOTO) receiveFile(result == RESULT_OK ? CaptureProvider.PHOTO : null);
        if (request == SAVE_FILE) exported.receive(chosen == null ? null : new ChosenDocument(chosen));
    }

    private boolean open(Intent intent, int request) {
        try {
            startActivityForResult(intent, request);
            return true;
        } catch (ActivityNotFoundException | SecurityException error) {
            return false;
        }
    }

    private void receiveFile(Uri chosen) {
        if (chosen == null) {
            pickedFiles.cancel();
            return;
        }
        ContentResolver resolver = getContentResolver();
        pickedFiles.receive(() -> {
            String extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(resolver.getType(chosen));
            AssetFileDescriptor file = resolver.openAssetFileDescriptor(chosen, "r");
            return new PickedFiles.Source(file.createInputStream(), file.getLength(), extension);
        });
    }

    /** 用对话框挡住网页，按返回键放弃等待。立即挡住，稍后才显示。 */
    private void setWaiting(boolean isWaiting) {
        if (waiting != null) waiting.dismiss();
        waiting = null;
        if (!isWaiting) return;
        waiting = new Dialog(this, R.style.Waiting);
        waiting.setContentView(new ProgressBar(waiting.getContext()));
        waiting.setCanceledOnTouchOutside(false);
        waiting.setOnCancelListener(dialog -> pickedFiles.cancel());
        Window window = waiting.getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        View content = window.getDecorView();
        content.setAlpha(0);
        content.postDelayed(() -> {
            content.setAlpha(1);
            window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        }, WAITING_DELAY);
        waiting.show();
    }

    private final class ChosenDocument implements ExportedFile.Destination {
        private final Uri uri;

        ChosenDocument(Uri uri) {
            this.uri = uri;
        }

        @Override
        public OutputStream open() throws IOException {
            // "wt"：覆盖已有文件时先清空，避免留下旧内容的尾部。
            OutputStream output = getContentResolver().openOutputStream(uri, "wt");
            if (output == null) throw new IOException("Could not open the chosen file");
            return output;
        }

        @Override
        public void delete() throws IOException {
            DocumentsContract.deleteDocument(getContentResolver(), uri);
        }
    }

    // endregion
}
