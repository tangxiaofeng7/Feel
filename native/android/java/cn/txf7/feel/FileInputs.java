package cn.txf7.feel;

import android.net.Uri;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

import java.io.File;
import java.util.function.Consumer;

/**
 * 网页里的文件选择框。外壳只能交出 App 自己的文件，不能交出其他 App 给的地址：
 * 网页组件会把不提供大小的文件当作不存在，网盘里的文件往往就是这样。
 */
final class FileInputs extends WebChromeClient {
    interface Chooser {
        /** 让用户选择，再把文件交给 page，null 表示没有选。 */
        void chooseFile(boolean wantsImage, boolean wantsCamera, Consumer<File> page);
    }

    private final Chooser chooser;

    FileInputs(Chooser chooser) {
        this.chooser = chooser;
    }

    @Override
    public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams parameters) {
        String[] types = parameters.getAcceptTypes();
        boolean wantsImage = types.length > 0 && types[0].startsWith("image/");
        chooser.chooseFile(wantsImage, parameters.isCaptureEnabled(),
                file -> callback.onReceiveValue(file == null ? null : new Uri[] {Uri.fromFile(file)}));
        return true;
    }
}
