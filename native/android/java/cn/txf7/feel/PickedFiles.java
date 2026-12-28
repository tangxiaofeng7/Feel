package cn.txf7.feel;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;

/**
 * 用户选中的文件，先复制到 App 的缓存目录再交给网页。
 * 网页组件会把不提供大小的文件当作不存在，网盘里的文件往往就是这样。
 */
final class PickedFiles {
    private final File directory;

    PickedFiles(File directory) {
        this.directory = directory;
    }

    /** 完整复制后才返回，中途断开时抛出。extension 可以为 null。 */
    File copy(InputStream source, String extension) throws IOException {
        clear();
        Files.createDirectories(directory.toPath());
        File file = File.createTempFile("picked", extension == null ? "" : "." + extension, directory);
        try (InputStream input = source) {
            Files.copy(input, file.toPath(), StandardCopyOption.REPLACE_EXISTING);
            return file;
        } catch (IOException | RuntimeException error) {
            Files.deleteIfExists(file.toPath());
            throw error;
        }
    }

    void clear() {
        File[] files = directory.listFiles();
        if (files == null) return;
        for (File file : files) file.delete();
    }
}
