#!/usr/bin/env bash
# Compile-checks the Android app's Java and runs its JVM tests WITHOUT the Android SDK or Gradle (the real build only runs on CI).
# javac against Android 14's framework jar from Maven Central, with the few androidx classes stubbed, then JUnit on the pure tests.
# Usage: scripts/android-check.sh [workdir]     (default: a temp folder; downloads ~140 MB once into it)
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${1:-${TMPDIR:-/tmp}/turboviewer-android-check}"
mkdir -p "$WORK/stubs/androidx/webkit" "$WORK/stubs/androidx/core/content" "$WORK/stubs/app/turboviewer" "$WORK/out"
M=https://repo1.maven.org/maven2
fetch() { [ -s "$WORK/$(basename "$1")" ] || { curl -fsSL -o "$WORK/$(basename "$1")" "$M/$1" || { sleep 6; curl -fsSL -o "$WORK/$(basename "$1")" "$M/$1"; }; }; }  # Maven answers 429 now and then: one retry
fetch org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
fetch junit/junit/4.13.2/junit-4.13.2.jar
fetch org/hamcrest/hamcrest-core/1.3/hamcrest-core-1.3.jar
fetch org/json/json/20231013/json-20231013.jar
cat > "$WORK/stubs/androidx/webkit/WebViewAssetLoader.java" <<'J'
package androidx.webkit;
public class WebViewAssetLoader { public static class Builder { public Builder addPathHandler(String p, PathHandler h){return this;} public WebViewAssetLoader build(){return null;} } public interface PathHandler {} public static class AssetsPathHandler implements PathHandler { public AssetsPathHandler(android.content.Context c){} } public android.webkit.WebResourceResponse shouldInterceptRequest(android.net.Uri u){return null;} }
J
echo 'package androidx.webkit; public class ScriptHandler { public void remove(){} }' > "$WORK/stubs/androidx/webkit/ScriptHandler.java"
echo 'package androidx.webkit; public class WebViewCompat { public static ScriptHandler addDocumentStartJavaScript(android.webkit.WebView v, String s, java.util.Set<String> r){return null;} }' > "$WORK/stubs/androidx/webkit/WebViewCompat.java"
echo 'package androidx.webkit; public class WebViewFeature { public static final String DOCUMENT_START_SCRIPT="x",USER_AGENT_METADATA="y"; public static boolean isFeatureSupported(String f){return true;} }' > "$WORK/stubs/androidx/webkit/WebViewFeature.java"
echo 'package androidx.webkit; public class UserAgentMetadata { public static class Builder { public Builder(UserAgentMetadata m){} public Builder setMobile(boolean b){return this;} public Builder setPlatform(String s){return this;} public Builder setPlatformVersion(String s){return this;} public Builder setModel(String s){return this;} public UserAgentMetadata build(){return null;} } }' > "$WORK/stubs/androidx/webkit/UserAgentMetadata.java"
echo 'package androidx.webkit; public class WebSettingsCompat { public static UserAgentMetadata getUserAgentMetadata(android.webkit.WebSettings s){return null;} public static void setUserAgentMetadata(android.webkit.WebSettings s, UserAgentMetadata m){} }' > "$WORK/stubs/androidx/webkit/WebSettingsCompat.java"
echo 'package androidx.core.content; public class FileProvider { public static android.net.Uri getUriForFile(android.content.Context c,String a,java.io.File f){return null;} }' > "$WORK/stubs/androidx/core/content/FileProvider.java"
echo 'package app.turboviewer; public class BuildConfig { public static final String REPO_OWNER="a",REPO_NAME="b",VERSION_NAME="1"; }' > "$WORK/stubs/app/turboviewer/BuildConfig.java"
CP="$WORK/android-all-14-robolectric-10818077.jar:$WORK/json-20231013.jar:$WORK/junit-4.13.2.jar:$WORK/hamcrest-core-1.3.jar"
rm -rf "$WORK/out" && mkdir "$WORK/out"
SRC="$REPO/android/app/src"
javac -nowarn -d "$WORK/out" -cp "$CP" $(find "$WORK/stubs" -name '*.java') "$SRC"/main/java/app/turboviewer/*.java "$REPO"/android/shared/java/app/turboviewer/*.java "$SRC"/test/java/app/turboviewer/*Test.java 2>&1 | grep -v '^Picked\|^Note' || true
TESTS=$(cd "$SRC/test/java" && find . -name '*Test.java' | sed 's#^\./##; s#\.java$##; s#/#.#g' | tr '\n' ' ')
java -cp "$WORK/out:$CP" org.junit.runner.JUnitCore $TESTS 2>&1 | grep -E '^OK|Failures|Tests run|^[0-9]+\)' 
