//! The core and the plugin engine for Kotlin (app.turboviewer.Rust). Text in, text out (JSON), so there is one kind of glue. A panic never crosses into Java.
use jni::objects::{JClass, JObject, JString, JValue};
use jni::sys::jstring;
use jni::JNIEnv;
use serde_json::{json, Value};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::{LazyLock, Mutex};
use turbo_plugins::{Host, Plugin, Request, Response};
use tv_core::Core;

static CORE: LazyLock<Mutex<Core>> = LazyLock::new(Default::default);

fn text(env: &mut JNIEnv, s: &JString) -> String { if s.is_null() { String::new() } else { env.get_string(s).map(Into::into).unwrap_or_default() } }
fn give(env: &mut JNIEnv, s: &str) -> jstring { env.new_string(s).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut()) }
fn failed(why: impl std::fmt::Display) -> String { json!({ "error": why.to_string() }).to_string() }

/// One question to the core. It has one history, so questions wait for each other.
#[no_mangle]
pub extern "system" fn Java_app_turboviewer_Rust_core(mut env: JNIEnv, _: JClass, name: JString, args: JString) -> jstring {
    let (n, a) = (text(&mut env, &name), text(&mut env, &args));
    // what needs no history does not wait for it: the screen's thread asks these
    if n.starts_with("rule.") { let out = catch_unwind(|| tv_core::rules::call(&n, &a)).unwrap_or_else(|_| failed("a rule stopped")); return give(&mut env, &out); }
    let out = catch_unwind(AssertUnwindSafe(|| CORE.lock().unwrap_or_else(|e| e.into_inner()).call(&n, &a))).unwrap_or_else(|_| failed(format!("the core stopped at {n}")));
    give(&mut env, &out)
}

/// What a plugin's file says about itself, or {"error"}.
#[no_mangle]
pub extern "system" fn Java_app_turboviewer_Rust_plugin(mut env: JNIEnv, _: JClass, source: JString) -> jstring {
    let s = text(&mut env, &source);
    let out = catch_unwind(|| match Plugin::load(&s) { Ok(p) => serde_json::to_string(&p.manifest).unwrap_or_else(failed), Err(e) => failed(e) }).unwrap_or_else(|_| failed("the plugin engine stopped"));
    give(&mut env, &out)
}

struct Android<'a, 'b> { env: &'a mut JNIEnv<'b>, app: &'a JObject<'b> }
// the plugin runs on the thread that asked, and the environment stays there
unsafe impl Send for Android<'_, '_> {}
impl Host for Android<'_, '_> {
    fn fetch(&mut self, r: &Request) -> Result<Response, String> {
        let ask = serde_json::to_string(r).map_err(|e| e.to_string())?;
        let got = self.env.with_local_frame(8, |env| -> Result<String, jni::errors::Error> {
            let a = env.new_string(&ask)?;
            let o = env.call_method(self.app, "fetch", "(Ljava/lang/String;)Ljava/lang/String;", &[JValue::Object(&a)])?.l()?;
            let s: String = env.get_string(&JString::from(o))?.into();
            Ok(s)
        });
        let got = got.map_err(|_| { let _ = self.env.exception_clear(); "the app could not fetch it".to_string() })?;
        let v: Value = serde_json::from_str(&got).map_err(|e| e.to_string())?;
        if let Some(e) = v["error"].as_str() { return Err(e.into()) }
        serde_json::from_value(v).map_err(|e| e.to_string())
    }
    fn log(&mut self, plugin: &str, line: &str) {
        let s = format!("{plugin}: {line}");
        let r = self.env.with_local_frame(4, |env| -> Result<(), jni::errors::Error> { let a = env.new_string(&s)?; env.call_method(self.app, "log", "(Ljava/lang/String;)V", &[JValue::Object(&a)])?; Ok(()) });
        if r.is_err() { let _ = self.env.exception_clear(); }
    }
}

/// Ask a plugin: `ask` is {what, args, settings, memory, app}; `host` has fetch(String): String and log(String). Gives {ok} or {error}, and `memory` when it changed.
/// Takes as long as the sites do: never on the screen's thread.
#[no_mangle]
pub extern "system" fn Java_app_turboviewer_Rust_ask<'b>(mut env: JNIEnv<'b>, _: JClass<'b>, source: JString<'b>, ask: JString<'b>, host: JObject<'b>) -> jstring {
    let (s, a) = (text(&mut env, &source), text(&mut env, &ask));
    let out = catch_unwind(AssertUnwindSafe(|| {
        let a: Value = serde_json::from_str(&a).unwrap_or_default();
        let mut p = match Plugin::load(&s) { Ok(p) => p, Err(e) => return failed(e) };
        p.set_settings(&a["settings"]);
        p.set_memory(serde_json::from_value(a["memory"].clone()).unwrap_or_default());
        let r = p.call(a["what"].as_str().unwrap_or(""), &a["args"], &a["app"], &mut Android { env: &mut env, app: &host });
        let mut o = match r { Ok(v) => json!({ "ok": v }), Err(e) => json!({ "error": e.0 }) };
        if let Some(m) = p.changed_memory() { o["memory"] = json!(m) }
        o.to_string()
    })).unwrap_or_else(|_| failed("the plugin engine stopped"));
    give(&mut env, &out)
}
