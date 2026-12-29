package cn.txf7.feel;

import static cn.txf7.feel.Checks.expect;

import android.webkit.WebSettings;

import java.util.Map;
import java.util.TreeMap;

/** 检查网页组件的设置。运行方式与 LibraryFilesTest 相同，不使用参数。 */
public final class PageSettingsTest {
    private PageSettingsTest() {
    }

    public static void main(String[] arguments) {
        WebSettings settings = new WebSettings(2);
        PageSettings.apply(settings, 2);
        expect("字号放大到两倍时，只放大 1rem，不让网页组件再放大文字", settingsWith(32), settings.values);

        PageSettings.apply(settings, 0.85f);
        expect("使用期间改小字号，马上跟着变", settingsWith(14), settings.values);
        System.out.println("网页设置检查通过");
    }

    private static Map<String, Object> settingsWith(int fontSize) {
        return new TreeMap<>(Map.of(
                "textZoom", 100, "defaultFontSize", fontSize,
                "javaScript", true, "fileAccess", false, "contentAccess", false, "geolocation", false));
    }
}
