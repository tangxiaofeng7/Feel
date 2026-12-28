package cn.txf7.feel;

import static cn.txf7.feel.Checks.expect;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.SequenceInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.logging.Level;

/** 检查用户选中的文件怎样交给网页。运行方式与 LibraryFilesTest 相同，参数是一个还不存在的目录。 */
public final class PickedFilesTest {
    /** 比一次读取的缓冲区大得多。 */
    private static final String LONG_TEXT = "备份".repeat(100_000);
    private static final long UNKNOWN_SIZE = -1;
    /** HEIC 照片的开头：长度、"ftyp" 和格式代号。前一种来自 iPhone，后一种来自安卓手机。 */
    private static final List<String> HEIC = List.of("\0\0\0\30ftypheic\0\0\0\0mif1heic", "\0\0\0\30ftypmif1\0\0\0\0mif1heic");

    private final File folder;
    /** 复制先排队，由测试决定什么时候完成，用来模拟网盘下载得慢。 */
    private final List<Runnable> copying = new ArrayList<>();
    private final PickedFiles files;
    private boolean isWaiting;
    /** 代替安卓系统的解码，写到一半时运行，用来模拟出错。 */
    private PickedFiles.Converter halfway = (photo, jpeg) -> { };

    private PickedFilesTest(File folder) {
        this.folder = folder;
        files = new PickedFiles(folder, copying::add, Runnable::run, waiting -> isWaiting = waiting, (photo, jpeg) -> {
            Files.writeString(jpeg.toPath(), "转自 " + Files.readString(photo.toPath()));
            halfway.toJpeg(photo, jpeg);
        });
    }

    public static void main(String[] arguments) throws IOException {
        // 下面会故意出错，不必打印。
        PickedFiles.LOG.setLevel(Level.OFF);
        Path folder = Path.of(arguments[0]);
        new PickedFilesTest(folder.resolve("copy").toFile()).handsOverCompleteCopies();
        new PickedFilesTest(folder.resolve("heic").toFile()).convertsHeicPhotos();
        new PickedFilesTest(folder.resolve("failure").toFile()).reportsUnreadableFiles();
        new PickedFilesTest(folder.resolve("cancel").toFile()).ignoresLateResults();
        new PickedFilesTest(folder.resolve("clear").toFile()).clearsCopies();
        System.out.println("交出选中的文件检查通过");
    }

    private void handsOverCompleteCopies() throws IOException {
        List<File> page = pick(LONG_TEXT, UNKNOWN_SIZE, "svg");
        expect("还没有复制完，网页什么都没有收到", 0, page.size());
        expect("这时要挡住网页，否则用户点保存会漏掉图片", true, isWaiting);

        finishCopying();
        expect("复制完就不再挡住", false, isWaiting);
        File photo = page.get(0);
        expect("来源没有说明大小时，内容也完整", LONG_TEXT, Files.readString(photo.toPath()));
        expect("保留扩展名，网页靠它识别矢量图", true, photo.getName().endsWith(".svg"));

        List<File> next = pick("{}", 2, null);
        finishCopying();
        expect("来源没有说明类型时也能选用", "{}", Files.readString(next.get(0).toPath()));
        expect("再次选择时删掉上一个副本", List.of(next.get(0).getName()), namesInFolder());
        expect("每次选择只回复一次", 1, page.size());
    }

    /** 网页组件不认识 HEIC。iPhone 的原图，以及开启了高效格式的安卓手机，都是这种照片。 */
    private void convertsHeicPhotos() throws IOException {
        for (String heic : HEIC) {
            // 网盘给出的类型不一定准确，所以要看内容。
            for (String extension : new String[] {"heic", "jpg", null}) {
                List<File> page = pick(heic, UNKNOWN_SIZE, extension);
                finishCopying();
                File photo = page.get(0);
                expect("HEIC 照片要先转成 JPEG", "转自 " + heic, Files.readString(photo.toPath()));
                expect("扩展名与内容一致", true, photo.getName().endsWith(".jpg"));
                expect("不留下原来的照片", List.of(photo.getName()), namesInFolder());
            }
        }

        String[] others = {
            "", "ftypheic", "ftypheic\0\0\0\0mif1heic",
            // 网页组件能直接显示 AVIF。
            "\0\0\0\30ftypavif\0\0\0\0mif1avif", "\0\0\0\30ftypmif1\0\0\0\0mif1avif",
        };
        for (String other : others) {
            List<File> page = pick(other, UNKNOWN_SIZE, "jpg");
            finishCopying();
            expect("其他文件原样交给网页", other, Files.readString(page.get(0).toPath()));
        }

        PickedFiles.Opener photo = () -> new PickedFiles.Source(streamOf(HEIC.get(0)), UNKNOWN_SIZE, "heic");
        halfway = (heic, jpeg) -> {
            throw new IOException("照片损坏");
        };
        expectUnreadable("损坏的 HEIC 照片", photo);
        halfway = (heic, jpeg) -> {
            throw new OutOfMemoryError();
        };
        expectUnreadable("内存不够解码的 HEIC 照片", photo);
    }

    /** 交出不存在的文件，网页会照常提示无法打开。交出半个文件的话，照片会缺一块，而且没有提示。 */
    private void reportsUnreadableFiles() {
        InputStream interrupted = new SequenceInputStream(streamOf(LONG_TEXT), new InputStream() {
            @Override
            public int read() throws IOException {
                throw new IOException("网络断开");
            }
        });
        expectUnreadable("中途断开", () -> new PickedFiles.Source(interrupted, UNKNOWN_SIZE, "jpg"));
        expectUnreadable("比来源说明的短", () -> new PickedFiles.Source(streamOf("半张"), 1_000, "jpg"));
        expectUnreadable("打不开", () -> {
            throw new SecurityException("没有权限");
        });
    }

    private void ignoresLateResults() throws IOException {
        files.receive(() -> new PickedFiles.Source(streamOf("上次启动时选的"), UNKNOWN_SIZE, "jpg"));
        expect("App 被系统结束过，没有等待中的选择", false, isWaiting);

        // 放弃第一个，又选了第二个。两次复制谁先完成，结果都一样。
        for (boolean isFirstSlower : new boolean[] {false, true}) {
            List<File> first = pick("第一个", UNKNOWN_SIZE, "jpg");
            files.cancel();
            expect("放弃等待后可以继续操作", false, isWaiting);
            expect("告诉网页没有选", true, first.size() == 1 && first.get(0) == null);

            List<File> second = pick("第二个", UNKNOWN_SIZE, "jpg");
            if (isFirstSlower) Collections.reverse(copying);
            finishCopying();
            expect("迟到的结果不交给第一次", 1, first.size());
            expect("第二次只收到一个", 1, second.size());
            expect("第二次收到的是后选的", "第二个", Files.readString(second.get(0).toPath()));
            expect("迟到的副本要删掉", List.of(second.get(0).getName()), namesInFolder());
        }
    }

    private void clearsCopies() throws IOException {
        // 选图和拍照也会离开 App。相机刚写好的照片不能删。
        files.begin(ignored -> { });
        Files.createDirectories(folder.toPath());
        Files.writeString(folder.toPath().resolve("capture.jpg"), "上一张照片");
        files.clear();
        expect("网页还在等的时候不能清理", List.of("capture.jpg"), namesInFolder());

        List<File> page = pick("照片", UNKNOWN_SIZE, "jpg");
        expect("相机没有写入照片时，不能误用上一张", List.of(), namesInFolder());
        finishCopying();
        expect("网页已经收到", true, page.get(0).exists());
        files.clear();
        expect("离开 App 后不留下副本", List.of(), namesInFolder());
    }

    /** 网页打开选择界面，用户选中一个文件。返回网页收到的结果。 */
    private List<File> pick(String text, long size, String extension) {
        List<File> received = new ArrayList<>();
        files.begin(received::add);
        files.receive(() -> new PickedFiles.Source(streamOf(text), size, extension));
        return received;
    }

    private void expectUnreadable(String label, PickedFiles.Opener opener) {
        List<File> page = new ArrayList<>();
        files.begin(page::add);
        files.receive(opener);
        finishCopying();
        expect(label + "：不能让用户一直等", false, isWaiting);
        expect(label + "：必须告诉网页选了文件", true, page.size() == 1 && page.get(0) != null);
        expect(label + "：网页读不到内容", false, page.get(0).exists());
        expect(label + "：不留下不完整的文件", List.of(), namesInFolder());
    }

    private void finishCopying() {
        List<Runnable> work = List.copyOf(copying);
        copying.clear();
        work.forEach(Runnable::run);
    }

    private List<String> namesInFolder() {
        String[] names = folder.list();
        return names == null ? List.of() : List.of(names);
    }

    private static InputStream streamOf(String text) {
        return new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8));
    }
}
