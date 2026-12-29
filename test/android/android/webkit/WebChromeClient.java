package android.webkit;

import android.net.Uri;

/** 代替安卓系统的同名类，让 FileInputs 可以在电脑上运行。 */
public class WebChromeClient {
    /** 网页里的文件选择框要什么。 */
    public abstract static class FileChooserParams {
        public abstract String[] getAcceptTypes();

        public abstract boolean isCaptureEnabled();
    }

    public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams parameters) {
        return false;
    }
}
