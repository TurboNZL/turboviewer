package app.turboviewer;

import android.content.Context;
import android.content.SharedPreferences;

/** The few settings the app keeps itself. Everything about the history lives in {@link NativeStore}. */
public final class Prefs {
    private Prefs() {
    }

    public static SharedPreferences sp(Context c) {
        return c.getApplicationContext().getSharedPreferences("turboviewer", Context.MODE_PRIVATE);
    }
}
