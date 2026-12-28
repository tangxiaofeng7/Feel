package cn.txf7.feel;

import static cn.txf7.feel.Checks.expect;
import static cn.txf7.feel.Checks.expectFailure;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.SequenceInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/** 检查用户选中的文件怎样复制。运行方式与 LibraryFilesTest 相同，参数是一个还不存在的目录。 */
public final class PickedFilesTest {
    /** 比一次读取的缓冲区大得多。 */
    private static final String LONG_TEXT = "备份".repeat(100_000);

    public static void main(String[] arguments) throws IOException {
        Path folder = Path.of(arguments[0]);
        PickedFiles files = new PickedFiles(folder.toFile());
        files.clear();

        File photo = files.copy(streamOf(LONG_TEXT), "svg");
        expect("内容完整", LONG_TEXT, Files.readString(photo.toPath()));
        expect("保留扩展名，网页靠它识别矢量图", true, photo.getName().endsWith(".svg"));

        File backup = files.copy(streamOf("{}"), null);
        expect("来源没有说明类型时也能复制", "{}", Files.readString(backup.toPath()));
        expect("选了新文件就删掉上一个", List.of(backup.getName()), List.of(folder.toFile().list()));

        // 网盘下载到一半断网。交出半个文件的话，照片会缺一块，备份会提示已损坏。
        expectFailure("中途断开必须报错", () -> files.copy(interrupted(), "jpg"));
        expect("不留下不完整的文件", List.of(), List.of(folder.toFile().list()));

        // 上一个文件还在慢慢下载时又选了一个，两次复制不能写进同一个文件。
        File[] second = new File[1];
        File first = files.copy(new SequenceInputStream(streamOf("第一个"), new InputStream() {
            @Override
            public int read() throws IOException {
                if (second[0] == null) second[0] = files.copy(streamOf("第二个"), "jpg");
                return -1;
            }
        }), "jpg");
        expect("两次复制互不影响", "第二个", Files.readString(second[0].toPath()));
        expect("两次复制使用不同的文件", false, first.equals(second[0]));

        files.clear();
        expect("清理后不留下文件", List.of(), List.of(folder.toFile().list()));
        System.out.println("复制选中的文件检查通过");
    }

    private static InputStream streamOf(String text) {
        return new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8));
    }

    private static InputStream interrupted() {
        return new SequenceInputStream(streamOf(LONG_TEXT), new InputStream() {
            @Override
            public int read() throws IOException {
                throw new IOException("网络断开");
            }
        });
    }
}
