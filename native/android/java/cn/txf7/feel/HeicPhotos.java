package cn.txf7.feel;

import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.os.Build;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

/** 用系统自带的解码器把 HEIC 照片转成 JPEG。 */
final class HeicPhotos {
    /** 网页会把照片缩小到 1200 像素以内。解码得更大没有用，几千万像素的照片还会占用几百 MB 内存。 */
    private static final int ENOUGH_SIZE = 2400;
    private static final int QUALITY = 95;

    private HeicPhotos() {
    }

    static void toJpeg(File heic, File jpeg) throws IOException {
        if (Build.VERSION.SDK_INT < 28) throw new IOException("HEIC photos need Android 9");
        Bitmap photo = ImageDecoder.decodeBitmap(ImageDecoder.createSource(heic), (decoder, info, source) -> {
            int longest = Math.max(info.getSize().getWidth(), info.getSize().getHeight());
            decoder.setTargetSampleSize(Math.max(longest / ENOUGH_SIZE, 1));
            // 默认放在显存里，只适合直接显示。
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
        });
        // 10 位色的照片解码后是另一种像素格式，安卓 13 到 15 不能把它存成 JPEG。
        if (photo.getConfig() != Bitmap.Config.ARGB_8888) photo = photo.copy(Bitmap.Config.ARGB_8888, false);
        try (OutputStream output = new FileOutputStream(jpeg)) {
            if (!photo.compress(Bitmap.CompressFormat.JPEG, QUALITY, output)) throw new IOException("Could not save the photo");
        }
    }
}
