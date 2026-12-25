//! Linked devices (src/core/link.ts): the phone calls this computer when Sync now is pressed there, and this computer goes round the phones by itself. What is
//! sent is sealed with the key both kept from the pairing; whoever has no key learns nothing and changes nothing.
use crate::{history::History, lan::{self, Answer, PATH, PORT}, now, Res};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::{Arc, Mutex, MutexGuard}, time::Duration};

pub type Shared = Arc<Mutex<History>>;
pub fn hold(h: &Shared) -> MutexGuard<'_, History> { h.lock().unwrap_or_else(|e| e.into_inner()) }
const PEERS: &str = "pairedDevices";

fn peers(h: &History) -> Res<Vec<Value>> { Ok(h.meta(PEERS)?.and_then(|v| v.as_array().cloned()).unwrap_or_default()) }
fn linked(p: &Value) -> bool { ["id", "key"].iter().all(|k| p[k].as_str().is_some_and(|s| !s.is_empty())) }
pub fn id(h: &mut History) -> Res<String> {
    if let Some(i) = h.meta("linkId")?.and_then(|v| v.as_str().map(Into::into)).filter(|i: &String| !i.is_empty()) { return Ok(i); }
    let i = h.ask("deviceId", json!({}))?["id"].as_str().unwrap_or("").to_string(); h.set_meta("linkId", &json!(i))?; Ok(i)
}
fn name(h: &History) -> Res<String> { Ok(h.meta("computerName")?.and_then(|v| v.as_str().map(Into::into)).unwrap_or_else(|| "A computer".into())) }
/// Where a linked phone finds this computer; "" when it is on no home network.
pub fn address() -> String { lan::local_ip().map_or(String::new(), |i| format!("http://{i}:{PORT}")) }
/// What this computer says about itself inside a sealed part.
pub fn myself(h: &mut History) -> Res<Value> { Ok(json!({ "id": id(h)?, "name": name(h)?, "kind": "computer", "address": address() })) }

/// What the lasting server says. `changed`: told how many watches were new.
pub fn answers(h: Shared, changed: Arc<dyn Fn(u64) + Send + Sync>) -> Arc<Answer> {
    let (hello, link, plain) = (format!("{PATH}/link/hello"), format!("{PATH}/link"), format!("{PATH}/hello"));
    Arc::new(move |_, method, path, body| {
        let (p, query) = path.split_once('?').unwrap_or((path, "")); let mut s = hold(&h);
        let r = (|| -> Res<Option<String>> { Ok(match (method, p) {
            ("GET", p) if p == plain => Some(json!({ "tv": 1, "name": name(&s)?, "open": false }).to_string()),
            // only a linked device learns this computer's id
            ("GET", p) if p == hello => { let who = query.split('&').find_map(|q| q.strip_prefix("id=")).unwrap_or(""); if !peers(&s)?.iter().any(|p| linked(p) && p["id"] == who) { return Ok(None); } Some(json!({ "tv": 1, "id": id(&mut s)?, "name": name(&s)?, "want": false }).to_string()) }
            ("POST", p) if p == link => {
                let me = myself(&mut s)?; let l = peers(&s)?; let r = s.ask("answer", json!({ "peers": l, "body": body, "link": me }))?; let reply = r["reply"].as_str().unwrap_or("").to_string(); if reply.is_empty() { return Ok(None); }
                s.set_meta(PEERS, &r["peers"])?; let n = r["added"].as_u64().unwrap_or(0); let any = n > 0 || r["changed"].as_array().is_some_and(|c| !c.is_empty()); drop(s); if any { changed(n); } Some(reply)
            }
            _ => None,
        }) })();
        match r { Ok(Some(t)) => (200, t), Ok(None) => (404, "no".into()), Err(_) => (500, "no".into()) }
    })
}

fn hello(at: &str, me: &str) -> Option<(String, bool)> {
    let (c, b) = lan::request(at, "GET", &format!("{PATH}/link/hello?id={me}"), None, Duration::from_secs(2), Duration::from_secs(5))?; let v: Value = serde_json::from_str(&b).ok()?;
    (c == 200 && v["tv"] == 1).then(|| (v["id"].as_str().unwrap_or("").to_string(), v["want"] == true))
}
/// Where a linked device is now, and whether it asked for everything. `look`: it may have moved to another address.
fn find(p: &Value, me: &str, look: bool) -> Option<(String, bool)> {
    let at = p["address"].as_str().unwrap_or(""); if let Some((_, w)) = hello(at, me).filter(|h| p["id"] == h.0.as_str()) { return Some((at.into(), w)); }
    if !look { return None; }
    lan::discover(true).into_keys().find_map(|a| hello(&a, me).filter(|h| p["id"] == h.0.as_str()).map(|h| (format!("http://{a}"), h.1)))
}
/// Sends this side's part and takes theirs. The history is not held while the network is busy.
fn exchange(h: &Shared, p: &Value, at: &str, full: bool) -> Res<u64> {
    let who = p["name"].as_str().unwrap_or("The device"); let since = if full { 0.0 } else { p["last"].as_f64().unwrap_or(0.0).max(1.0) };
    let body = { let mut s = hold(h); let me = myself(&mut s)?; let part = s.ask("part", json!({ "pass": p["key"], "since": since, "link": me }))?; json!({ "from": me["id"], "sealed": part }).to_string() };
    let (code, text) = lan::request(at, "POST", &format!("{PATH}/link"), Some(&body), Duration::from_secs(4), Duration::from_secs(90)).ok_or_else(|| format!("{who} stopped answering."))?;
    let v: Value = serde_json::from_str(&text).unwrap_or_default(); if code != 200 || v["sealed"].is_null() { return Err(format!("{who} did not take it. If it forgot this device, pair the two again.")); }
    let mut s = hold(h); let got = s.ask("takePart", json!({ "text": v["sealed"].to_string(), "pass": p["key"] }))?;
    let l = peers(&s)?; let l = s.ask("remember", json!({ "peers": l, "link": got["link"], "name": who, "address": at, "key": p["key"] }))?; s.set_meta(PEERS, &l["peers"])?; Ok(got["added"].as_u64().unwrap_or(0))
}
/// Sync now, asked for on this computer: everything, both ways.
pub fn sync(h: &Shared, id: &str) -> Res<(String, u64)> {
    let (me, p) = { let mut s = hold(h); let me = self::id(&mut s)?; let p = peers(&s)?.into_iter().find(|p| linked(p) && p["id"] == id).ok_or("This device has to be paired again first.")?; (me, p) };
    let who = p["name"].as_str().unwrap_or("The device").to_string(); let (at, _) = find(&p, &me, true).ok_or_else(|| format!("{who} is not there. Open TurboViewer on it, on the same Wi-Fi, and try again."))?;
    let n = exchange(h, &p, &at, true)?; Ok((who, n))
}
/// One round of the linked devices (phones, and computers with a helper of this kind), meant for every minute: one that is there is synced with every five minutes, or at once when it asked.
pub fn round(h: &Shared, tried: &mut HashMap<String, f64>) -> Res<u64> {
    let (me, l) = { let mut s = hold(h); (id(&mut s)?, peers(&s)?) }; let mut added = 0;
    for p in l.iter().filter(|p| linked(p)) {
        let who = p["id"].as_str().unwrap_or("").to_string(); let fails = p["fails"].as_u64().unwrap_or(0); let t = now(); if t - tried.get(&who).copied().unwrap_or(0.0) < if fails > 3 { 600_000.0 } else { 55_000.0 } { continue; } tried.insert(who.clone(), t);
        match find(p, &me, p["kind"] == "phone" && (fails % 10 == 1 || p["address"] == "")) {
            None => { let mut s = hold(h); let l: Vec<Value> = peers(&s)?.into_iter().map(|mut x| { if x["id"] == who.as_str() { x["fails"] = json!((fails + 1).min(99)); } x }).collect(); s.set_meta(PEERS, &json!(l))?; }
            Some((at, want)) => if want || t - p["last"].as_f64().unwrap_or(0.0) >= 300_000.0 { added += exchange(h, p, &at, want).unwrap_or(0); },
        }
    }
    Ok(added)
}
