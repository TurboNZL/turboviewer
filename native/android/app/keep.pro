# called by name from Rust (native/jni) and from YouTube's page
-keep class app.turboviewer.Rust { *; }
-keep class * implements app.turboviewer.Rust$Host { *; }
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
