package cn.txf7.feel;

import static cn.txf7.feel.Checks.expect;
import static cn.txf7.feel.Checks.expectFailure;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/** 检查导出的内容怎样存下、怎样写到用户选好的位置。运行方式与 LibraryFilesTest 相同，参数是一个还不存在的目录。 */
public final class ExportedFileTest {
    private static final String FULL_TEXT = "第一段🎧第二段";
    private static final String NO_SPACE = "No space left on device";
    /** 一张图片的大小，以及图片的数量。总共比测试能用的内存多，见 tools/android.mjs。 */
    private static final int PHOTO_SIZE = 1_000_000;
    private static final int PHOTO_COUNT = 100;

    private final File file;
    private final Phone phone = new Phone();
    private ExportedFile exported;

    private ExportedFileTest(Path folder) throws IOException {
        Files.createDirectories(folder);
        file = folder.resolve("export").toFile();
        startApp(false);
    }

    public static void main(String[] arguments) throws IOException {
        Path folder = Path.of(arguments[0]);
        new ExportedFileTest(folder.resolve("copy")).joinsParts();
        new ExportedFileTest(folder.resolve("large")).exportsMoreThanFitsInMemory();
        new ExportedFileTest(folder.resolve("cancel")).canBeCancelled();
        new ExportedFileTest(folder.resolve("restart")).finishesWithoutPage();
        new ExportedFileTest(folder.resolve("away")).waitsUntilUserReturns();
        new ExportedFileTest(folder.resolve("failure")).leavesNoIncompleteBackup();
        new ExportedFileTest(folder.resolve("missing")).neverExportsMissingContent();
        new ExportedFileTest(folder.resolve("busy")).rejectsOverlappingExports();
        new ExportedFileTest(folder.resolve("recreated")).keepsContentWhileWriting();
        System.out.println("导出文件检查通过");
    }

    private void joinsParts() throws IOException {
        exported.append("上一次没有导出完的内容", true);
        List<String> page = export();
        expect("让用户选择位置", List.of("a.json application/json"), phone.opened);
        expect("用户还没有选好，网页要继续等", List.of(), page);
        Destination destination = new Destination();
        exported.receive(destination);
        expect("各段依次接成一个文件，不混入上一次的内容", FULL_TEXT, destination.text());
        expect("写完就关闭，否则最后一部分可能没有保存", true, destination.isClosed);
        expect("告诉网页已经存好", List.of("true true"), page);
        expect("导出完不留下副本", false, file.exists());

        exported.append("准备到一半", true);
        startApp(false);
        expect("重新打开 App 时，不留下没有导出完的内容", false, file.exists());
    }

    private void exportsMoreThanFitsInMemory() throws IOException {
        long total = (long) PHOTO_SIZE * PHOTO_COUNT;
        expect("内存要比导出的内容小，这项检查才有意义", true, Runtime.getRuntime().maxMemory() < total);
        String photo = "A".repeat(PHOTO_SIZE);
        for (int index = 0; index < PHOTO_COUNT; index++) exported.append(photo, index == 0);
        List<String> page = begin();
        CountingDestination destination = new CountingDestination();
        exported.receive(destination);
        expect("图片很多时也能全部写完", total, destination.size);
        expect("告诉网页已经存好", List.of("true true"), page);
    }

    private void canBeCancelled() throws IOException {
        List<String> page = export();
        exported.receive(null);
        expect("告诉网页用户取消了", List.of("true false"), page);
        expect("取消后也不留下副本", false, file.exists());

        phone.canSave = false;
        List<String> next = export();
        expect("没有 App 能选择位置时，不能让网页一直等", List.of("false No app can save files"), next);
        expect("这时也不留下副本", false, file.exists());
        phone.canSave = true;
        expectExportWorks();
    }

    /** 用户选好时，系统已经在那里建了一个空文件。不写完的话，用户会以为有了一份备份。 */
    private void finishesWithoutPage() throws IOException {
        export();
        // 用户选择期间，系统为了节省内存结束了 App。选好之后系统重新打开 App，交来用户选的位置。
        startApp(true);
        Destination afterRestart = new Destination();
        exported.receive(afterRestart);
        expect("选择期间 App 被结束，重新打开后仍要写完", FULL_TEXT, afterRestart.text());

        List<String> page = export();
        // 系统也可能只结束网页，App 会重新打开它。
        exported.forgetPage();
        Destination afterReload = new Destination();
        exported.receive(afterReload);
        expect("选择期间网页被结束，仍要写完", FULL_TEXT, afterReload.text());
        expect("不回复已经关闭的网页", List.of(), page);
        expect("没有出错就不打扰用户", List.of(), phone.failures);

        export();
        exported.forgetPage();
        Destination full = new Destination();
        full.problem = "write";
        exported.receive(full);
        expect("没有网页可以提示时，由外壳告诉用户没有存好", List.of(NO_SPACE), phone.failures);
        expectExportWorks();
    }

    /** 内容多时要准备好几秒，用户可能去了别的 App。系统会拦下这时打开的界面，用户回来后什么也看不到。 */
    private void waitsUntilUserReturns() throws IOException {
        exported.setInFront(false);
        List<String> page = export();
        expect("用户不在时不能打开选择界面", List.of(), phone.opened);
        exported.setInFront(true);
        expect("用户回来后再打开", 1, phone.opened.size());
        // 打开选择界面时，Feel 会离开屏幕。
        exported.setInFront(false);
        exported.setInFront(true);
        expect("只打开一次", 1, phone.opened.size());
        Destination destination = new Destination();
        exported.receive(destination);
        expect("内容完整", FULL_TEXT, destination.text());
        expect("告诉网页已经存好", List.of("true true"), page);

        exported.setInFront(false);
        phone.canSave = false;
        List<String> next = export();
        exported.setInFront(true);
        expect("回来后打不开，也要告诉网页", List.of("false No app can save files"), next);
    }

    private void leavesNoIncompleteBackup() throws IOException {
        for (String problem : new String[] {"write", "close"}) {
            List<String> page = export();
            Destination destination = new Destination();
            destination.problem = problem;
            exported.receive(destination);
            expect("没有写完时要报错：" + problem, List.of("false " + NO_SPACE), page);
            expect("不留下不完整的备份：" + problem, true, destination.isDeleted);
            expect("不留下副本：" + problem, false, file.exists());
        }
        List<String> page = export();
        Destination unavailable = new Destination();
        unavailable.problem = "open";
        exported.receive(unavailable);
        expect("打不开时要报错", List.of("false " + NO_SPACE), page);
        expect("打不开时没有动过原有的文件，不能删除", false, unavailable.isDeleted);

        List<String> next = export();
        Destination undeletable = new Destination();
        undeletable.problem = "write";
        undeletable.canDelete = false;
        exported.receive(undeletable);
        expect("删除失败时，仍要说明最初的原因", List.of("false " + NO_SPACE), next);
        expectExportWorks();
    }

    private void neverExportsMissingContent() throws IOException {
        expect("没有内容时要告诉网页", List.of("false Nothing to export"), begin());
        expect("也不能让用户选择位置", List.of(), phone.opened);
        expectFailure("前面的内容不在了，不能只写后面的", () -> exported.append("第二段", false));
        // 同名的目录无法写入，用来代表各种写入错误，例如空间不足。
        Files.createDirectory(file.toPath());
        expectFailure("存不下时要报错", () -> exported.append("第二段", false));
        expect("删掉没写完的内容，否则占着空间，之后的保存也会失败", false, file.exists());

        Destination destination = new Destination();
        exported.receive(destination);
        expect("没有内容可写时要报错", List.of("Nothing to export"), phone.failures);
        expect("这时不能打开用户选的文件，打开就会清空它", false, destination.isOpened);
        expect("也不能删除它", false, destination.isDeleted);
    }

    private void rejectsOverlappingExports() throws IOException {
        List<String> page = export();
        expectFailure("用户正在选择位置，不能换掉要保存的内容", () -> exported.append("另一次", true));
        expect("要告诉网页", List.of("false Another export is in progress"), begin());
        expect("不能再打开一次选择界面", 1, phone.opened.size());
        Destination destination = new Destination();
        destination.whileWriting = () ->
                expectFailure("正在写的内容不能改动", () -> exported.append("另一次", true));
        exported.receive(destination);
        expect("写出的内容完整", FULL_TEXT, destination.text());
        expect("第一次仍会收到结果", List.of("true true"), page);

        export();
        startApp(true);
        Destination afterRestart = new Destination();
        afterRestart.whileWriting = destination.whileWriting;
        exported.receive(afterRestart);
        expect("App 重新打开后也一样", FULL_TEXT, afterRestart.text());
        expectExportWorks();
    }

    /** 系统可能只重新创建界面，不结束 App。旧界面这时还在写，新界面里又导出了一次。 */
    private void keepsContentWhileWriting() throws IOException {
        // 比一次读取的缓冲区大得多。
        String text = "备份".repeat(100_000);
        exported.append(text, true);
        begin();
        Destination destination = new Destination();
        destination.whileWriting = () -> {
            destination.whileWriting = () -> { };
            startApp(true);
            exported.append("另一次", true);
        };
        exported.receive(destination);
        expect("旧界面写出的内容完整", true, text.equals(destination.text()));
    }

    private void expectExportWorks() throws IOException {
        List<String> page = export();
        Destination destination = new Destination();
        exported.receive(destination);
        expect("之后还能再导出", FULL_TEXT, destination.text());
        expect("之后还能再导出", List.of("true true"), page);
    }

    private void startApp(boolean isRestored) {
        exported = new ExportedFile(file, isRestored, Runnable::run, phone);
        exported.setInFront(true);
    }

    /** 网页发来内容并要求导出。返回它收到的回复。 */
    private List<String> export() throws IOException {
        exported.append("第一段🎧", true);
        exported.append("第二段", false);
        return begin();
    }

    private List<String> begin() {
        List<String> replies = new ArrayList<>();
        exported.begin("a.json", "application/json", (isSuccess, result) -> replies.add(isSuccess + " " + result));
        return replies;
    }

    /** 代替系统界面。 */
    private static final class Phone implements ExportedFile.Screen {
        private final List<String> opened = new ArrayList<>();
        private final List<String> failures = new ArrayList<>();
        private boolean canSave = true;

        @Override
        public boolean chooseLocation(String name, String mime) {
            if (canSave) opened.add(name + " " + mime);
            return canSave;
        }

        @Override
        public void showFailure(String reason) {
            failures.add(reason);
        }
    }

    /** 只记下写了多少，内容太多，留不下来。 */
    private static final class CountingDestination implements ExportedFile.Destination {
        private long size;

        @Override
        public OutputStream open() {
            return new OutputStream() {
                @Override
                public void write(int value) {
                    size++;
                }

                @Override
                public void write(byte[] bytes, int offset, int length) {
                    size += length;
                }
            };
        }

        @Override
        public void delete() {
            throw new AssertionError("写完了，不能删除");
        }
    }

    /** 用户选好的位置。problem 是出错的环节。 */
    private static final class Destination implements ExportedFile.Destination {
        private final ByteArrayOutputStream written = new ByteArrayOutputStream();
        private Checks.Action whileWriting = () -> { };
        private String problem = "";
        private boolean isOpened;
        private boolean isClosed;
        private boolean isDeleted;
        private boolean canDelete = true;

        @Override
        public OutputStream open() throws IOException {
            failAt("open");
            isOpened = true;
            return new OutputStream() {
                @Override
                public void write(int value) throws IOException {
                    failAt("write");
                    whileWriting.run();
                    written.write(value);
                }

                @Override
                public void close() throws IOException {
                    failAt("close");
                    isClosed = true;
                }
            };
        }

        @Override
        public void delete() throws IOException {
            if (!canDelete) throw new IOException("Not supported");
            isDeleted = true;
        }

        String text() {
            return new String(written.toByteArray(), StandardCharsets.UTF_8);
        }

        private void failAt(String step) throws IOException {
            if (problem.equals(step)) throw new IOException(NO_SPACE);
        }
    }
}
