plugins {
    id("com.android.application")
    kotlin("plugin.compose")
}

// The formula of the web app it took the place of (android/app/build.gradle): Android only installs a higher number over it.
val appVersion = (findProperty("appVersion") as String?) ?: "0.1.0"
val parts = appVersion.split(".").map { it.toIntOrNull() ?: 0 }
val code = parts.getOrElse(0) { 0 } * 1000000 + parts.getOrElse(1) { 0 } * 10000 + minOf(parts.getOrElse(2) { 0 }, 9999)

android {
    namespace = "app.turboviewer"
    compileSdk { version = release(37) { minorApiLevel = 2 } }

    defaultConfig {
        // The app itself since the owner's "time to make this the main app" (25 Dec); -Ptryout makes one that installs beside it and leaves youtube.com's links alone.
        val tryout = hasProperty("tryout"); val more = if (tryout) " Try-out" else ""
        applicationId = if (tryout) "turbonzl.turboviewer.next" else "turbonzl.turboviewer.android"
        manifestPlaceholders += mapOf("label" to "TurboViewer$more", "youtube" to "YouTube$more", "twitch" to "Twitch$more", "links" to "${!tryout}")
        minSdk = 29
        targetSdk = 36
        versionCode = maxOf(code, 1)
        versionName = appVersion
        buildConfigField("String", "REPO_OWNER", "\"TurboNZL\"")
        buildConfigField("String", "REPO_NAME", "\"turboviewer\"")
        ndk { abiFilters += ((findProperty("abi") as String?) ?: "arm64-v8a,x86_64").split(",") }
    }
    buildFeatures { buildConfig = true }

    val suiteKeystore: String? = System.getenv("ANDROID_KEYSTORE_PATH")
    signingConfigs {
        if (suiteKeystore != null) {
            create("suite") {
                storeFile = file(suiteKeystore)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            signingConfig = if (suiteKeystore != null) signingConfigs.getByName("suite") else signingConfigs.getByName("debug")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "keep.pro")
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    sourceSets.getByName("main") {
        // no screens in there: storage, filters, the local network
        java.srcDirs(rootProject.file("../../android/shared/java"))
        kotlin.srcDirs(rootProject.file("../../android/shared/java"))
        res.srcDirs(rootProject.file("../../android/app/src/main/res"))
        assets.srcDirs(rootProject.file("../../android/app/src/main/assets"), rootProject.file("../../dist/native-assets")) // the scripts for YouTube's page (scripts/native-assets.mjs)
        jniLibs.srcDirs(rootProject.file("../target/jniLibs"))
    }
}

dependencies {
    implementation(project(":kit")) // the TurboSuite's look, with Compose and Backdrop: turboengine's module compose-kit, never edited here
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("io.github.kyant0:shapes:1.2.1")
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    // the pairing code's camera screen
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    // pictures (thumbnails, channel pictures): memory and disk cache, sized to where they are drawn
    implementation("io.coil-kt.coil3:coil-compose:3.6.3")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.6.3")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
