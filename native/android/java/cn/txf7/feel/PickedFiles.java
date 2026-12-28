package cn.txf7.feel;

import java.io.DataInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.Executor;
import java.util.function.Consumer;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * 把用户选中的文件完整复制到 App 的缓存目录，再交给网页。
 * 网页组件会把不提供大小的文件当作不存在，网盘里的文件往往就是这样。
 * 除了复制，其他都在界面线程上进行。
 */
final class PickedFiles {
    static final Logger LOG = Logger.getLogger("Feel");
    /** HEIC 照片的开头是 4 字节的长度，接着是 "ftyp" 和下面的一种代号，然后列出兼容的其他代号。 */
    private static final List<String> HEIC_BRANDS = Arrays.asList("heic", "heix", "hevc", "hevx", "mif1", "msf1");
    /** 足够读到全部代号。 */
    private static final int START_SIZE = 64;

    /** 选中的文件。来源没有说明大小时 size 为负数，extension 可以为 null。 */
    static final class Source {
        final InputStream input;
        final long size;
        final String extension;

        Source(InputStream input, long size, String extension) {
            this.input = input;
            this.size = size;
            this.extension = extension;
        }
    }

    interface Opener {
        Source open() throws IOException;
    }

    interface Screen {
        /** 复制期间挡住网页：它还不知道用户选了文件，这时保存会漏掉图片。 */
        void setWaiting(boolean isWaiting);
    }

    interface Converter {
        /** 网页组件不认识 HEIC。iPhone 的原图，以及开启了高效格式的安卓手机，都是这种照片。 */
        void toJpeg(File heic, File jpeg) throws IOException;
    }

    private interface Writer {
        void write(File file) throws IOException;
    }

    private final File directory;
    private final Executor background;
    private final Executor foreground;
    private final Screen screen;
    private final Converter converter;
    /** 网页在等的结果。没有打开选择界面时为 null。 */
    private Consumer<File> request;

    PickedFiles(File directory, Executor background, Executor foreground, Screen screen, Converter converter) {
        this.directory = directory;
        this.background = background;
        this.foreground = foreground;
        this.screen = screen;
        this.converter = converter;
    }

    /** 网页打开了选择界面。只回复一次，null 表示没有选。 */
    void begin(Consumer<File> newRequest) {
        cancel();
        clear();
        request = newRequest;
    }

    /** 用户选好了。网盘里的文件可能要下载一会儿。 */
    void receive(Opener opener) {
        Consumer<File> current = request;
        // App 在选择期间被系统结束过，新打开的网页没有在等。
        if (current == null) return;
        screen.setWaiting(true);
        background.execute(() -> {
            File copy = copy(opener);
            foreground.execute(() -> {
                // 复制期间用户可能已经放弃，或者又选了别的文件。
                if (request == current) finish(copy);
                else copy.delete();
            });
        });
    }

    void cancel() {
        finish(null);
    }

    /** 网页收到文件后立即读完，所以离开 App 时就能删掉。照片里可能有拍摄位置。 */
    void clear() {
        if (request != null) return;
        File[] files = directory.listFiles();
        if (files == null) return;
        for (File file : files) file.delete();
    }

    private void finish(File file) {
        if (request == null) return;
        Consumer<File> current = request;
        request = null;
        screen.setWaiting(false);
        current.accept(file);
    }

    /** 打不开或中途断开时，返回一个不存在的文件，网页会照常提示无法读取。 */
    private File copy(Opener opener) {
        try {
            return save(opener.open());
        } catch (IOException | RuntimeException | OutOfMemoryError error) {
            LOG.log(Level.WARNING, "Could not copy the chosen file", error);
            return new File(directory, "unreadable");
        }
    }

    private File save(Source source) throws IOException {
        File file;
        try (InputStream input = source.input) {
            Files.createDirectories(directory.toPath());
            file = create(source.extension, target -> {
                long copied = Files.copy(input, target.toPath(), StandardCopyOption.REPLACE_EXISTING);
                if (copied < source.size) throw new IOException("Received " + copied + " of " + source.size + " bytes");
            });
        }
        if (!isHeic(file)) return file;
        try {
            return create("jpg", target -> converter.toJpeg(file, target));
        } finally {
            file.delete();
        }
    }

    /** 写到一半出错时，不留下不完整的文件。 */
    private File create(String extension, Writer writer) throws IOException {
        File file = File.createTempFile("picked", extension == null ? "" : "." + extension, directory);
        try {
            writer.write(file);
            return file;
        } catch (IOException | RuntimeException | OutOfMemoryError error) {
            file.delete();
            throw error;
        }
    }

    /** 要看内容：网盘给出的类型不一定准确。 */
    private static boolean isHeic(File file) throws IOException {
        byte[] bytes = new byte[(int) Math.min(file.length(), START_SIZE)];
        try (DataInputStream input = new DataInputStream(Files.newInputStream(file.toPath()))) {
            input.readFully(bytes);
        }
        String start = new String(bytes, StandardCharsets.US_ASCII);
        if (start.length() < 12 || !start.startsWith("ftyp", 4)) return false;
        // AVIF 也可能用同一个代号，网页组件能直接显示。
        return HEIC_BRANDS.contains(start.substring(8, 12)) && !start.contains("avif");
    }
}
