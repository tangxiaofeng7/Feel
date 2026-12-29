package android.webkit;

/** 代替安卓系统的同名接口，让 FileInputs 可以在电脑上运行。 */
public interface ValueCallback<T> {
    void onReceiveValue(T value);
}
