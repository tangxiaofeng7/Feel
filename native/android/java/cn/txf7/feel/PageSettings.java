package cn.txf7.feel;

import android.webkit.WebSettings;

/** 网页组件的设置。 */
final class PageSettings {
    /** 系统字号为标准大小时，网页里 1rem 对应的像素数。 */
    private static final int BASE_FONT_SIZE = 16;

    private PageSettings() {
    }

    /** 打开网页时，以及系统字号改变后调用。 */
    static void apply(WebSettings settings, float fontScale) {
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        // 让网页的 rem 跟随系统字号，和 iPhone 一样。WebView 默认在样式算完之后再放大文字，
        // 间距不变，样式里防止文字超出屏幕的上限也会失效。
        settings.setTextZoom(100);
        settings.setDefaultFontSize(Math.round(BASE_FONT_SIZE * fontScale));
    }
}
