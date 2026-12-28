package cn.txf7.feel;

import java.io.IOException;
import java.util.Objects;

/** 安卓外壳测试共用的断言。 */
final class Checks {
    interface Action {
        void run() throws IOException;
    }

    private Checks() {
    }

    static void expect(String label, Object expected, Object actual) {
        if (!Objects.equals(expected, actual)) throw new AssertionError(label + "：预期 " + expected + "，得到 " + actual);
    }

    /** 返回得到的错误。 */
    static IOException expectFailure(String label, Action action) {
        try {
            action.run();
        } catch (IOException expected) {
            return expected;
        }
        throw new AssertionError(label);
    }
}
