package cn.txf7.feel;

import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.StandardOpenOption;
import java.util.concurrent.Executor;
import java.util.function.BooleanSupplier;

/**
 * 网页要导出的内容。先分几次存进一个文件，用户选好位置后再复制过去。
 * 不能放在内存里：图片多时有几百 MB，超出系统给 App 的上限；用户选择位置期间，系统也可能结束 App。
 */
final class ExportedFile {
    interface Screen {
        /** 打开系统界面，让用户选择位置。没有 App 能做到时返回 false。 */
        boolean chooseLocation(String name, String mime);

        /** 没有网页在等，由外壳告诉用户没有存好。 */
        void showFailure(String reason);
    }

    /** 等着导出结果的网页。 */
    interface Page {
        /** 成功时 result 表示用户选了位置还是取消了，失败时是原因。 */
        void reply(boolean isSuccess, Object result);
    }

    /** 用户选好的位置。 */
    interface Destination {
        /** 打开时会清空原有的内容。 */
        OutputStream open() throws IOException;

        void delete() throws IOException;
    }

    private final File file;
    private final Executor background;
    private final Screen screen;
    /** 从让用户选择位置，到写完或取消为止，内容不能改动。 */
    private boolean isExporting;
    private Page page;
    /** 用来打开选择界面。不需要打开，或者已经打开时为 null。 */
    private BooleanSupplier chooser;
    private boolean isInFront;

    /** isRestored 表示系统关闭过界面，现在恢复。用户可能正在选择位置，之前的内容还要用。 */
    ExportedFile(File file, boolean isRestored, Executor background, Screen screen) {
        this.file = file;
        this.background = background;
        this.screen = screen;
        if (!isRestored) clear();
    }

    /** 接在前一段后面。isFirst 表示重新开始。 */
    synchronized void append(String text, boolean isFirst) throws IOException {
        failIfExporting();
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        try {
            // 不能就地清空：系统重新创建过界面时，旧界面可能还在从这个文件复制。删除不影响已经打开的文件。
            if (isFirst) Files.deleteIfExists(file.toPath());
            // 接着写时只用 APPEND：前面的内容不在就报错，而不是新建一个只有后半部分的文件。
            Files.write(file.toPath(), bytes, isFirst ? StandardOpenOption.CREATE_NEW : StandardOpenOption.APPEND);
        } catch (IOException error) {
            // 没写完的文件占着空间，会让之后的保存也失败。
            file.delete();
            throw error;
        }
    }

    /** 内容已经齐了，让用户选择位置。 */
    synchronized void begin(String name, String mime, Page newPage) {
        try {
            failIfExporting();
            failIfMissing();
        } catch (IOException error) {
            newPage.reply(false, error.getMessage());
            return;
        }
        isExporting = true;
        page = newPage;
        chooser = () -> screen.chooseLocation(name, mime);
        openChooser();
    }

    synchronized void setInFront(boolean newValue) {
        isInFront = newValue;
        openChooser();
    }

    /** 网页关闭了。用户可能正在选择位置，选好后仍会写完。 */
    synchronized void forgetPage() {
        page = null;
    }

    /**
     * 用户选好了位置，null 表示取消。选择期间系统可能结束过 App 或网页，
     * 没有网页在等也要写完：选好的位置上已经有一个空文件，看起来像一份备份。
     */
    void receive(Destination destination) {
        if (destination == null) {
            finish(true, false);
            return;
        }
        synchronized (this) {
            isExporting = true;
        }
        background.execute(() -> {
            try {
                copyTo(destination);
            } catch (IOException | RuntimeException error) {
                finish(false, String.valueOf(error.getMessage()));
                return;
            }
            finish(true, true);
        });
    }

    /** 内容多时要准备好几秒，用户可能去了别的 App。系统会拦下这时打开的界面，当作用户取消了，所以等用户回来再打开。 */
    private void openChooser() {
        if (!isInFront || chooser == null) return;
        BooleanSupplier current = chooser;
        chooser = null;
        if (!current.getAsBoolean()) finish(false, "No app can save files");
    }

    private void copyTo(Destination destination) throws IOException {
        // 打开用户选的文件就会清空它，所以先确认有内容可写。
        failIfMissing();
        OutputStream output = destination.open();
        try (output) {
            Files.copy(file.toPath(), output);
        } catch (IOException | RuntimeException error) {
            // 不完整的文件看起来像一份备份，却无法恢复。
            try {
                destination.delete();
            } catch (IOException | RuntimeException notDeleted) {
                error.addSuppressed(notDeleted);
            }
            throw error;
        }
    }

    private synchronized void finish(boolean isSuccess, Object result) {
        clear();
        Page current = page;
        page = null;
        if (current != null) current.reply(isSuccess, result);
        else if (!isSuccess) screen.showFailure(String.valueOf(result));
    }

    private void clear() {
        file.delete();
        isExporting = false;
    }

    private void failIfExporting() throws IOException {
        if (isExporting) throw new IOException("Another export is in progress");
    }

    private void failIfMissing() throws IOException {
        if (!file.exists()) throw new NoSuchFileException("Nothing to export");
    }
}
