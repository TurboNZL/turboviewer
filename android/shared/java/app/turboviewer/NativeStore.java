package app.turboviewer;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The watch history, kept in SQLite. The records are exactly the JSON the web half uses (src/core/model.ts, `Watch`): the app never reads
 * their fields except `id` and `ts`, so a new field in the web code needs no change here. YouTube's WebView writes watches (one at a time,
 * the same id again every few seconds while a video plays, so a write replaces); the stats page reads and imports in bulk.
 */
public final class NativeStore extends SQLiteOpenHelper {
    NativeStore(Context c) {
        super(c.getApplicationContext(), "turboviewer.db", null, 2);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE watches (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, json TEXT NOT NULL)");
        db.execSQL("CREATE INDEX watches_ts ON watches (ts)");
        db.execSQL("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
        makeTwitch(db);
    }

    /** Twitch watches live in a table of their own (owner, 2026-12-15: YouTube and Twitch stats are joined only on screen, never in storage). */
    private static void makeTwitch(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS twitch_watches (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, json TEXT NOT NULL)");
        db.execSQL("CREATE INDEX IF NOT EXISTS twitch_watches_ts ON twitch_watches (ts)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int from, int to) {
        if (from < 2) {
            makeTwitch(db);
            // Twitch watches recorded before version 2 move out of the YouTube table
            String twitch = "json LIKE '%\"platform\":\"twitch\"%' OR json LIKE '%\"videoId\":\"tw:%'";
            db.execSQL("INSERT OR REPLACE INTO twitch_watches (id, ts, json) SELECT id, ts, json FROM watches WHERE " + twitch);
            db.execSQL("DELETE FROM watches WHERE " + twitch);
        }
    }

    static boolean isTwitch(JSONObject o) {
        return "twitch".equals(o.optString("platform")) || o.optString("videoId").startsWith("tw:");
    }

    /** One watch from the recorder. Returns false for anything that is not a watch record. */
    synchronized boolean putOne(String json) {
        try {
            JSONObject o = new JSONObject(json);
            String id = o.getString("id");
            if (id.isEmpty() || id.length() > 200 || json.length() > 20_000) return false;
            put(getWritableDatabase(), id, o.getLong("ts"), json, isTwitch(o));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** A JSON array of watches (an import or a restore). Bad entries are skipped; the rest are stored in one transaction. */
    synchronized int putAll(String jsonArray) {
        int n = 0;
        try {
            JSONArray a = new JSONArray(jsonArray);
            SQLiteDatabase db = getWritableDatabase();
            db.beginTransaction();
            try {
                for (int i = 0; i < a.length(); i++) {
                    JSONObject o = a.optJSONObject(i);
                    if (o == null || !o.has("id") || !o.has("ts")) continue;
                    put(db, o.getString("id"), o.getLong("ts"), o.toString(), isTwitch(o));
                    n++;
                }
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
        } catch (Exception e) {
            // not a JSON array: nothing stored
        }
        return n;
    }

    private static void put(SQLiteDatabase db, String id, long ts, String json, boolean twitch) {
        ContentValues v = new ContentValues();
        v.put("id", id);
        v.put("ts", ts);
        v.put("json", json);
        db.insertWithOnConflict(twitch ? "twitch_watches" : "watches", null, v, SQLiteDatabase.CONFLICT_REPLACE);
    }

    /** Every watch as one JSON array text, oldest first. */
    synchronized String allJson() {
        StringBuilder sb = new StringBuilder("[");
        try (Cursor c = getReadableDatabase().rawQuery("SELECT json, ts FROM watches UNION ALL SELECT json, ts FROM twitch_watches ORDER BY ts", null)) {
            boolean first = true;
            while (c.moveToNext()) {
                if (!first) sb.append(',');
                first = false;
                sb.append(c.getString(0));
            }
        }
        return sb.append(']').toString();
    }

    synchronized void remove(String idsJsonArray) {
        try {
            JSONArray a = new JSONArray(idsJsonArray);
            SQLiteDatabase db = getWritableDatabase();
            db.beginTransaction();
            try {
                for (int i = 0; i < a.length(); i++) {
                    db.delete("watches", "id = ?", new String[]{a.getString(i)});
                    db.delete("twitch_watches", "id = ?", new String[]{a.getString(i)});
                }
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
        } catch (Exception e) {
            // nothing to remove
        }
    }

    synchronized void clear() {
        getWritableDatabase().delete("watches", null, null);
        getWritableDatabase().delete("twitch_watches", null, null);
    }

    /** The stored JSON text for a setting, or "" when there is none. */
    synchronized String getMeta(String key) {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT v FROM meta WHERE k = ?", new String[]{key})) {
            return c.moveToFirst() ? c.getString(0) : "";
        }
    }

    synchronized void setMeta(String key, String json) {
        ContentValues v = new ContentValues();
        v.put("k", key);
        v.put("v", json);
        getWritableDatabase().insertWithOnConflict("meta", null, v, SQLiteDatabase.CONFLICT_REPLACE);
    }
}
