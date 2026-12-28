package cn.txf7.feel;

import android.content.Context;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/** 在 App 私有目录里读写网页的数据文件。 */
final class LibraryFiles {
    private static final Pattern VALID_NAME = Pattern.compile("[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}");
    private static final String TEMPORARY_SUFFIX = ".writing";

    private final File directory;

    LibraryFiles(Context context) {
        directory = new File(context.getFilesDir(), "library");
    }

    /** 文件不存在时返回 null。其他读取错误会抛出，不能当作“没有数据”。 */
    String read(String name) throws IOException {
        File file = fileNamed(name);
        if (!file.exists()) return null;
        return new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
    }

    /** 先完整写入临时文件再改名，中途断电也不会损坏原文件。 */
    void write(String name, String text) throws IOException {
        File file = fileNamed(name);
        Files.createDirectories(directory.toPath());
        File temporary = new File(directory, name + TEMPORARY_SUFFIX);
        try (FileOutputStream output = new FileOutputStream(temporary)) {
            output.write(text.getBytes(StandardCharsets.UTF_8));
            output.getFD().sync();
        }
        if (!temporary.renameTo(file)) throw new IOException("Could not replace " + name);
    }

    List<String> list() throws IOException {
        List<String> names = new ArrayList<>();
        if (!directory.exists()) return names;
        String[] found = directory.list();
        if (found == null) throw new IOException("Could not list files");
        for (String name : found) {
            if (!name.endsWith(TEMPORARY_SUFFIX)) names.add(name);
        }
        return names;
    }

    void remove(String name) throws IOException {
        Files.deleteIfExists(fileNamed(name).toPath());
    }

    private File fileNamed(String name) throws IOException {
        if (!VALID_NAME.matcher(name).matches()) throw new IOException("Invalid file name");
        return new File(directory, name);
    }
}
