package com.richangyu.lifeworkbench;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;

/** One explicitly submitted operation per account/origin. Local writes are encrypted before transmission. */
final class NativeTaskWriteStore {
    private final SharedPreferences preferences;
    private final String key;
    NativeTaskWriteStore(Context context, String scope) {
        preferences = context.getSharedPreferences("task_submissions_v1", Context.MODE_PRIVATE);
        if (scope == null || !scope.matches("[0-9a-f]{64}")) throw new IllegalArgumentException("Invalid task scope");
        key = scope;
    }
    boolean hasPending() { return preferences.contains(key); }
    JSONObject read() {
        try {
            String raw = NativeProtectedStorage.read(preferences, key, "task", "");
            if (raw == null || raw.length() > 60000) return null;
            JSONObject item = new JSONObject(raw);
            if (!WorkbenchTaskWritePolicy.requestId(item.optString("requestId")) ||
                !WorkbenchTaskWritePolicy.mutation(item.optString("action")) ||
                item.optJSONObject("payload") == null || item.optString("expectedAccount").isEmpty()) return null;
            return item;
        } catch (Exception ignored) { return null; }
    }
    // Durable commit must succeed before a network write; asynchronous apply is insufficient here.
    @SuppressLint("ApplySharedPref")
    boolean save(JSONObject item) {
        if (hasPending() || item == null) return false;
        return NativeProtectedStorage.write(preferences, key, "task", item.toString());
    }
    @SuppressLint("ApplySharedPref")
    boolean clear(String requestId) {
        JSONObject current = read();
        return current != null && requestId.equals(current.optString("requestId")) &&
            preferences.edit().remove(key).commit();
    }
}
