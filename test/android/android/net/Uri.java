package android.net;

import java.io.File;

/** 代替安卓系统的同名类，让 FileInputs 可以在电脑上运行。 */
public final class Uri {
    private final String address;

    private Uri(String address) {
        this.address = address;
    }

    public static Uri fromFile(File file) {
        return new Uri("file://" + file.getPath());
    }

    @Override
    public String toString() {
        return address;
    }
}
