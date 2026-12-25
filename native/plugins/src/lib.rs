//! TurboSuite plugins: one JavaScript file each, run the same way by every app (phone, computer, server).
//!
//! A plugin says what it is with `plugin({ id, name, version, api, sites, settings, can: { lyrics: async (ask, host) => ... } })`. It gets the JavaScript
//! language and nothing else; the one way out is `host.fetch`, and this file lets it reach only the https sites the plugin named, which the app shows
//! before installing. The engine never opens a connection itself: the app does the fetching (`Host`), so a phone uses Android's and a test uses none.
use rquickjs::{CatchResultExt, Context, Ctx, Function, Runtime};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const API: u32 = 3;
const PRELUDE: &str = include_str!("prelude.js");
const MAX_SOURCE: usize = 1 << 20;
const MAX_BODY: usize = 8 << 20;
const MAX_STORE: usize = 256 << 10;
const MAX_FETCHES: usize = 40;
const MAX_HOPS: usize = 5;

#[derive(Debug, Clone, PartialEq)]
pub struct Error(pub String);
impl std::fmt::Display for Error { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str(&self.0) } }
impl std::error::Error for Error {}
type Res<T> = Result<T, Error>;
fn err<T>(s: impl Into<String>) -> Res<T> { Err(Error(s.into())) }

/// What the plugin says about itself. The app shows name, what it can do and the sites before installing.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Manifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub api: u32,
    #[serde(default)] pub description: String,
    #[serde(default)] pub author: String,
    /// host names; `*.example.com` is every name under example.com
    #[serde(default)] pub sites: Vec<String>,
    #[serde(default)] pub settings: Vec<Setting>,
    #[serde(default)] pub can: Vec<String>,
}

/// One setting, as data: the app draws it with its own switches and fields, in its own theme.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Setting {
    pub id: String,
    pub kind: Kind,
    pub name: String,
    #[serde(default)] pub hint: String,
    #[serde(default)] pub default: Value,
    #[serde(default)] pub options: Vec<Choice>,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind { Switch, Text, Secret, Choice, Number }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Choice { pub id: String, pub name: String }

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Request { pub url: String, pub method: String, #[serde(default)] pub headers: BTreeMap<String, String>, #[serde(default)] pub body: Option<String> }
/// `headers` in small letters. A redirect is handed back as it came (3xx with `location`): the engine checks where it leads before following it.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Response { pub status: u16, #[serde(default)] pub headers: BTreeMap<String, String>, #[serde(default)] pub body: String }

/// What the app does for its plugins.
pub trait Host: Send {
    fn fetch(&mut self, r: &Request) -> Result<Response, String>;
    fn wait(&mut self, ms: u64) { std::thread::sleep(Duration::from_millis(ms)) }
    fn log(&mut self, _plugin: &str, _text: &str) {}
}

/// Limits for one question to a plugin. `thinking` counts the plugin's own work, not the waiting for a site.
#[derive(Debug, Clone, Copy)]
pub struct Limits { pub memory: usize, pub thinking: Duration, pub total: Duration }
impl Default for Limits { fn default() -> Self { Limits { memory: 48 << 20, thinking: Duration::from_secs(5), total: Duration::from_secs(60) } } }

#[derive(Default)]
struct Shared { asks: Vec<(u32, String, String)>, store: BTreeMap<String, String>, dirty: bool }

pub struct Plugin {
    pub manifest: Manifest,
    ctx: Context,
    _rt: Runtime,
    shared: Arc<Mutex<Shared>>,
    until: Arc<Mutex<Option<Instant>>>,
    limits: Limits,
    settings: Value,
}

fn site_ok(s: &str) -> bool {
    let h = s.strip_prefix("*.").unwrap_or(s);
    h.contains('.') && h.len() < 254 && h.split('.').all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'))
        && !h.split('.').next_back().unwrap_or("").bytes().all(|b| b.is_ascii_digit()) // a name, never a bare address
}

/// Whether the plugin may ask for this address: https, no other port, no name and password in it, one of its own sites.
pub fn allowed(sites: &[String], url: &str) -> Res<url::Url> {
    let u = url::Url::parse(url).map_err(|_| Error(format!("not an address: {}", url.chars().take(80).collect::<String>())))?;
    if u.scheme() != "https" { return err("plugins may only use https"); }
    if u.port().is_some() || !u.username().is_empty() || u.password().is_some() { return err("an address with a port or a password is not allowed"); }
    let host = u.host_str().unwrap_or("").to_ascii_lowercase();
    let hit = sites.iter().any(|s| match s.strip_prefix("*.") { Some(base) => host.strip_suffix(base).is_some_and(|x| x.ends_with('.')), None => *s == host });
    if hit { Ok(u) } else { err(format!("this plugin did not ask for {host}")) }
}

fn check(m: &Manifest) -> Res<()> {
    if m.id.is_empty() || m.id.len() > 40 || !m.id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') { return err("the plugin's id must be small letters, digits and dashes"); }
    if m.name.trim().is_empty() || m.name.len() > 60 { return err("the plugin needs a name"); }
    if m.api != API { return err(format!("made for plugin version {}, this app runs version {API}", m.api)); }
    if let Some(s) = m.sites.iter().find(|s| !site_ok(s)) { return err(format!("not a site name: {}", s.chars().take(60).collect::<String>())); }
    if m.can.is_empty() { return err("the plugin does nothing (no \"can\")"); }
    let mut seen = std::collections::BTreeSet::new();
    for s in &m.settings {
        if s.id.is_empty() || !seen.insert(&s.id) { return err("two settings have the same id"); }
        if s.kind == Kind::Choice && s.options.is_empty() { return err(format!("\"{}\" has nothing to choose from", s.name)); }
    }
    Ok(())
}

fn js<T>(ctx: &Ctx, r: rquickjs::Result<T>) -> Res<T> {
    r.catch(ctx).map_err(|e| Error(match e { rquickjs::CaughtError::Exception(x) => x.message().unwrap_or_else(|| "the plugin failed".into()), o => o.to_string() }.trim().chars().take(400).collect()))
}

impl Plugin {
    pub fn load(source: &str) -> Res<Plugin> { Plugin::load_with(source, Limits::default()) }

    pub fn load_with(source: &str, limits: Limits) -> Res<Plugin> {
        if source.len() > MAX_SOURCE { return err("the plugin's file is too large"); }
        let rt = Runtime::new().map_err(|e| Error(e.to_string()))?;
        rt.set_memory_limit(limits.memory);
        rt.set_max_stack_size(512 << 10);
        let until: Arc<Mutex<Option<Instant>>> = Default::default();
        let u = until.clone();
        rt.set_interrupt_handler(Some(Box::new(move || u.lock().unwrap().is_some_and(|t| Instant::now() > t))));
        let ctx = Context::full(&rt).map_err(|e| Error(e.to_string()))?;
        let shared: Arc<Mutex<Shared>> = Default::default();
        *until.lock().unwrap() = Some(Instant::now() + limits.thinking);
        let text = ctx.with(|c| -> Res<String> {
            let g = c.globals();
            let (a, b, d) = (shared.clone(), shared.clone(), shared.clone());
            js(&c, (|| {
                g.set("__ask", Function::new(c.clone(), move |id: u32, kind: String, what: String| { let mut s = a.lock().unwrap(); if s.asks.len() < 200 { s.asks.push((id, kind, what)) } })?)?;
                g.set("__get", Function::new(c.clone(), move |k: String| b.lock().unwrap().store.get(&k).cloned())?)?;
                g.set("__set", Function::new(c.clone(), move |k: String, v: Option<String>| {
                    let mut s = d.lock().unwrap();
                    match v { Some(v) if s.store.iter().filter(|x| *x.0 != k).map(|x| x.0.len() + x.1.len()).sum::<usize>() + k.len() + v.len() <= MAX_STORE => { s.store.insert(k, v); } Some(_) => return, None => { s.store.remove(&k); } }
                    s.dirty = true;
                })?)?;
                c.eval::<(), _>(PRELUDE)
            })())?;
            js(&c, c.eval::<(), _>(source))?;
            js(&c, c.eval::<String, _>("__manifest()"))
        });
        *until.lock().unwrap() = None;
        let manifest: Manifest = serde_json::from_str(&text?).map_err(|e| Error(format!("the plugin's description is not right: {e}")))?;
        check(&manifest)?;
        let mut p = Plugin { manifest, ctx, _rt: rt, shared, until, limits, settings: json!({}) };
        p.set_settings(&json!({}));
        Ok(p)
    }

    /// The person's choices. Anything the plugin did not ask for, or of the wrong kind, becomes that setting's default.
    pub fn set_settings(&mut self, given: &Value) {
        self.settings = Value::Object(self.manifest.settings.iter().map(|s| {
            let v = given.get(&s.id);
            let ok = v.is_some_and(|v| match s.kind { Kind::Switch => v.is_boolean(), Kind::Number => v.is_number(), Kind::Choice => s.options.iter().any(|o| v == &json!(o.id)), Kind::Text | Kind::Secret => v.is_string() });
            (s.id.clone(), if ok { v.unwrap().clone() } else { s.default.clone() })
        }).collect());
    }
    pub fn settings(&self) -> &Value { &self.settings }

    /// What the plugin remembers, kept by the app between runs.
    pub fn set_memory(&mut self, m: BTreeMap<String, String>) { let mut s = self.shared.lock().unwrap(); s.store = m; s.dirty = false }
    /// Its memory, when it changed since the last time this was asked.
    pub fn changed_memory(&mut self) -> Option<BTreeMap<String, String>> { let mut s = self.shared.lock().unwrap(); std::mem::take(&mut s.dirty).then(|| s.store.clone()) }

    pub fn can(&self, what: &str) -> bool { self.manifest.can.iter().any(|c| c == what) }

    /// Ask the plugin for something it can do. `app` tells it where it runs, such as {"name":"TurboMusic","platform":"android"}.
    pub fn call(&mut self, what: &str, args: &Value, app: &Value, host: &mut dyn Host) -> Res<Value> {
        let start = Instant::now();
        let mut left = self.limits.thinking;
        let mut fetches = 0;
        self.shared.lock().unwrap().asks.clear();
        let (a, s, p) = (args.to_string(), self.settings.to_string(), app.to_string());
        self.think(&mut left, |c| { let f: Function = js(c, c.globals().get("__call"))?; js(c, f.call::<_, ()>((what, a, s, p))) })?;
        loop {
            let out = self.think(&mut left, |c| js(c, c.globals().get::<_, Option<String>>("__out")))?;
            if let Some(o) = out {
                let v: Value = serde_json::from_str(&o).map_err(|e| Error(e.to_string()))?;
                self.logs(host);
                return match v.get("error") { Some(e) => err(match e.as_str() { Some("null") | None => "the plugin ran out of memory", Some(e) => e }), None => Ok(v["ok"].clone()) };
            }
            let asks = std::mem::take(&mut self.shared.lock().unwrap().asks);
            if !asks.iter().any(|a| a.0 != 0) { for a in &asks { self.log(host, a) } return err("the plugin stopped without an answer"); }
            for ask in asks {
                if start.elapsed() > self.limits.total { return err("the plugin took too long"); }
                if ask.0 == 0 { self.log(host, &ask); continue; }
                let w: Value = serde_json::from_str(&ask.2).unwrap_or_default();
                let answer = if ask.1 == "wait" {
                    let ms = w["ms"].as_f64().unwrap_or(0.0).clamp(0.0, 10_000.0) as u64; host.wait(ms); json!({})
                } else {
                    fetches += 1;
                    let r = if fetches > MAX_FETCHES { err("too many requests") } else { serde_json::from_value(w).map_err(|e| Error(e.to_string())).and_then(|r| fetch(&self.manifest.sites, r, host)) };
                    match r { Ok((u, r)) => json!({ "url": u, "status": r.status, "headers": r.headers, "body": r.body }), Err(e) => json!({ "error": e.0 }) }
                };
                let t = answer.to_string();
                self.think(&mut left, |c| { let f: Function = js(c, c.globals().get("__answer"))?; js(c, f.call::<_, ()>((ask.0, t))) })?;
            }
        }
    }

    fn log(&self, host: &mut dyn Host, a: &(u32, String, String)) { if a.1 == "log" { host.log(&self.manifest.id, serde_json::from_str::<Value>(&a.2).unwrap_or_default()["text"].as_str().unwrap_or("")) } }
    fn logs(&self, host: &mut dyn Host) { let a = std::mem::take(&mut self.shared.lock().unwrap().asks); for x in &a { self.log(host, x) } }

    /// Lets the plugin work, promises included, until it waits for something or its time is up.
    fn think<T>(&self, left: &mut Duration, f: impl FnOnce(&Ctx) -> Res<T>) -> Res<T> {
        let t = Instant::now();
        *self.until.lock().unwrap() = Some(t + *left);
        let (r, stuck) = self.ctx.with(|c| {
            let r = f(&c);
            loop {
                if t.elapsed() > *left { return (r, true) }
                if c.drain_jobs().is_ok() { return (r, t.elapsed() > *left) } // a job that failed: the rest still run
            }
        });
        *self.until.lock().unwrap() = None;
        *left = left.saturating_sub(t.elapsed());
        if stuck || left.is_zero() { return err("the plugin took too long"); }
        r
    }
}

fn fetch(sites: &[String], mut r: Request, host: &mut dyn Host) -> Res<(String, Response)> {
    r.method = r.method.to_ascii_uppercase();
    if !matches!(r.method.as_str(), "GET" | "POST" | "PUT" | "DELETE" | "HEAD" | "PATCH") { return err("not a kind of request"); }
    if r.headers.iter().any(|(k, v)| matches!(k.to_ascii_lowercase().as_str(), "host" | "content-length" | "connection" | "transfer-encoding") || k.is_empty() || (k.clone() + v).bytes().any(|b| b < 32 || b == 127)) { return err("a header that is not allowed"); }
    for _ in 0..=MAX_HOPS {
        let u = allowed(sites, &r.url)?;
        r.url = u.to_string();
        let a = host.fetch(&r).map_err(Error)?;
        if a.body.len() > MAX_BODY { return err("the answer is too large"); }
        let to = a.headers.get("location").filter(|_| matches!(a.status, 301 | 302 | 303 | 307 | 308));
        let Some(to) = to else { return Ok((r.url, a)) };
        let next = u.join(to).map_err(|_| Error("a redirect to nowhere".into()))?;
        if next.host_str() != u.host_str() { r.headers.retain(|k, _| !matches!(k.to_ascii_lowercase().as_str(), "authorization" | "cookie")) }
        if a.status == 303 || (matches!(a.status, 301 | 302) && r.method == "POST") { r.method = "GET".into(); r.body = None }
        r.url = next.to_string();
    }
    err("too many redirects")
}

/// Fetching for a program that has nothing of its own for it (the computer's helper, a server, the example).
#[cfg(feature = "net")]
pub struct Net { agent: ureq::Agent, name: String }
#[cfg(feature = "net")]
impl Net {
    /// `name` is what sites are told is asking, such as "TurboViewer".
    pub fn new(name: &str) -> Net { Net { agent: ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(15))).max_redirects(0).http_status_as_error(false).https_only(true).build().into(), name: name.into() } }
}
#[cfg(feature = "net")]
impl Host for Net {
    fn fetch(&mut self, r: &Request) -> Result<Response, String> {
        let mut b = ureq::http::Request::builder().method(r.method.as_str()).uri(&r.url);
        if !r.headers.keys().any(|k| k.eq_ignore_ascii_case("user-agent")) { b = b.header("User-Agent", &self.name) }
        for (k, v) in &r.headers { b = b.header(k, v) }
        let mut a = self.agent.run(b.body(r.body.clone().unwrap_or_default()).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        let headers = a.headers().iter().filter_map(|(k, v)| Some((k.as_str().to_ascii_lowercase(), v.to_str().ok()?.to_string()))).collect();
        let body = a.body_mut().with_config().limit(MAX_BODY as u64).read_to_string().map_err(|e| e.to_string())?;
        Ok(Response { status: a.status().as_u16(), headers, body })
    }
}
