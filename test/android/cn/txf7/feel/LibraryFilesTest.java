package cn.txf7.feel;

import static cn.txf7.feel.Checks.expect;
import static cn.txf7.feel.Checks.expectFailure;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/** 检查安卓外壳的文件读写。直接在电脑的 Java 上运行，不需要手机；npm run android 会在打包前执行。参数是一个还不存在的目录。 */
public final class LibraryFilesTest {
    private static final String NAME = "library.json";

    public static void main(String[] arguments) throws IOException {
        Path folder = Path.of(arguments[0]);
        LibraryFiles files = new LibraryFiles(folder.toFile());

        expect("还没有数据时返回 null", null, files.read(NAME));
        expect("还没有数据时列表为空", List.of(), files.list());

        files.write(NAME, "第一次");
        files.write(NAME, "第二次 🎧\n");
        expect("读出最后写入的内容", "第二次 🎧\n", files.read(NAME));
        expect("不留下临时文件", List.of(NAME), files.list());

        // 上次写到一半就断电，留下了不完整的临时文件。
        Files.write(folder.resolve(NAME + ".writing"), "不完整".getBytes(StandardCharsets.UTF_8));
        expect("不完整的写入不影响原来的内容", "第二次 🎧\n", files.read(NAME));
        expect("临时文件不出现在列表里", List.of(NAME), files.list());

        // 写不了临时文件时必须整体失败。直接写原文件的话会写成功，中途断电就会损坏数据。
        Files.delete(folder.resolve(NAME + ".writing"));
        Files.createDirectory(folder.resolve(NAME + ".writing"));
        expectFailure("先写临时文件，再替换原文件", () -> files.write(NAME, "第三次"));
        expect("写入失败时原来的内容不变", "第二次 🎧\n", files.read(NAME));
        Files.deleteIfExists(folder.resolve(NAME + ".writing"));

        // 同名的目录无法当作文件读取，用来代表各种读取错误。
        Files.createDirectory(folder.resolve("damaged.json"));
        expectFailure("读取失败必须报错，不能当作没有数据", () -> files.read("damaged.json"));

        // 目录不能被替换，用来代表临时文件已经写了内容之后的各种错误，例如空间不足。
        expectFailure("替换不了原文件必须报错", () -> files.write("damaged.json", "x"));
        expect("写入失败时删掉临时文件，否则占着空间，更小的保存也会失败",
                false, Files.exists(folder.resolve("damaged.json.writing")));

        // 数据目录的位置上是一个普通文件。Windows 会把这种情况也报告为“不存在”，因此只在与安卓相同的系统上检查。
        if (File.separatorChar == '/') {
            LibraryFiles blocked = new LibraryFiles(folder.resolve(NAME).toFile());
            expectFailure("数据目录无法访问必须报错，不能当作没有数据", () -> blocked.read(NAME));
        }

        for (String name : new String[] {"", ".hidden", "../escape", "a/b", "a\\b", "中文", "a b", "a".repeat(101)}) {
            expectFailure("拒绝读取文件名：" + name, () -> files.read(name));
            expectFailure("拒绝写入文件名：" + name, () -> files.write(name, "x"));
            expectFailure("拒绝删除文件名：" + name, () -> files.remove(name));
        }

        files.remove(NAME);
        files.remove(NAME);
        expect("删除后读不到，重复删除不报错", null, files.read(NAME));
        System.out.println("文件读写检查通过");
    }
}
