package cn.txf7.feel;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;

import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** 显示网页界面，并提供网页做不到的能力：选图、拍照、保存文件、返回键。 */
public final class MainActivity extends Activity implements HostBridge.Screen {
    private static final int PICK_FILE = 1;
    private static final int TAKE_PHOTO = 2;
    private static final int SAVE_FILE = 3;
    /** 系统字号为标准大小时，网页里 1rem 对应的像素数。 */
    private static final int BASE_FONT_SIZE = 16;

    private FrameLayout container;
    private WebView webView;
    private HostBridge bridge;
    private PickedFiles pickedFiles;
    private ValueCallback<Uri[]> fileRequest;
    private PendingExport pendingExport;

    private static final class PendingExport {
        final int id;
        final String text;

        PendingExport(int id, String text) {
            this.id = id;
            this.text = text;
        }
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        CaptureProvider.photoFile(this).delete();
        pickedFiles = new PickedFiles(new File(getCacheDir(), "picked"));
        pickedFiles.clear();
        container = new FrameLayout(this);
        container.setOnApplyWindowInsetsListener((view, insets) -> avoidSystemBars(insets));
        setContentView(container);
        setAppearance(true);
        openPage();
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
        bridge = new HostBridge(webView, new LibraryFiles(new File(getFilesDir(), "library")), this);
        webView.addJavascriptInterface(bridge, "feelHost");
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        container.addView(webView);
        webView.loadUrl(PackagedPages.ORIGIN + "/index.html");
    }

    private void closePage() {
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
        finishFileRequest(null);
        fileRequest = callback;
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
        if (!open(picker, PICK_FILE)) finishFileRequest(null);
    }

    @Override
    public void exportFile(int id, String name, String mime, String text) {
        if (pendingExport != null) {
            bridge.reply(id, false, "Another export is in progress");
            return;
        }
        pendingExport = new PendingExport(id, text);
        Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime)
                .putExtra(Intent.EXTRA_TITLE, name);
        if (!open(save, SAVE_FILE)) {
            pendingExport = null;
            bridge.reply(id, false, "No app can save files");
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri chosen = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == PICK_FILE) receivePickedFile(chosen);
        if (request == TAKE_PHOTO) finishFileRequest(result == RESULT_OK ? CaptureProvider.PHOTO : null);
        if (request == SAVE_FILE) finishExport(chosen);
    }

    private boolean open(Intent intent, int request) {
        try {
            startActivityForResult(intent, request);
            return true;
        } catch (ActivityNotFoundException | SecurityException error) {
            return false;
        }
    }

    /** 在后台复制，网盘里的文件可能要下载一会儿。 */
    private void receivePickedFile(Uri source) {
        ValueCallback<Uri[]> request = fileRequest;
        if (request == null || source == null) {
            finishFileRequest(null);
            return;
        }
        new Thread(() -> {
            Uri file = copyOf(source);
            runOnUiThread(() -> {
                // 复制期间用户可能又打开了一次选图界面，迟到的结果不能交给新的那次。
                if (fileRequest == request) finishFileRequest(file);
            });
        }).start();
    }

    /** 复制不了时返回原来的地址，由网页提示无法读取。 */
    private Uri copyOf(Uri source) {
        try {
            ContentResolver resolver = getContentResolver();
            String extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(resolver.getType(source));
            return Uri.fromFile(pickedFiles.copy(resolver.openInputStream(source), extension));
        } catch (IOException | RuntimeException error) {
            Log.w("Feel", "Could not copy the chosen file", error);
            return source;
        }
    }

    private void finishFileRequest(Uri file) {
        if (fileRequest == null) return;
        fileRequest.onReceiveValue(file == null ? null : new Uri[] {file});
        fileRequest = null;
    }

    private void finishExport(Uri destination) {
        PendingExport export = pendingExport;
        pendingExport = null;
        // App 在保存界面打开期间被系统结束时，没有等待中的导出。
        if (export == null) return;
        if (destination == null) {
            bridge.reply(export.id, true, false);
            return;
        }
        HostBridge target = bridge;
        new Thread(() -> {
            // "wt"：覆盖已有文件时先清空，避免留下旧内容的尾部。
            try (OutputStream output = getContentResolver().openOutputStream(destination, "wt")) {
                output.write(export.text.getBytes(StandardCharsets.UTF_8));
                target.reply(export.id, true, true);
            } catch (IOException | RuntimeException error) {
                target.reply(export.id, false, String.valueOf(error.getMessage()));
            }
        }).start();
    }

    // endregion
}
