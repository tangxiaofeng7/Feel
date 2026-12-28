package cn.txf7.feel;

import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** 执行网页发来的操作。协议见 docs/ARCHITECTURE.md。 */
final class HostBridge {
    interface Screen {
        void setAppearance(boolean isDark);
    }

    private final WebView webView;
    private final LibraryFiles files;
    private final ExportedFile exported;
    private final Screen screen;
    /** 单线程，保证读写按网页发出的顺序执行。 */
    private final ExecutorService queue = Executors.newSingleThreadExecutor();

    HostBridge(WebView webView, LibraryFiles files, ExportedFile exported, Screen screen) {
        this.webView = webView;
        this.files = files;
        this.exported = exported;
        this.screen = screen;
    }

    @JavascriptInterface
    public void postMessage(String message) {
        queue.execute(() -> handle(message));
    }

    void close() {
        // 已排队的写入仍会完成。
        queue.shutdown();
    }

    void reply(int id, boolean isSuccess, Object result) {
        String value;
        if (result == null) value = "null";
        else if (result instanceof String) value = JSONObject.quote((String) result);
        else value = result.toString();
        webView.post(() -> webView.evaluateJavascript(
                "window.feelReply(" + id + "," + isSuccess + "," + value + ")", null));
    }

    private void handle(String message) {
        int id = 0;
        try {
            JSONObject request = new JSONObject(message);
            id = request.getInt("id");
            perform(id, request);
        } catch (IOException | JSONException | RuntimeException error) {
            reply(id, false, String.valueOf(error.getMessage()));
        } catch (OutOfMemoryError error) {
            reply(id, false, "Out of memory");
        }
    }

    private void perform(int id, JSONObject request) throws IOException, JSONException {
        switch (request.getString("op")) {
            case "read":
                reply(id, true, files.read(request.getString("name")));
                break;
            case "write":
                files.write(request.getString("name"), request.getString("text"));
                reply(id, true, null);
                break;
            case "list":
                reply(id, true, new JSONArray(files.list()));
                break;
            case "remove":
                JSONArray names = request.getJSONArray("names");
                for (int index = 0; index < names.length(); index++) files.remove(names.getString(index));
                reply(id, true, null);
                break;
            case "appearance":
                boolean isDark = request.getBoolean("isDark");
                webView.post(() -> screen.setAppearance(isDark));
                reply(id, true, null);
                break;
            case "prepare":
                exported.append(request.getString("text"), request.getBoolean("isFirst"));
                reply(id, true, null);
                break;
            case "export":
                String name = request.getString("name");
                String mime = request.getString("mime");
                // 要打开系统界面。用户选好位置，写完之后才回复。
                webView.post(() -> exported.begin(name, mime, (isSuccess, result) -> reply(id, isSuccess, result)));
                break;
            default:
                throw new JSONException("Unknown operation");
        }
    }
}
