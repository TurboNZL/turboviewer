package app.turboviewer

/** The Rust half (native/jni): JSON in, JSON out. */
object Rust {
    init { System.loadLibrary("turboviewer") }

    /** What a plugin may ask of the app while it runs. */
    interface Host { fun fetch(request: String): String; fun log(line: String) }

    @JvmStatic external fun core(name: String, args: String): String
    @JvmStatic external fun plugin(source: String): String
    @JvmStatic external fun ask(source: String, ask: String, host: Host): String
}
