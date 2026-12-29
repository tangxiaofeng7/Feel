package cn.txf7.feel;

import static cn.txf7.feel.Checks.expect;

import android.net.Uri;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.Consumer;

/** 检查网页里的文件选择框。运行方式与 LibraryFilesTest 相同，不使用参数。 */
public final class FileInputsTest {
    /** 网页每次收到的内容。 */
    private final List<String> received = new ArrayList<>();
    private String request;
    /** 类型是 File：其他 App 给的地址不是文件，交不出去。 */
    private Consumer<File> page;

    private final FileInputs inputs = new FileInputs((wantsImage, wantsCamera, receiver) -> {
        request = (wantsImage ? "图片" : "任意文件") + (wantsCamera ? "，先打开相机" : "");
        page = receiver;
    });

    private FileInputsTest() {
    }

    public static void main(String[] arguments) {
        FileInputsTest test = new FileInputsTest();
        expect("从相册选图", "图片", test.open("image/*", false));
        expect("拍照", "图片，先打开相机", test.open("image/*", true));
        expect("选择备份", "任意文件", test.open(".json", false));
        expect("没有说明要什么", "任意文件", test.open("", false));
        expect("用户还没有选", List.of(), test.received);

        File copy = new File("picked", "photo.jpg");
        test.page.accept(copy);
        test.page.accept(null);
        expect("交出 App 自己的文件；没有选时交出 null，网页才能再次打开选择框",
                List.of("[file://" + copy.getPath() + "]", "null"), test.received);
        System.out.println("文件选择框检查通过");
    }

    private String open(String acceptType, boolean isCapture) {
        boolean isHandled = inputs.onShowFileChooser(new WebView(),
                (Uri[] files) -> received.add(Arrays.toString(files)), new WebChromeClient.FileChooserParams() {
            @Override
            public String[] getAcceptTypes() {
                return new String[] {acceptType};
            }

            @Override
            public boolean isCaptureEnabled() {
                return isCapture;
            }
        });
        expect("由外壳负责打开选择界面", true, isHandled);
        return request;
    }
}
