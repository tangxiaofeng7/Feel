package cn.txf7.feel;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;

/** 让系统相机把照片写进 App 的缓存目录。只开放这一个文件，由 PickedFiles 删除。 */
public final class CaptureProvider extends ContentProvider {
    static final Uri PHOTO = Uri.parse("content://cn.txf7.feel.capture/photo.jpg");

    /** 拍下的照片，以及选中文件的副本。 */
    static File directory(Context context) {
        return new File(context.getCacheDir(), "picked");
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!PHOTO.equals(uri)) throw new FileNotFoundException();
        File directory = directory(getContext());
        directory.mkdirs();
        return ParcelFileDescriptor.open(new File(directory, "capture.jpg"), ParcelFileDescriptor.parseMode(mode));
    }

    @Override
    public String getType(Uri uri) {
        return "image/jpeg";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] arguments, String order) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] arguments) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] arguments) {
        return 0;
    }
}
