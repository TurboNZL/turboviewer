//! What the Python helper's tests checked (test/helper_test.py), and what is new in this one. No network outside this computer.
use serde_json::{json, Value};
use std::{cell::RefCell, collections::HashMap, fs, io::{Cursor, Read, Write}, net::{Ipv4Addr, UdpSocket}, path::Path, process::{Child, Command, Stdio}, sync::{Arc, Mutex}, time::Duration};
use tv_helper::{copy, history::History, lan::{self, Pairing, Server, PATH}, link, plugins, release::{self, *}, serve, Res};

fn zipped(version: &str, name: &str, extra: &[(&str, &str)]) -> Vec<u8> {
    let man = json!({ "name": name, "version": version, "background": { "service_worker": "background.js" }, "content_scripts": [{ "js": ["content.js"] }] }).to_string();
    let mut z = zip::ZipWriter::new(Cursor::new(vec![])); let o = zip::write::SimpleFileOptions::default();
    for (n, t) in [("manifest.json", man.as_str()), ("background.js", "bg"), ("content.js", "cs"), ("stats.html", "<html>"), ("stats.js", "js"), ("icons/icon-16.png", "png")].iter().chain(extra) { z.start_file(*n, o).unwrap(); z.write_all(t.as_bytes()).unwrap(); }
    z.finish().unwrap().into_inner()
}
fn api(v: &str, host: &str) -> Value { json!({ "tag_name": format!("v{v}"), "assets": [{ "name": format!("turboviewer-{v}-extension.zip"), "browser_download_url": format!("{host}TurboNZL/turboviewer/x.zip") }] }) }
fn run(folder: &Path, v: &str, zip: Vec<u8>) -> (Res<(String, bool)>, usize) {
    let n = RefCell::new(0); let get = |u: &str, _: u64| -> Res<Vec<u8>> { if u == API { Ok(api(v, "https://github.com/").to_string().into_bytes()) } else { *n.borrow_mut() += 1; Ok(zip.clone()) } };
    let r = install(folder, &get, &mut |_| ()); let n = *n.borrow(); (r, n)
}
fn watch(id: &str, ms: u64) -> Value { json!({ "id": id, "ts": 1_760_000_000_000u64 + id.bytes().map(u64::from).sum::<u64>() * 600_000, "ms": ms, "exact": true, "videoId": format!("v{id}"), "title": format!("Video {id} \"é\""), "channel": "Tech Teardown", "kind": "video", "source": "extension", "strange": { "kept": true } }) }

#[test]
fn versions_and_releases() {
    assert!(is_newer("2026.12.10", "2026.12.9") && !is_newer("2026.12.9", "2026.12.9") && !is_newer("nope", "1") && !is_newer("1..2", "1"));
    assert!(parse_release(&json!({ "tag_name": "v1.2", "draft": true })).is_none() && parse_release(&json!({ "tag_name": "v1.2", "prerelease": true })).is_none());
    assert_eq!(parse_release(&api("1.2", "https://evil.example/")).unwrap().1, None);
    let man: Value = serde_json::from_str(&fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../extension/manifest.json")).unwrap()).unwrap();
    assert_eq!(extension_id(man["key"].as_str().unwrap()).unwrap(), "njlcamlchogdhkehnllagdepbkphbnff");
}
#[test]
fn installs_updates_and_refuses() {
    let d = tempfile::tempdir().unwrap(); let f = d.path().join("extension");
    assert!(plugins::put(&f, &json!("clock"), &json!("{\"id\":\"clock\"}"), &json!("x")).is_err()); // nothing installed yet
    assert_eq!(run(&f, "2026.12.8", zipped("2026.12.8", "TurboViewer", &[])), (Ok(("2026.12.8".into(), true)), 1));
    assert_eq!(fs::read_to_string(f.join("icons/icon-16.png")).unwrap(), "png");
    assert_eq!(run(&f, "2026.12.8", vec![]), (Ok(("2026.12.8".into(), false)), 0)); // nothing newer: no download
    let at = plugins::put(&f, &json!("clock"), &json!("{\"id\":\"clock\"}"), &json!("export default {}")).unwrap(); assert_eq!(at, f.join("plugins/dl/clock"));
    for bad in ["../x", "Clock", "", "a/b", ".x", &"x".repeat(41)] { assert!(plugins::put(&f, &json!(bad), &json!(json!({ "id": bad }).to_string()), &json!("x")).is_err(), "{bad}"); }
    assert!(plugins::put(&f, &json!("clock"), &json!("{\"id\":\"other\"}"), &json!("x")).is_err() && plugins::put(&f, &json!("clock"), &json!("{\"id\":\"clock\"}"), &json!("")).is_err());
    assert!(run(&f, "2026.12.9", zipped("2026.12.9", "TurboViewer", &[])).0.unwrap().1); assert_eq!(folder_version(&f).unwrap(), "2026.12.9");
    assert_eq!(fs::read_to_string(at.join("index.js")).unwrap(), "export default {}"); // an update leaves plugins alone
    plugins::drop(&f, &json!("clock")).unwrap(); assert!(!at.exists()); plugins::drop(&f, &json!("clock")).unwrap();
    for bad in [zipped("2027.1.0", "Other", &[]), zipped("2027.1.1", "TurboViewer", &[]), zipped("2027.1.0", "TurboViewer", &[("../escape.js", "x")]), b"not a zip".to_vec()] { assert!(run(&f, "2027.1.0", bad).0.is_err()); }
    assert_eq!(folder_version(&f).unwrap(), "2026.12.9"); assert!(!d.path().join("escape.js").exists());
    let other = d.path().join("mine"); fs::create_dir(&other).unwrap(); fs::write(other.join("notes.txt"), "mine").unwrap(); assert!(folder_version(&other).is_err());
}
#[test]
fn the_safety_copy_never_loses_the_big_one() {
    let d = tempfile::tempdir().unwrap(); let f = d.path().join("history"); let b = |n: usize| json!({ "format": "turboviewer-backup", "version": 2, "watches": (0..n).map(|i| json!({ "id": i })).collect::<Vec<_>>() }).to_string(); let day = 86_400_000.0;
    assert_eq!(copy::mirror(&b(0), &f, day).unwrap()["saved"], false); assert_eq!(copy::mirror(&b(100), &f, 20_000.0 * day).unwrap(), json!({ "saved": true, "count": 100 })); assert_eq!(copy::peek(&f)["count"], 100);
    copy::mirror(&b(10), &f, 20_001.0 * day).unwrap(); let names: Vec<String> = fs::read_dir(&f).unwrap().map(|f| f.unwrap().file_name().into_string().unwrap()).collect();
    assert!(names.iter().any(|n| n.starts_with("turboviewer-history-shrunk-")) && names.contains(&"turboviewer-history-2024-10-04.json".to_string()), "{names:?}"); assert_eq!(copy::peek(&f)["count"], 10);
    for bad in ["nope", "{\"format\":\"x\",\"watches\":[]}", "{\"format\":\"turboviewer-backup\",\"watches\":\"no\"}"] { assert!(copy::mirror(bad, &f, day).is_err()); }
    #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; assert_eq!(fs::metadata(f.join(copy::LATEST)).unwrap().permissions().mode() & 0o777, 0o600); }
    let long = "é\"".repeat(500_000); let l = copy::parts(&long); assert!(l.len() > 3 && l.iter().all(|p| p.len() <= 400_000)); assert_eq!(l.concat(), long);
}
#[test]
fn the_history_keeps_every_record_as_it_came() {
    let d = tempfile::tempdir().unwrap(); let mut h = History::open(d.path()).unwrap(); let mut l: Vec<Value> = (0..3000).map(|i| watch(&format!("w{i}"), 60_000)).collect(); l.push(json!({ "id": "odd", "ts": 5, "what": "no version of this knows it" }));
    assert_eq!(h.call("moveIn", &json!([l])).unwrap(), 3001); let ask: Vec<Value> = l.iter().map(|w| json!([w["id"], w["ms"]])).collect(); assert_eq!(h.call("missing", &json!([ask])).unwrap(), json!([]));
    assert_eq!(h.call("missing", &json!([[["w1", 60_001], ["gone", 1], ["w2", 1]]])).unwrap(), json!(["w1", "gone"]));
    // moving in again changes nothing, a longer one wins, a shorter one does not
    assert_eq!(h.call("moveIn", &json!([l])).unwrap(), 0); assert_eq!(h.call("moveIn", &json!([[watch("w1", 5), watch("w2", 90_000)]])).unwrap(), 1);
    let (mut all, mut at, mut pages) = (vec![], Value::Null, 0); loop { let mut p = h.call("watchesPage", &json!([at])).unwrap(); assert!(p.to_string().len() < 900_000); assert_eq!(p["total"], 3001); all.append(p["items"].as_array_mut().unwrap()); pages += 1; at = p["next"].take(); if at.is_null() { break; } }
    assert!(pages > 1); assert_eq!(all.len(), 3001); assert_eq!(all[0], l[3000]); assert!(all.contains(&l[1]) && all.contains(&watch("w2", 90_000)));
    // the rules see it, and what they change is written down
    assert_eq!(h.call("core", &json!(["groups", {}])).unwrap()["count"], 3000); h.call("core", &json!(["assign", { "to": "Work" }])).unwrap(); drop(h);
    let mut h = History::open(d.path()).unwrap(); let b: Value = serde_json::from_str(&h.backup().unwrap()).unwrap(); let b = b["watches"].as_array().unwrap(); assert_eq!(b.len(), 3001); assert_eq!(b.iter().filter(|w| w["account"] == "Work" && w["strange"]["kept"] == true).count(), 3000); assert!(b.contains(&l[3000]));
    // half a list is never kept
    assert!(h.call("putWatches", &json!([[watch("new", 1), { "ts": 1 }]])).is_err()); assert_eq!(h.count().unwrap(), 3001);
    // another browser's helper writes: this one's rules know
    let mut o = History::open(d.path()).unwrap(); o.call("removeWatches", &json!([["w5"]])).unwrap(); o.call("putWatches", &json!([[watch("later", 9_000)]])).unwrap(); o.call("removeWatches", &json!([["w6"]])).unwrap(); assert_eq!(h.call("core", &json!(["groups", {}])).unwrap()["count"], 2999);
    assert!(h.call("setMeta", &json!(["~pairing", 1])).is_err()); h.call("setMeta", &json!(["profiles", ["Me"]])).unwrap(); assert_eq!(o.call("getMeta", &json!(["profiles"])).unwrap()["value"], json!(["Me"])); assert_eq!(o.call("getMeta", &json!(["none"])).unwrap()["value"], Value::Null);
}
#[test]
fn the_rules_know_each_new_watch_and_keep_the_clock() {
    let d = tempfile::tempdir().unwrap(); let (mut a, mut b) = (History::open(d.path()).unwrap(), History::open(d.path()).unwrap()); let now = 1_760_000_000_000u64 + 900 * 600_000;
    a.ask("tz", json!({ "tz": [[0, 7_200_000]] })).unwrap(); a.call("putWatches", &json!([[watch("a", 60_000)]])).unwrap();
    let seen = |h: &mut History| h.ask("screen", json!({ "name": "stats", "now": now, "kept": {}, "app": {} })).unwrap()["sections"].to_string();
    let one = seen(&mut a); a.call("putWatches", &json!([[watch("b", 60_000)]])).unwrap(); let two = seen(&mut a); assert_ne!(one, two);
    // read from the file by another program with the same clock: the same screen; and what that one writes shows here, the clock kept
    b.ask("tz", json!({ "tz": [[0, 7_200_000]] })).unwrap(); assert_eq!(seen(&mut b), two); b.call("putWatches", &json!([[watch("c", 60_000)]])).unwrap(); let three = seen(&mut b); assert_eq!(seen(&mut a), three);
}

#[test]
fn finds_a_phone_that_answers() {
    let phone = UdpSocket::bind("127.0.0.1:0").unwrap(); let port = phone.local_addr().unwrap().port();
    std::thread::spawn(move || { let mut b = [0; 64]; for _ in 0..2 { let (n, a) = phone.recv_from(&mut b).unwrap(); assert_eq!(&b[..n], b"TVSYNC?"); phone.send_to(json!({ "tv": 1, "name": "Pixel 8 <script>", "port": 8765 }).to_string().as_bytes(), a).unwrap(); } });
    let me = [Ipv4Addr::LOCALHOST]; assert!(lan::probe(&me, port, Duration::from_millis(300), false, &lan::home).is_empty());
    let f = lan::probe(&me, port, Duration::from_millis(600), false, &|_| true); assert_eq!(f.into_iter().collect::<Vec<_>>(), [("127.0.0.1:8765".to_string(), "Pixel 8 script".to_string())]);
    assert!(lan::home("192.168.1.5".parse().unwrap()) && !lan::home("8.8.8.8".parse().unwrap()) && !lan::home(Ipv4Addr::LOCALHOST));
}
fn ask(port: u16, method: &str, path: &str, body: Option<&str>) -> Option<(u16, String)> { lan::request(&format!("127.0.0.1:{port}"), method, path, body, Duration::from_secs(2), Duration::from_secs(20)) }
#[test]
fn pairing_gives_the_code_only_after_a_yes() {
    let told = Arc::new(Mutex::new(vec![])); let t = told.clone(); let p = Pairing::open(&[0], "{\"sealed\":1}".into(), "Desk".into(), Arc::new(move |v| t.lock().unwrap().push(v))).unwrap(); let port = p.server.port;
    let get = |path: &str| serde_json::from_str::<Value>(&ask(port, "GET", &format!("{PATH}{path}"), None).unwrap().1).unwrap();
    assert_eq!(get(""), json!({ "sealed": 1 })); assert_eq!(get("/hello"), json!({ "tv": 1, "name": "Desk", "open": true })); assert_eq!(get("/ask")["state"], "none"); assert_eq!(ask(port, "GET", "/other", None).unwrap().0, 404);
    ask(port, "POST", &format!("{PATH}/ask"), Some("{\"device\":\"Pixel <8>\"}")).unwrap(); assert_eq!(get("/ask"), json!({ "state": "waiting" })); p.reply(true, "ABCD-EFGH-JKMN"); assert_eq!(get("/ask"), json!({ "state": "yes", "code": "ABCD-EFGH-JKMN" })); p.reply(false, "x"); assert_eq!(get("/ask"), json!({ "state": "no" }));
    let big = "x".repeat(3_000_000); assert_eq!(ask(port, "POST", PATH, Some(&big)).unwrap().0, 200); assert_eq!(*told.lock().unwrap(), [json!({ "type": "asking", "name": "Pixel 8" }), json!({ "type": "received", "json": big })]);
    // a web page in the browser is refused
    let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap(); s.write_all(format!("POST {PATH}/ask HTTP/1.1\r\nOrigin: https://evil.example\r\nContent-Length: 2\r\n\r\n{{}}").as_bytes()).unwrap(); let mut r = String::new(); s.read_to_string(&mut r).unwrap(); assert!(r.starts_with("HTTP/1.1 403"));
    drop(p); std::thread::sleep(Duration::from_millis(200)); assert!(Server::open(port, Arc::new(|_, _, _, _| (200, String::new()))).is_ok(), "the port is free again");
}
#[test]
fn linked_devices_sync_both_ways() {
    let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap()); let make = |d: &Path, w: &[&str]| { let mut h = History::open(d).unwrap(); h.put(&w.iter().map(|i| watch(i, 60_000)).collect::<Vec<_>>(), false).unwrap(); Arc::new(Mutex::new(h)) };
    let (desk, phone) = (make(a.path(), &["both", "desk"]), make(b.path(), &["both", "phone"])); let (di, pi) = (link::id(&mut desk.lock().unwrap()).unwrap(), link::id(&mut phone.lock().unwrap()).unwrap());
    let key = "ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2"; let heard = Arc::new(Mutex::new(vec![])); let t = heard.clone(); let s = Server::open(0, link::answers(phone.clone(), Arc::new(move |n| t.lock().unwrap().push(n)))).unwrap();
    let peer = |id: &str, name: &str, key: &str, kind: &str| json!([{ "id": id, "name": name, "key": key, "kind": kind, "address": format!("http://127.0.0.1:{}", s.port), "last": 0 }]);
    let set = |h: &link::Shared, v: Value| h.lock().unwrap().set_meta("pairedDevices", &v).unwrap(); let n = |h: &link::Shared| h.lock().unwrap().count().unwrap();
    // a stranger learns nothing and changes nothing, nor does someone with the wrong key
    set(&desk, peer(&pi, "Phone", key, "phone")); assert_eq!(ask(s.port, "GET", &format!("{PATH}/link/hello?id={di}"), None).unwrap().0, 404);
    set(&phone, peer(&di, "Desk", "ABCD-EFGH-JKMN-PQRS-TUVW-XYZ3", "computer")); assert!(link::sync(&desk, &pi).is_err()); assert_eq!((n(&desk), n(&phone)), (2, 2));
    set(&phone, peer(&di, "Desk", key, "computer")); assert_eq!(link::sync(&desk, &pi).unwrap().1, 1); assert_eq!((n(&desk), n(&phone)), (3, 3)); assert_eq!(*heard.lock().unwrap(), [1]);
    // by itself afterwards: only when it is due
    let mut tried = HashMap::new(); phone.lock().unwrap().put(&[json!({ "id": "fresh", "ts": tv_helper::now(), "ms": 60_000, "videoId": "x", "title": "Fresh", "channel": "C", "exact": true })], false).unwrap();
    assert_eq!(link::round(&desk, &mut tried).unwrap(), 0); let mut l = desk.lock().unwrap().meta("pairedDevices").unwrap().unwrap(); assert_eq!(l[0]["key"], key); assert!(l[0]["last"].as_f64().unwrap() > 0.0);
    l[0]["last"] = json!(tv_helper::now() - 600_000.0); l[0]["address"] = json!(format!("http://127.0.0.1:{}", s.port)); set(&desk, l); tried.clear(); assert_eq!(link::round(&desk, &mut tried).unwrap(), 1); assert_eq!(n(&desk), 4);
}

struct Line(Child);
impl Line {
    fn new(dir: &Path) -> Line { Line(Command::new(env!("CARGO_BIN_EXE_turboviewer-helper")).arg("chrome-extension://x/").env("XDG_DATA_HOME", dir).env("LOCALAPPDATA", dir).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap()) }
    fn say(&mut self, v: Value) { let b = v.to_string(); let i = self.0.stdin.as_mut().unwrap(); i.write_all(&(b.len() as u32).to_ne_bytes()).unwrap(); i.write_all(b.as_bytes()).unwrap(); i.flush().unwrap(); }
    fn hear(&mut self) -> Value { let o = self.0.stdout.as_mut().unwrap(); let v = serve::read(o).unwrap().expect("an answer"); assert!(v.to_string().len() < 1024 * 1024, "too long for a browser"); v }
    fn ask(&mut self, v: Value) -> Value { self.say(v); self.hear() }
    fn close(mut self) { drop(self.0.stdin.take()); assert!(self.0.wait().unwrap().success()); }
}
#[test]
fn over_a_real_pipe() {
    let d = tempfile::tempdir().unwrap(); let mut l = Line::new(d.path()); let h = l.ask(json!({ "type": "hello" })); assert_eq!((h["helper"].as_u64(), h["version"].as_str()), (Some(7), Some("")));
    let text = json!({ "format": "turboviewer-backup", "version": 2, "watches": [{ "id": "a", "pad": "x\"é".repeat(400_000) }] }).to_string(); assert_eq!(l.ask(json!({ "type": "mirror", "json": text })), json!({ "saved": true, "count": 1, "type": "mirrored" })); assert_eq!(l.ask(json!({ "type": "peek" }))["count"], 1);
    l.say(json!({ "type": "fetch" })); let mut got = String::new(); loop { let m = l.hear(); if m["type"] == "fetched" { break; } got += m["data"].as_str().unwrap(); } assert_eq!(got, text);
    assert_eq!(l.ask(json!({ "type": "nonsense" }))["type"], "error"); assert!(!Path::new(d.path()).join("turboviewer/history.db").exists(), "an older extension leaves no history file");
    assert_eq!(l.ask(json!({ "type": "db", "n": 4, "op": "moveIn", "args": [[watch("a", 1000)]] })), json!({ "type": "db", "value": 1, "n": 4 })); assert_eq!(l.ask(json!({ "type": "db", "n": 5, "op": "bad" }))["n"], 5);
    // a long answer comes in parts
    let long = "p\"é".repeat(400_000); l.ask(json!({ "type": "db", "n": 6, "op": "setMeta", "args": ["long", long] })); l.say(json!({ "type": "db", "n": 7, "op": "getMeta", "args": ["long"] })); let mut t = String::new(); loop { let m = l.hear(); assert_eq!((m["type"].as_str(), m["n"].as_u64()), (Some("part"), Some(7))); t += m["data"].as_str().unwrap(); if m["i"].as_u64().unwrap() + 1 == m["of"].as_u64().unwrap() { break; } } assert_eq!(serde_json::from_str::<Value>(&t).unwrap()["value"]["value"], long);
    // the lasting server gives the port to a pairing screen in another browser, and takes it back
    assert_eq!(l.ask(json!({ "type": "stay", "name": "Desk" }))["type"], "staying"); std::thread::sleep(Duration::from_millis(900)); let Some((200, t)) = ask(lan::PORT, "GET", &format!("{PATH}/hello"), None) else { panic!("not listening (is port {} taken?)", lan::PORT) }; assert_eq!(serde_json::from_str::<Value>(&t).unwrap(), json!({ "tv": 1, "name": "Desk", "open": false }));
    let mut o = Line::new(d.path()); assert_eq!(o.ask(json!({ "type": "listen", "sealed": "{}", "name": "Desk", "parts": true }))["port"], lan::PORT); assert_eq!(serde_json::from_str::<Value>(&ask(lan::PORT, "GET", &format!("{PATH}/hello"), None).unwrap().1).unwrap()["open"], true);
    let big = "y".repeat(2_000_000); let b = big.clone(); let sent = std::thread::spawn(move || ask(lan::PORT, "POST", PATH, Some(&b)).unwrap().0); let mut t = String::new(); while { let m = o.hear(); t += m["data"].as_str().unwrap(); m["i"].as_u64().unwrap() + 1 < m["of"].as_u64().unwrap() } {} assert_eq!(serde_json::from_str::<Value>(&t).unwrap(), json!({ "type": "received", "json": big }));
    assert_eq!(sent.join().unwrap(), 200); o.close(); std::thread::sleep(Duration::from_millis(1500)); assert_eq!(serde_json::from_str::<Value>(&ask(lan::PORT, "GET", &format!("{PATH}/hello"), None).unwrap().1).unwrap()["open"], false); l.close(); let _ = release::PROGRAM;
}
#[test]
fn an_installer_hands_over_a_backup() {
    let d = tempfile::tempdir().unwrap(); let f = d.path().join("b.json"); std::fs::write(&f, json!({ "format": "turboviewer-backup", "version": 2, "watches": [watch("a", 1000), watch("b", 2000)] }).to_string()).unwrap();
    let take = |f: &Path| { let o = Command::new(env!("CARGO_BIN_EXE_turboviewer-helper")).arg("--take").arg(f).env("XDG_DATA_HOME", d.path()).env("LOCALAPPDATA", d.path()).output().unwrap(); (o.status.success(), String::from_utf8(o.stdout).unwrap().trim().to_string()) };
    assert_eq!(take(&f), (true, "2".into())); assert_eq!(take(&f), (true, "0".into()), "twice adds nothing"); assert!(!take(&d.path().join("none.json")).0);
}
