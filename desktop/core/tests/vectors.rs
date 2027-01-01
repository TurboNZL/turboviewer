//! The answers of the extension's code (test/vectors.test.ts writes them down), asked of this one.
use serde_json::{json, Value};
use tv_core::Core;

fn call(c: &mut Core, name: &str, a: Value) -> Value { serde_json::from_str(&c.call(name, &a.to_string())).unwrap() }
fn vectors() -> Value { serde_json::from_str(include_str!("vectors.json")).unwrap() }
fn loaded(v: &Value) -> Core { let mut c = Core::default(); let r = call(&mut c, "load", json!({ "watches": v["watches"], "imports": v["imports"], "tz": v["tz"] })); assert_eq!(r["unread"], 0); assert_eq!(r["count"].as_u64().unwrap() as usize, v["watches"].as_array().unwrap().len()); c }

/// Says where two answers differ, instead of printing both.
fn same(at: &str, want: &Value, got: &Value, out: &mut Vec<String>) {
    match (want, got) {
        (Value::Object(w), Value::Object(g)) => for k in w.keys().chain(g.keys().filter(|k| !w.contains_key(*k))) { let (a, b) = (w.get(k).unwrap_or(&Value::Null), g.get(k).unwrap_or(&Value::Null)); same(&format!("{at}.{k}"), a, b, out); },
        (Value::Array(w), Value::Array(g)) if w.len() == g.len() => for (i, (a, b)) in w.iter().zip(g).enumerate() { same(&format!("{at}[{i}]"), a, b, out); },
        (Value::Number(a), Value::Number(b)) => { let (a, b) = (a.as_f64().unwrap(), b.as_f64().unwrap()); if (a - b).abs() > 1e-6 * a.abs().max(1.0) { out.push(format!("{at}: want {a}, got {b}")); } }
        _ if want == got => {}
        _ => out.push(format!("{at}: want {:.160}, got {:.160}", want.to_string(), got.to_string())),
    }
}
fn check(at: &str, want: &Value, got: &Value) { let mut out = vec![]; same(at, want, got, &mut out); assert!(out.is_empty(), "{} differences:\n{}", out.len(), out.iter().take(12).cloned().collect::<Vec<_>>().join("\n")); }

#[test]
fn stats_insights_and_history_of_every_filter() {
    let v = vectors(); let mut c = loaded(&v);
    for (name, k) in v["cases"].as_object().unwrap() {
        let a = json!({ "filter": k["filter"], "now": v["now"], "limit": 30 });
        let s = call(&mut c, "stats", a.clone()); check(&format!("{name}.stats"), &k["stats"], &s["stats"]); check(&format!("{name}.series"), &k["series"], &s["series"]);
        check(&format!("{name}.insights"), &k["insights"], &call(&mut c, "insights", a.clone())["insights"]);
        let h = call(&mut c, "history", a); assert_eq!(h["total"], k["history"]["total"], "{name}"); let ids: Vec<&Value> = h["watches"].as_array().unwrap().iter().map(|w| &w["watch"]["id"]).collect(); check(&format!("{name}.history"), &k["history"]["ids"], &json!(ids));
    }
}
#[test]
fn files_profiles_and_repairs() {
    let v = vectors(); let mut c = loaded(&v); let g = call(&mut c, "groups", json!({}));
    check("groups", &v["groups"], &g["groups"]); check("accounts", &v["accounts"], &g["accounts"]);
    let t = call(&mut c, "toCheck", json!({})); check("channels", &v["channelsToCheck"], &t["channels"]);
    check("healed", &v["healed"], &call(&mut c, "heal", json!({}))["changed"]);
    let r = call(&mut c, "assign", json!({ "from": "Work", "to": " ~Day job " })); assert!(r["changed"].as_array().unwrap().iter().all(|w| w["account"] == "Day job")); let g = call(&mut c, "groups", json!({})); assert!(g["accounts"].as_array().unwrap().iter().all(|a| a["name"] != "Work"));
    let n = g["count"].as_u64().unwrap(); let r = call(&mut c, "removeImport", json!({ "id": "imp-other" })); assert_eq!(r["removed"].as_array().unwrap().len() as u64 + call(&mut c, "groups", json!({}))["count"].as_u64().unwrap(), n);
}
#[test]
fn takeout_and_merging() {
    let v = vectors(); let t = &v["takeout"]; let mut c = Core::default(); call(&mut c, "load", json!({ "watches": [], "tz": v["tz"] }));
    let a = json!({ "name": t["name"], "size": t["size"], "text": t["entries"].to_string(), "now": v["now"] });
    let r = call(&mut c, "takeout", a.clone()); assert_eq!(r["imports"][0]["id"], t["id"]); check("takeout", &t["watches"], &r["changed"]); check("skipped", &t["skipped"], &r["skipped"]); assert_eq!(r["total"], t["total"]);
    let again = call(&mut c, "takeout", a); assert_eq!((again["added"].as_u64(), again["changed"].as_array().unwrap().len()), (Some(0), 0));
    let all = v["watches"].as_array().unwrap(); let first: Vec<Value> = all[..700].iter().enumerate().map(|(i, w)| { let mut w = w.clone(); if i % 50 == 0 && w["exact"] == true { w["ms"] = json!(w["ms"].as_f64().unwrap() / 2.0); } w }).collect();
    call(&mut c, "load", json!({ "watches": first, "tz": v["tz"] })); let b = json!({ "format": "turboviewer-backup", "version": 2, "watches": all[300..] });
    let r = call(&mut c, "restore", json!({ "text": b.to_string() })); assert_eq!(r["added"], v["merge"]["added"]);
    let out = call(&mut c, "backup", json!({})); let l = out["watches"].as_array().unwrap(); assert_eq!(l.len() as u64, v["merge"]["count"].as_u64().unwrap()); let ms: f64 = l.iter().map(|w| w["ms"].as_f64().unwrap()).sum(); assert!((ms - v["merge"]["ms"].as_f64().unwrap()).abs() < 1.0);
}
#[test]
fn a_record_goes_through_unchanged() {
    let w = json!({ "id": "a", "ts": 1766534400123i64, "ms": 1234.5, "exact": true, "videoId": "v", "title": "é \"q\"", "channel": "C", "channelId": null, "kind": "video", "length": null, "reached": 3, "source": "extension", "device": "d", "future": { "x": [1, "2"] } });
    let mut c = Core::default(); call(&mut c, "load", json!({ "watches": [w] })); assert_eq!(call(&mut c, "backup", json!({}))["watches"][0], w);
    let bad = call(&mut c, "load", json!({ "watches": [w, { "id": "x" }, 5] })); assert_eq!((bad["count"].as_u64(), bad["unread"].as_u64()), (Some(1), Some(2)));
}
#[test]
fn linked_devices_exchange_and_strangers_are_refused() {
    let w = |id: &str, ts: i64| json!({ "id": id, "ts": ts, "ms": 60000, "exact": true, "videoId": id, "title": id, "channel": "C", "source": "extension" }); let now = 1_766_534_400_000i64;
    let (mut a, mut b) = (Core::default(), Core::default()); call(&mut a, "load", json!({ "watches": [w("a1", now)] })); call(&mut b, "load", json!({ "watches": [w("b1", now), w("b0", 1_600_000_000_000)] }));
    let key = call(&mut a, "code", json!({}))["key"].clone(); let (ia, ib) = (call(&mut a, "deviceId", json!({}))["id"].clone(), call(&mut b, "deviceId", json!({}))["id"].clone());
    let (la, lb) = (json!({ "id": ia, "name": "PC", "kind": "computer" }), json!({ "id": ib, "name": "Phone", "kind": "phone", "address": "192.168.1.9:8765" })); let peers = json!([{ "name": "PC", "id": ia, "key": key, "last": now }]);
    let part = call(&mut a, "part", json!({ "pass": key, "since": now, "link": la, "now": now })); let r = call(&mut b, "answer", json!({ "body": json!({ "from": ia, "sealed": part }).to_string(), "peers": peers, "link": lb, "now": now + 5 }));
    assert_eq!((r["added"].as_u64(), r["peers"][0]["last"].as_i64()), (Some(1), Some(now + 5)));
    let reply: Value = serde_json::from_str(r["reply"].as_str().unwrap()).unwrap(); let g = call(&mut a, "takePart", json!({ "text": reply["sealed"].to_string(), "pass": key })); assert_eq!((g["added"].as_u64(), g["link"]["address"].as_str()), (Some(1), Some("http://192.168.1.9:8765"))); // b0 is old: only what is new comes
    let no = call(&mut b, "answer", json!({ "body": json!({ "from": ib, "sealed": part }).to_string(), "peers": peers, "link": lb })); assert_eq!(no["reply"], ""); let bad = json!([{ "name": "PC", "id": ia, "key": "WRONG" }]); assert_eq!(call(&mut b, "answer", json!({ "body": json!({ "from": ia, "sealed": part }).to_string(), "peers": bad, "link": lb }))["reply"], "");
}
#[test]
fn a_filter_word_nobody_knows_is_refused() { let mut c = loaded(&vectors()); let r = call(&mut c, "stats", json!({ "filter": { "dayPart": "all" } })); assert!(r["error"].as_str().unwrap().contains("dayPart"), "{r}"); }
#[test]
fn what_an_imported_watch_was_is_asked_and_never_guessed() {
    let v = vectors(); let k = &v["asked"]; let mut c = loaded(&v); let all = call(&mut c, "toAsk", json!({ "limit": 100_000 })); check("toAsk", &v["toAsk"], &all["ids"]); assert_eq!(all["left"].as_u64().unwrap() as usize, v["toAsk"].as_array().unwrap().len());
    // only the clear answers: what an unclear one among them means is this side's own rule, below
    let clear: Value = k["answers"].as_object().unwrap().iter().filter(|(_, o)| o["playabilityStatus"]["status"] != "LOGIN_REQUIRED").map(|(i, o)| (i.clone(), o.clone())).collect::<serde_json::Map<_, _>>().into();
    let r = call(&mut c, "said", json!({ "answers": clear })); assert_eq!(r["stop"], false); check("said", &k["changed"], &r["changed"]); assert_eq!(call(&mut c, "toAsk", json!({}))["left"], k["left"]);
    let f = json!({ "minMs": 0 }); check("kinds", &k["kinds"], &call(&mut c, "stats", json!({ "filter": f, "now": v["now"] }))["stats"]["kinds"]);
    let i = call(&mut c, "insights", json!({ "filter": f, "now": v["now"] })); check("shorts", &k["shorts"], i["insights"].as_array().unwrap().iter().find(|x| x["id"] == "shorts").unwrap_or(&Value::Null));
    for (kind, n) in k["counts"].as_object().unwrap() { assert_eq!(&call(&mut c, "history", json!({ "filter": { "minMs": 0, "kind": kind }, "now": v["now"], "limit": 1 }))["total"], n, "{kind}"); }
    call(&mut c, "load", json!({ "watches": k["later"], "tz": v["tz"] })); check("healed", &k["healed"], &call(&mut c, "heal", json!({}))["changed"]);
    // nothing but silence: stop, change nothing. Silence about one while it answers about others: that one cannot be known, and is not asked again
    let mut c = loaded(&v); let ids: Vec<String> = serde_json::from_value(call(&mut c, "toAsk", json!({ "limit": 2 }))["ids"].clone()).unwrap(); let no = json!({ "playabilityStatus": { "status": "LOGIN_REQUIRED" } });
    let r = call(&mut c, "said", json!({ "answers": { &ids[0]: no, &ids[1]: no } })); assert_eq!((r["stop"].as_bool(), r["changed"].as_array().unwrap().len()), (Some(true), 0));
    let r = call(&mut c, "said", json!({ "answers": { &ids[0]: no, &ids[1]: { "playabilityStatus": { "status": "ERROR" } } } })); assert_eq!(r["stop"], false); assert!(r["changed"].as_array().unwrap().iter().all(|w| w["asked"] == "gone"));
}
