package media.sebei360.mobile;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.webkit.MimeTypeMap;
import android.util.Log;

import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

@CapacitorPlugin(
    name = "PhoneStorage",
    permissions = {
        @Permission(alias = "legacyStorage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
    }
)
public class PhoneStoragePlugin extends Plugin {
    private static final String TAG = "PhoneStorage";
    private static final int DEFAULT_PAGE_SIZE = 300;
    private static final int MAX_PAGE_SIZE = 1000;

    @PluginMethod
    public void getAccessStatus(PluginCall call) {
        call.resolve(accessStatus());
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (hasAccess()) {
            call.resolve(accessStatus());
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Intent appSettings = new Intent(
                Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName())
            );
            try {
                startActivityForResult(call, appSettings, "allFilesSettingsResult");
            } catch (ActivityNotFoundException error) {
                Intent settings = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                try {
                    startActivityForResult(call, settings, "allFilesSettingsResult");
                } catch (ActivityNotFoundException unavailable) {
                    call.reject("Android storage access settings are unavailable.", unavailable);
                }
            }
            return;
        }

        requestPermissionForAlias("legacyStorage", call, "legacyStoragePermissionResult");
    }

    @PluginMethod
    public void listDirectory(PluginCall call) {
        if (!hasAccess()) {
            call.reject("Grant phone storage access before browsing files.");
            return;
        }

        try {
            String storageState = Environment.getExternalStorageState();
            if (!Environment.MEDIA_MOUNTED.equals(storageState) &&
                !Environment.MEDIA_MOUNTED_READ_ONLY.equals(storageState)) {
                call.reject("Shared phone storage is not currently available.");
                return;
            }

            File root = Environment.getExternalStorageDirectory().getCanonicalFile();
            String requestedPath = call.getString("path", "");
            File directory = requestedPath.isEmpty()
                ? root
                : new File(root, requestedPath).getCanonicalFile();
            if (!isWithinRoot(root, directory)) {
                call.reject("The requested folder is outside shared phone storage.");
                return;
            }
            if (!directory.isDirectory() || !directory.canRead()) {
                call.reject("This folder is unavailable or restricted by Android.");
                return;
            }

            File[] files = directory.listFiles();
            if (files == null) {
                call.reject("Android could not list this folder.");
                return;
            }

            List<File> visibleFiles = new ArrayList<>();
            for (File file : files) {
                try {
                    if (isWithinRoot(root, file.getCanonicalFile())) visibleFiles.add(file);
                } catch (IOException error) {
                    Log.w(TAG, "Skipping an inaccessible shared-storage entry.", error);
                }
            }
            visibleFiles.sort(Comparator
                .comparing(File::isFile)
                .thenComparing(file -> file.getName().toLowerCase(Locale.ROOT)));

            int offset = Math.max(0, call.getInt("offset", 0));
            int requestedLimit = call.getInt("limit", DEFAULT_PAGE_SIZE);
            int limit = Math.max(1, Math.min(MAX_PAGE_SIZE, requestedLimit));
            int start = Math.min(offset, visibleFiles.size());
            int end = Math.min(start + limit, visibleFiles.size());
            JSArray entries = new JSArray();
            for (int index = start; index < end; index++) {
                File file = visibleFiles.get(index);
                File canonicalFile = file.getCanonicalFile();
                String relativePath = root.toPath().relativize(canonicalFile.toPath())
                    .toString().replace(File.separatorChar, '/');
                boolean isDirectory = file.isDirectory();
                JSObject entry = new JSObject();
                entry.put("name", file.getName());
                entry.put("relativePath", relativePath);
                entry.put("isDirectory", isDirectory);
                entry.put("size", isDirectory ? 0 : file.length());
                entry.put("lastModified", file.lastModified());
                entry.put("mimeType", isDirectory ? "" : mimeTypeFor(file.getName()));
                entries.put(entry);
            }

            String relativeDirectory = root.toPath().relativize(directory.toPath())
                .toString().replace(File.separatorChar, '/');
            JSObject result = accessStatus();
            result.put("path", relativeDirectory);
            result.put("entries", entries);
            result.put("total", visibleFiles.size());
            result.put("nextOffset", end);
            result.put("hasMore", end < visibleFiles.size());
            call.resolve(result);
        } catch (IOException | SecurityException error) {
            Log.e(TAG, "Phone storage listing failed.", error);
            call.reject("Could not browse this folder. It may be restricted by Android.", error);
        }
    }

    @ActivityCallback
    private void allFilesSettingsResult(PluginCall call, ActivityResult result) {
        call.resolve(accessStatus());
    }

    @PermissionCallback
    private void legacyStoragePermissionResult(PluginCall call) {
        call.resolve(accessStatus());
    }

    private boolean hasAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_EXTERNAL_STORAGE) ==
                PackageManager.PERMISSION_GRANTED;
    }

    private JSObject accessStatus() {
        JSObject status = new JSObject();
        status.put("supported", true);
        status.put("granted", hasAccess());
        status.put("requiresSettings", Build.VERSION.SDK_INT >= Build.VERSION_CODES.R);
        return status;
    }

    private boolean isWithinRoot(File root, File candidate) {
        return candidate.toPath().equals(root.toPath()) || candidate.toPath().startsWith(root.toPath());
    }

    private String mimeTypeFor(String fileName) {
        int dot = fileName.lastIndexOf('.');
        if (dot < 0 || dot == fileName.length() - 1) return "application/octet-stream";
        String mimeType = MimeTypeMap.getSingleton()
            .getMimeTypeFromExtension(fileName.substring(dot + 1).toLowerCase(Locale.ROOT));
        return mimeType == null ? "application/octet-stream" : mimeType;
    }
}
