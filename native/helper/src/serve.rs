//! Native messaging: 4 bytes of length, then JSON, both ways. A message with an `n` gets its answer with the same `n`.
use crate::{copy, files, history::History, lan::{self, Pairing, Server, PORT}, link::{self, hold, Shared}, now, plugins, release, Res, HELPER_VERSION};
use serde_json::{json, Value};
use std::{collections::HashMap, fs, io::{Read, Write}, path::PathBuf, sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex}, thread, time::Duration};

const MOST: u32 = 400_000_000;
pub fn read(s: &mut dyn Read) -> Res<Option<Value>> {
    let mut n = [0u8; 4]; if s.read_exact(&mut n).is_err() { return Ok(None); } let n = u32::from_ne_bytes(n); if n > MOST { return Err("Message too large.".into()); }
    let mut b = vec![0; n as usize]; if s.read_exact(&mut b).is_err() { return Ok(None); } serde_json::from_slice(&b).map(Some).map_err(|_| "A message could not be read.".into())
}
type Out = Arc<Mutex<Box<dyn Write + Send>>>;
#[derive(Clone)] struct Mouth(Out);
impl Mouth {
    fn raw(&self, v: &Value) { let b = v.to_string(); let mut o = self.0.lock().unwrap_or_else(|e| e.into_inner()); let _ = o.write_all(&(b.len() as u32).to_ne_bytes()).and_then(|_| o.write_all(b.as_bytes())).and_then(|_| o.flush()); }
    /// The browser closes the line on a message over 1 MB, so a longer answer goes as `part`s of its JSON (the extension puts them together again).
    fn say(&self, v: Value) { let t = v.to_string(); if t.len() < 900_000 { return self.raw(&v); } let l = copy::parts(&t); for (i, p) in l.iter().enumerate() { self.raw(&json!({ "type": "part", "n": v["n"], "i": i, "of": l.len(), "data": p })); } }
}

/// While the browser runs: listens on the home network, goes round the linked phones, writes the safety copy. One helper has the port; when that browser
/// closes, another one's takes it, and it is let go while a pairing screen needs it.
fn stay(h: Shared, mouth: Mouth, end: Arc<AtomicBool>) {
    let told = { let m = mouth.clone(); Arc::new(move |n: u64| m.raw(&json!({ "type": "changed", "added": n }))) as Arc<dyn Fn(u64) + Send + Sync> };
    let mut server: Option<Server> = None; let mut tried = HashMap::new(); let (mut next, mut copied) = (now() + 5_000.0, now() - 3_000_000.0);
    while !end.load(Ordering::SeqCst) {
        let pairing = hold(&h).meta("~pairing").ok().flatten().and_then(|v| v.as_f64()).is_some_and(|t| t > now());
        if pairing { server = None; } else if server.is_none() { server = Server::open(PORT, link::answers(h.clone(), told.clone())).ok(); }
        if server.is_some() && now() >= next { next = now() + 60_000.0; if let Ok(n) = link::round(&h, &mut tried) { if n > 0 { told(n); } } if now() - copied > 3_600_000.0 { copied = now(); let _ = hold(&h).safety_copy(&files::hist_dir()); } }
        thread::sleep(Duration::from_millis(500));
    }
}

fn os_name() -> String { fs::read_to_string("/etc/os-release").unwrap_or_default().lines().find_map(|l| l.strip_prefix("NAME=")).unwrap_or("").trim_matches(['"', '\'', ' ']).chars().take(30).collect() }
const BROWSERS: [(&str, &str); 11] = [("helium", "Helium"), ("thorium", "Thorium"), ("cromite", "Cromite"), ("brave", "Brave"), ("vivaldi", "Vivaldi"), ("opera", "Opera"), ("msedge", "Edge"), ("edge", "Edge"), ("ungoogled", "Chromium"), ("chromium", "Chromium"), ("chrome", "Chrome")];
/// Which browser started this, from the parent programs' names (Helium tells pages it is Chrome). Only a known name is given on, never a path.
fn browser() -> &'static str {
    let mut pid = "self".to_string();
    for _ in 0..5 {
        let Some(up) = fs::read_to_string(format!("/proc/{pid}/stat")).ok().and_then(|s| s.rsplit_once(')').and_then(|(_, r)| r.split_whitespace().nth(1).map(Into::into))) else { break }; pid = up;
        let exe = fs::read_link(format!("/proc/{pid}/exe")).map(|p| p.to_string_lossy().to_lowercase()).unwrap_or_default(); let cmd = fs::read(format!("/proc/{pid}/cmdline")).unwrap_or_default(); let cmd = String::from_utf8_lossy(cmd.split(|b| *b == 0).next().unwrap_or(&[])).to_lowercase();
        if let Some((_, n)) = BROWSERS.iter().find(|(k, _)| exe.contains(k) || cmd.contains(k)) { return n; }
    }
    ""
}
pub fn status() -> Value {
    let e = files::ext_dir(); let v = release::folder_version(&e).unwrap_or_else(|e| format!("unknown ({e})"));
    json!({ "type": "hello", "helper": HELPER_VERSION, "folder": e.display().to_string(), "version": v, "distro": os_name(), "os": std::env::consts::OS, "browser": browser() })
}

pub fn serve(input: &mut dyn Read, out: Box<dyn Write + Send>) {
    let mouth = Mouth(Arc::new(Mutex::new(out))); let end = Arc::new(AtomicBool::new(false)); let mut kept: Option<Shared> = None; let mut pairing: Option<Pairing> = None; let mut staying = false;
    let ext = files::ext_dir(); let hist = files::hist_dir();
    let history = |kept: &mut Option<Shared>| -> Res<Shared> { if kept.is_none() { *kept = Some(Arc::new(Mutex::new(History::open(&files::data_dir())?))); } kept.clone().ok_or_else(|| "no history".into()) };
    // only an existing history file is told about a pairing: the file is not made for that
    let shares = |kept: &mut Option<Shared>, until: f64| { if kept.is_some() || files::data_dir().join("history.db").exists() { if let Ok(h) = history(kept) { let _ = hold(&h).set_meta("~pairing", &json!(until)); } } };
    loop {
        let m = match read(input) { Ok(Some(m)) => m, Ok(None) => break, Err(e) => { mouth.raw(&json!({ "type": "error", "msg": e })); break } };
        let n = m["n"].clone(); let r: Res<Value> = (|| Ok(match m["type"].as_str().unwrap_or("") {
            "hello" => status(),
            "install" => { let (v, done) = release::install(&ext, &release::get, &mut |s| mouth.raw(&json!({ "type": "step", "msg": s })))?; let _ = release::update_self(&ext); json!({ "type": "done", "version": v, "installed": done, "folder": ext.display().to_string() }) }
            "db" => { let h = history(&mut kept)?; let v = hold(&h).call(m["op"].as_str().unwrap_or(""), &m["args"])?; json!({ "type": "db", "value": v }) }
            "stay" => { let h = history(&mut kept)?; if let Some(s) = m["name"].as_str() { hold(&h).set_meta("computerName", &json!(lan::tidy(s, "A computer")))?; } if !staying { staying = true; let (o, e) = (mouth.clone(), end.clone()); thread::spawn(move || stay(h, o, e)); } json!({ "type": "staying" }) }
            "sync" => { let h = history(&mut kept)?; let (o, id, n) = (mouth.clone(), m["id"].as_str().unwrap_or("").to_string(), n.clone()); thread::spawn(move || o.raw(&match link::sync(&h, &id) { Ok((name, added)) => json!({ "type": "synced", "n": n, "name": name, "added": added }), Err(e) => json!({ "type": "error", "n": n, "msg": e }) })); Value::Null }
            "mirror" => { let mut v = copy::mirror(m["json"].as_str().unwrap_or(""), &hist, now())?; v["type"] = json!("mirrored"); v }
            "peek" => { let mut v = copy::peek(&hist); v["type"] = json!("history"); v }
            "fetch" => { let t = fs::read_to_string(hist.join(copy::LATEST)).map_err(|_| "There is no safety copy.")?; let l = copy::parts(&t); for (i, p) in l.iter().enumerate() { mouth.raw(&json!({ "type": "chunk", "i": i, "of": l.len(), "data": p })); } json!({ "type": "fetched", "chunks": l.len() }) }
            "discover" => { let l = lan::discover(m["all"] == true); json!({ "type": "phones", "phones": l.iter().map(|(a, n)| json!({ "address": a, "name": n })).collect::<Vec<_>>(), "me": lan::local_ip().map(|i| i.to_string()) }) }
            "listen" => {
                pairing = None; shares(&mut kept, now() + 600_000.0); let (o, long) = (mouth.clone(), m["parts"] == true); let sealed = m["sealed"].as_str().unwrap_or("").to_string(); let name = lan::tidy(m["name"].as_str().unwrap_or(""), "A computer");
                // the lasting server, in this browser or another, lets go of the port within a second
                let open = |ports: &[u16]| Pairing::open(ports, sealed.clone(), name.clone(), { let o = o.clone(); Arc::new(move |v| if long { o.say(v) } else { o.raw(&v) }) });
                let mut p = open(&[PORT]); for _ in 0..8 { if p.is_ok() { break; } thread::sleep(Duration::from_millis(250)); p = open(&[PORT]); }
                let p = p.or_else(|_| open(&[0])).map_err(|e| format!("This computer could not listen: {e}"))?;
                let v = json!({ "type": "listening", "address": lan::local_ip().map_or("127.0.0.1".into(), |i| i.to_string()), "port": p.server.port }); pairing = Some(p); v
            }
            "answer" => { if let Some(p) = &pairing { p.reply(m["yes"] == true, m["code"].as_str().unwrap_or("")); } Value::Null }
            "unlisten" => { pairing = None; shares(&mut kept, 0.0); json!({ "type": "stopped" }) }
            "plugin-put" => { plugins::put(&ext, &m["id"], &m["manifest"], &m["code"])?; json!({ "type": "plugin-saved", "id": m["id"], "folder": ext.display().to_string() }) }
            "plugin-drop" => { plugins::drop(&ext, &m["id"])?; json!({ "type": "plugin-dropped", "id": m["id"] }) }
            _ => return Err("Unknown request.".into()),
        }))();
        let mut v = r.unwrap_or_else(|e| json!({ "type": "error", "msg": e })); if v.is_null() { continue; } if !n.is_null() { v["n"] = n; mouth.say(v); } else { mouth.raw(&v); }
    }
    end.store(true, Ordering::SeqCst); if pairing.take().is_some() { shares(&mut kept, 0.0); }
}

pub fn main(args: &[String]) -> i32 {
    let has = |f: &str| args.iter().any(|a| a == f);
    if has("--update") {
        let e = files::ext_dir(); return match release::install(&e, &release::get, &mut |s| println!("{s}")) { Ok((v, done)) => { let _ = release::update_self(&e); println!("{}", if done { format!("Installed {v} into {}.", e.display()) } else { format!("Already up to date ({v}).") }); 0 } Err(e) => { eprintln!("Update failed: {e}"); 1 } };
    }
    if has("--status") { println!("{:#}", status()); return 0; }
    // for an installer: adds the watches of a backup file to the history (the test version starts with a copy of the usual one's)
    if let Some(i) = args.iter().position(|a| a == "--take") {
        let took = (|| { let t = std::fs::read_to_string(args.get(i + 1).ok_or("Which file?")?).map_err(|e| e.to_string())?; History::open(&files::data_dir())?.ask("restore", json!({ "text": t })) })();
        return match took { Ok(r) => { println!("{}", r["added"].as_u64().unwrap_or(0)); 0 } Err(e) => { eprintln!("{e}"); 1 } };
    }
    if has("--id") {
        let at = args.iter().position(|a| a == "--id").and_then(|i| args.get(i + 1)).map_or_else(files::ext_dir, PathBuf::from);
        let id = fs::read(at.join("manifest.json")).ok().and_then(|t| serde_json::from_slice::<Value>(&t).ok()).and_then(|m| release::extension_id(m["key"].as_str()?)); return match id { Some(i) => { println!("{i}"); 0 } None => { eprintln!("No TurboViewer in {}.", at.display()); 1 } };
    }
    serve(&mut std::io::stdin().lock(), Box::new(std::io::stdout())); 0 // started by the browser
}
