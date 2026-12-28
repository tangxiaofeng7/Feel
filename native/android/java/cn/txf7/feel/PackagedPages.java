package cn.txf7.feel;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

/** 只提供打包在 App 里的网页文件，其他请求一律拒绝。 */
final class PackagedPages extends WebViewClient {
    /** 只在 App 内部使用的地址，不会发出网络请求。 */
    static final String ORIGIN = "https://feel.invalid";

    private final Context context;
    private final Runnable onPageLost;

    PackagedPages(Context context, Runnable onPageLost) {
        this.context = context;
        this.onPageLost = onPageLost;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (!isPackaged(url)) return missing();
        String name = url.getLastPathSegment() == null ? "index.html" : url.getLastPathSegment();
        try {
            return new WebResourceResponse(mimeType(name), "utf-8", context.getAssets().open("web/" + name));
        } catch (IOException error) {
            return missing();
        }
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (isPackaged(url)) return false;
        if ("https".equals(url.getScheme())) {
            try {
                context.startActivity(new Intent(Intent.ACTION_VIEW, url));
            } catch (ActivityNotFoundException error) {
                Log.w("Feel", "No browser available", error);
            }
        }
        return true;
    }

    /** 系统内存不足时可能结束网页进程。数据都已保存，重新打开页面即可。 */
    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        onPageLost.run();
        return true;
    }

    private static boolean isPackaged(Uri url) {
        return ORIGIN.equals(url.getScheme() + "://" + url.getAuthority());
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private static String mimeType(String name) {
        if (name.endsWith(".html")) return "text/html";
        if (name.endsWith(".js")) return "text/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }
}
