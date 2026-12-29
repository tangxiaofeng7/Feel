package android.webkit;

import java.util.Map;
import java.util.TreeMap;

/** 代替安卓系统的同名类，让 PageSettings 可以在电脑上运行。只记下最后的设置。 */
public final class WebSettings {
    public final Map<String, Object> values = new TreeMap<>();

    /** 真正的 WebView 创建时就会按系统字号放大文字。 */
    public WebSettings(float fontScale) {
        setTextZoom(Math.round(100 * fontScale));
    }

    public void setTextZoom(int percent) {
        values.put("textZoom", percent);
    }

    public void setDefaultFontSize(int pixels) {
        values.put("defaultFontSize", pixels);
    }

    public void setJavaScriptEnabled(boolean isEnabled) {
        values.put("javaScript", isEnabled);
    }

    public void setAllowFileAccess(boolean isAllowed) {
        values.put("fileAccess", isAllowed);
    }

    public void setAllowContentAccess(boolean isAllowed) {
        values.put("contentAccess", isAllowed);
    }

    public void setGeolocationEnabled(boolean isEnabled) {
        values.put("geolocation", isEnabled);
    }
}
