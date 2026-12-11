package com.novelencrypt.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * 把网页生成的 ZIP 存进手机「下载/小说加密」文件夹。
 *
 * 安卓 WebView 不支持网页的「下载」链接，所以由这个插件写文件。通过系统媒体库（MediaStore）写入，
 * 安卓 10 起不需要任何存储权限；文件管理器、微信、网盘等都能在「下载」里找到它。
 * 文件分块传入（begin → append … → finish），大批量结果也不会一次占满内存。
 * 插件只写文件，不读取、不记录文件内容和密码，也不写日志。
 */
@CapacitorPlugin(name = "SaveFile")
public class SaveFilePlugin extends Plugin {
    static final String FOLDER = Environment.DIRECTORY_DOWNLOADS + "/小说加密";

    private static final class Pending {
        final Uri uri;
        final OutputStream out;

        Pending(Uri uri, OutputStream out) {
            this.uri = uri;
            this.out = out;
        }
    }

    private final Map<String, Pending> pending = new HashMap<>();

    /** 只保留文件名本身：去掉路径分隔符和控制字符，空名改成默认名 */
    static String safeName(String name) {
        String base = name == null ? "" : name;
        int slash = Math.max(base.lastIndexOf('/'), base.lastIndexOf('\\'));
        if (slash >= 0) base = base.substring(slash + 1);
        base = base.replaceAll("[\\x00-\\x1f]", "_").trim();
        if (base.isEmpty() || base.equals(".") || base.equals("..")) base = "小说加密结果.zip";
        return base;
    }

    @PluginMethod
    public void begin(PluginCall call) {
        String name = safeName(call.getString("name"));
        String mimeType = call.getString("mimeType", "application/zip");
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, FOLDER);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = null;
        try {
            uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IOException("insert returned null");
            OutputStream out = resolver.openOutputStream(uri, "w");
            if (out == null) throw new IOException("openOutputStream returned null");
            String id = UUID.randomUUID().toString();
            synchronized (pending) {
                pending.put(id, new Pending(uri, out));
            }
            JSObject result = new JSObject();
            result.put("id", id);
            call.resolve(result);
        } catch (Exception error) {
            if (uri != null) resolver.delete(uri, null, null);
            call.reject("无法在「下载」文件夹创建文件");
        }
    }

    @PluginMethod
    public void append(PluginCall call) {
        Pending item = get(call);
        if (item == null) return;
        try {
            item.out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            call.resolve();
        } catch (Exception error) {
            discard(call.getString("id"));
            call.reject("写入文件失败，可能是手机存储空间不足");
        }
    }

    @PluginMethod
    public void finish(PluginCall call) {
        Pending item = get(call);
        if (item == null) return;
        ContentResolver resolver = getContext().getContentResolver();
        try {
            item.out.close();
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(item.uri, values, null, null);
            synchronized (pending) {
                pending.remove(call.getString("id"));
            }
            // 同名文件已存在时，系统会自动改名（例如加上 (1)），这里读回最终的名字
            String saved = null;
            try (Cursor cursor = resolver.query(item.uri, new String[] { MediaStore.MediaColumns.DISPLAY_NAME }, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) saved = cursor.getString(0);
            }
            JSObject result = new JSObject();
            result.put("name", saved != null ? saved : "");
            result.put("folder", FOLDER);
            call.resolve(result);
        } catch (Exception error) {
            discard(call.getString("id"));
            call.reject("保存文件失败");
        }
    }

    @PluginMethod
    public void abort(PluginCall call) {
        discard(call.getString("id"));
        call.resolve();
    }

    private Pending get(PluginCall call) {
        Pending item;
        synchronized (pending) {
            item = pending.get(call.getString("id"));
        }
        if (item == null) call.reject("保存已中断，请重试");
        return item;
    }

    private void discard(String id) {
        Pending item;
        synchronized (pending) {
            item = pending.remove(id);
        }
        if (item == null) return;
        try {
            item.out.close();
        } catch (IOException ignored) {
            // 已经在丢弃这个文件
        }
        getContext().getContentResolver().delete(item.uri, null, null);
    }
}
