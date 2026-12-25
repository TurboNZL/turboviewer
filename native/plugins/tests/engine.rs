use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::time::Duration;
use turbo_plugins::*;

#[derive(Default)]
struct Fake { asked: Vec<Request>, answers: Vec<(&'static str, Response)>, logs: Vec<String>, waited: u64 }
impl Host for Fake {
    fn fetch(&mut self, r: &Request) -> Result<Response, String> { self.asked.push(r.clone()); self.answers.iter().find(|a| r.url.starts_with(a.0)).map(|a| a.1.clone()).ok_or_else(|| "no connection".into()) }
    fn wait(&mut self, ms: u64) { self.waited += ms }
    fn log(&mut self, p: &str, t: &str) { self.logs.push(format!("{p}: {t}")) }
}
fn ok(body: &str) -> Response { Response { status: 200, body: body.into(), ..Default::default() } }
fn to(url: &str) -> Response { Response { status: 302, headers: BTreeMap::from([("location".into(), url.into())]), ..Default::default() } }
fn make(extra: &str, body: &str) -> String { format!("plugin({{ id: 't', name: 'T', version: '1', api: 3, sites: ['a.example', '*.b.example'], {extra} can: {{ async go(ask, host) {{ {body} }} }} }})") }
fn quick() -> Limits { Limits { thinking: Duration::from_millis(400), ..Limits::default() } }
fn go(body: &str, h: &mut Fake) -> Result<Value, Error> { Plugin::load_with(&make("", body), quick())?.call("go", &json!({ "n": 2 }), &json!({ "name": "App" }), h) }

#[test]
fn answers_and_fetches() {
    let mut h = Fake { answers: vec![("https://a.example/x?q=a+b%26", ok("{\"v\":40}"))], ..Default::default() };
    assert_eq!(go("const r = await host.fetch('https://a.example/x?' + new URLSearchParams({ q: 'a b&' })); host.log('hi', r.status); await host.wait(50); return (await r.json()).v + ask.n + host.app.name", &mut h).unwrap(), json!("42App"));
    assert_eq!((h.logs, h.waited), (vec!["t: hi 200".to_string()], 50));
    let mut h = Fake::default();
    assert_eq!(go("const a = await Promise.all([1, 2, 3].map(async (n) => { try { await host.fetch('https://a.example/' + n) } catch (e) { return e.message } })); return a", &mut h).unwrap(), json!(["no connection", "no connection", "no connection"]));
    assert_eq!(h.asked.len(), 3);
}

#[test]
fn only_the_sites_it_named() {
    for bad in ["https://evil.example/", "http://a.example/", "https://a.example:8443/", "https://u:p@a.example/", "https://a.example.evil.example/", "https://xb.example/", "https://b.example/", "file:///etc/passwd", "https://127.0.0.1/", "/x"] {
        let mut h = Fake::default();
        assert!(go(&format!("await host.fetch('{bad}')"), &mut h).is_err(), "{bad}");
        assert!(h.asked.is_empty(), "{bad} was asked for");
    }
    assert!(allowed(&["*.b.example".into()], "https://deep.x.b.example/").is_ok());
    // a redirect counts as asking
    let mut h = Fake { answers: vec![("https://a.example/", to("https://evil.example/"))], ..Default::default() };
    assert_eq!(go("await host.fetch('https://a.example/')", &mut h).unwrap_err().0, "this plugin did not ask for evil.example");
    // one to its own other site is followed, without the first site's key
    let mut h = Fake { answers: vec![("https://a.example/", to("https://c.b.example/z")), ("https://c.b.example/z", ok("fine"))], ..Default::default() };
    assert_eq!(go("const r = await host.fetch('https://a.example/', { headers: { Authorization: 'k' } }); return [r.url, await r.text()]", &mut h).unwrap(), json!(["https://c.b.example/z", "fine"]));
    assert!(h.asked[0].headers.contains_key("Authorization") && h.asked[1].headers.is_empty());
    let mut h = Fake { answers: vec![("https://a.example/", to("https://a.example/"))], ..Default::default() };
    assert_eq!(go("await host.fetch('https://a.example/')", &mut h).unwrap_err().0, "too many redirects");
    for head in ["{ Host: 'x' }", "{ X: 'a\\r\\nY: b' }"] { assert!(go(&format!("await host.fetch('https://a.example/', {{ headers: {head} }})"), &mut Fake::default()).is_err()); }
}

#[test]
fn cannot_hang_or_eat_the_app() {
    for bad in ["for (;;) {}", "for (;;) await 0"] { assert_eq!(go(bad, &mut Fake::default()).unwrap_err().0, "the plugin took too long", "{bad}"); }
    // which limit it meets first depends on how fast the computer is
    let why = go("const f = () => Promise.resolve().then(f); await f()", &mut Fake::default()).unwrap_err().0;
    assert!(["the plugin ran out of memory", "the plugin took too long"].contains(&why.as_str()), "{why}");
    assert!(go("const a = []; for (;;) a.push(new Array(10000).fill('x'.repeat(100) + a.length))", &mut Fake::default()).is_err());
    assert!(go("const f = () => f() + 1; return f()", &mut Fake::default()).is_err());
    assert_eq!(go("await new Promise(() => {})", &mut Fake::default()).unwrap_err().0, "the plugin stopped without an answer");
    assert!(go("for (let i = 0; i < 100; i++) await host.fetch('https://a.example/')", &mut Fake { answers: vec![("https://a.example/", ok(""))], ..Default::default() }).unwrap_err().0.contains("too many"));
    assert!(Plugin::load_with("for (;;) {}", quick()).is_err());
    // it is still usable after a question went wrong
    let mut p = Plugin::load_with(&make("", "if (ask.bad) for (;;) {} return 1"), quick()).unwrap();
    assert!(p.call("go", &json!({ "bad": true }), &json!({}), &mut Fake::default()).is_err());
    assert_eq!(p.call("go", &json!({}), &json!({}), &mut Fake::default()).unwrap(), json!(1));
}

#[test]
fn has_the_language_and_nothing_else() {
    assert_eq!(go("return ['fetch', 'require', 'process', 'os', 'std', 'XMLHttpRequest', 'window', 'document', 'WebSocket', 'Deno', 'load'].filter((k) => k in globalThis)", &mut Fake::default()).unwrap(), json!([]));
    assert!(go("return await import('fs')", &mut Fake::default()).is_err());
}

#[test]
fn says_what_is_wrong_with_it() {
    let why = |s: &str| Plugin::load(s).err().map(|e| e.0).unwrap_or_default();
    assert!(why("1").contains("never called plugin"));
    assert!(why("plugin({ id: 't' })").contains("description is not right"));
    assert!(why("syntax error").len() > 5);
    let p = |x: &str| why(&format!("plugin(Object.assign({{ id: 't', name: 'T', version: '1', api: 3, can: {{ go() {{}} }} }}, {x}))"));
    assert_eq!(p("{}"), "");
    assert!(p("{ api: 2 }").contains("version 2"));
    for s in ["*", "*.com:80", "https://a.example", "10.0.0.1", "localhost", "A.example", ""] { assert!(p(&format!("{{ sites: ['{s}'] }}")).contains("site name"), "{s}"); }
    assert!(p("{ id: '../x' }").contains("id"));
    assert!(p("{ can: {} }").contains("does nothing"));
}

#[test]
fn settings_and_memory() {
    let mut p = Plugin::load(&make("settings: [{ id: 'on', kind: 'switch', name: 'On', default: true }, { id: 'q', kind: 'choice', name: 'Q', default: 'a', options: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }],", "host.store.set('n', (host.store.get('n') || 0) + 1); try { host.settings.on = 5 } catch {} return [host.settings.on, host.settings.q, host.store.get('n')]")).unwrap();
    let mut h = Fake::default();
    assert_eq!(p.call("go", &json!({}), &json!({}), &mut h).unwrap(), json!([true, "a", 1]));
    p.set_settings(&json!({ "on": false, "q": "nope", "other": 1 }));
    assert_eq!(p.settings(), &json!({ "on": false, "q": "a" }));
    let m = p.changed_memory().unwrap();
    assert!(p.changed_memory().is_none());
    let mut again = Plugin::load(&make("", "return host.store.get('n')")).unwrap();
    again.set_memory(m);
    assert_eq!(again.call("go", &json!({}), &json!({}), &mut h).unwrap(), json!(1));
    assert!(again.call("constructor", &json!({}), &json!({}), &mut h).is_err());
}

#[test]
fn the_real_ones_against_saved_answers() {
    let read = |n: &str| Plugin::load(&std::fs::read_to_string(format!("{}/../../plugins/v3/{n}.js", env!("CARGO_MANIFEST_DIR"))).unwrap()).unwrap();
    let mut l = read("lrclib");
    let get = "https://lrclib.net/api/get?"; let search = "https://lrclib.net/api/search?";
    let ask = json!({ "artist": "A", "title": "S", "duration": 200 });
    let mut run = |exact: Response, list: &str| { let list = ok(list); let mut h = Fake { answers: vec![(get, exact), (search, list)], ..Default::default() }; (l.call("lyrics", &ask, &json!({}), &mut h).unwrap(), h.asked.len()) };
    // timed and exact: no search. Exact without timing: a timed record of the same length wins; one much longer does not
    assert_eq!(run(ok(r#"{"syncedLyrics":"[00:01]a","plainLyrics":"a"}"#), "[]"), (json!({ "synced": "[00:01]a", "plain": "a", "instrumental": false, "source": "LRCLIB" }), 1));
    assert_eq!(run(ok(r#"{"plainLyrics":"a","duration":200}"#), r#"[{"plainLyrics":"b","duration":200},{"syncedLyrics":"[00:02]c","duration":202}]"#).0["synced"], "[00:02]c");
    assert_eq!(run(Response { status: 404, ..Default::default() }, r#"[{"syncedLyrics":"[00:02]c","duration":300}]"#).0, Value::Null);
    assert_eq!(run(ok(r#"{"instrumental":true}"#), r#"[{"plainLyrics":"words","duration":199}]"#).0["plain"], "words");
    let mut g = read("genius");
    let hits = r#"{"response":{"sections":[{"hits":[{"type":"song","result":{"url":"https://genius.com/Other-s-lyrics","title":"S","primary_artist":{"name":"Other"}}},{"type":"song","result":{"url":"https://genius.com/Ye-s-lyrics","title":"S (Ft. B)","primary_artist":{"name":"Ye"}}}]}]}}"#;
    let mut h = Fake { answers: vec![("https://genius.com/api/search/song?", ok(hits))], ..Default::default() };
    assert_eq!(g.call("songPage", &json!({ "title": "S", "artists": ["Kanye West", "Ye"] }), &json!({}), &mut h).unwrap()["url"], "https://genius.com/Ye-s-lyrics");
    let mut h = Fake { answers: vec![("https://genius.com/", Response { status: 403, ..Default::default() })], ..Default::default() };
    assert_eq!(g.call("songPage", &json!({ "title": "Surreal", "artists": ["Don toliver"] }), &json!({}), &mut h).unwrap(), json!({ "url": "https://genius.com/Don-toliver-surreal-lyrics", "title": "Surreal", "artist": "Don toliver", "sure": false }));
}
