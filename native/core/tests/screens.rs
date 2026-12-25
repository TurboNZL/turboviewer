//! Settings as data: what is on it, what its actions do, and that the painter's list of names is up to date.
use serde_json::{json, Value};
use strum::VariantNames;
use tv_core::{settings::*, Core};
use turbo_screens::*;

fn call(c: &mut Core, name: &str, a: Value) -> Value { serde_json::from_str(&c.call(name, &a.to_string())).unwrap() }
fn app() -> Value { json!({ "version": "1", "styles": [{ "id": "liquid", "label": "Liquid Glass" }], "palettes": [{ "id": "ink", "label": "Ink", "bg": "#000000", "accent": "#ff0000" }], "ads": true, "pip": false, "doing": "", "error": "", "checking": "", "link": { "busy": "", "error": "", "code": "", "address": "" } }) }
fn watch(id: &str) -> Value { json!({ "id": id, "ts": 1_772_355_900_000u64, "ms": 60_000, "exact": true, "videoId": "aaaaaaaaaaa", "title": "A", "channel": "B", "source": "extension" }) }
fn core() -> Core { let mut c = Core::default(); call(&mut c, "load", json!({ "watches": [watch("a"), watch("b"), { "ts": "broken" }], "tz": [[0, 3_600_000]] })); c }
fn at(c: &mut Core, tab: &str, kept: &Value, app: &Value) -> Value { call(c, "act", json!({ "act": "tab", "value": tab })); let s = call(c, "screen", json!({ "kept": kept, "app": app })); assert!(s["error"].is_null(), "{s}"); assert_eq!(s["tab"], tab); s }
/// Every action on a screen, wherever it stands.
fn acts(v: &Value, out: &mut Vec<Value>) { match v { Value::Object(o) => { if o.get("act").is_some_and(Value::is_string) { out.push(v.clone()); } o.values().for_each(|x| acts(x, out)) } Value::Array(l) => l.iter().for_each(|x| acts(x, out)), _ => {} } }
fn parts(s: &Value) -> Vec<Value> { s["sections"].as_array().unwrap().iter().flat_map(|x| x["parts"].as_array().unwrap().clone()).collect() }
fn labelled(s: &Value, l: &str) -> Value { parts(s).into_iter().find(|p| p["label"] == l || p["title"] == l).unwrap_or_else(|| panic!("no {l}")) }

#[test]
fn every_action_on_every_tab_is_answered() {
    let mut c = core();
    let own = json!({ "size": true, "font": true, "edge": true, "color": true, "bg": true, "bgOpacity": true });
    let kept = json!({ "look": { "captions": { "own": own } }, "nativeLook": { "palette": "ink" }, "pairedDevices": [{ "name": "PC", "id": "x", "key": "k", "last": 1_772_355_900_000u64 }] });
    let mut busy = app(); busy["doing"] = json!("Reading"); busy["error"] = json!("no"); busy["checking"] = json!("Looked up 1"); busy["link"] = json!({ "busy": "Pairing", "error": "no", "code": "AAAA-BBBB-CCCC", "address": "10.0.0.2:8765", "asking": "PC", "found": [{ "name": "PC", "address": "10.0.0.3" }] });
    let (mut kinds, mut n) = (std::collections::BTreeSet::new(), 0);
    for (tab, _) in TABS { for a in [&app(), &busy] {
        let s = at(&mut c, tab, &kept, a); for p in parts(&s) { kinds.insert(p["part"].as_str().unwrap().to_string()); }
        let mut all = vec![]; acts(&s, &mut all);
        for x in all.iter().filter(|x| x["act"] != "tab") { n += 1; let r = call(&mut c, "act", json!({ "act": x["act"], "of": x["of"], "value": true, "fields": {}, "kept": kept, "app": a })); assert!(r["deeds"].as_array().is_some_and(|d| !d.is_empty()), "{x} gave {r}"); }
    } }
    let mut locked = app(); locked["locked"] = json!(true); let s = at(&mut c, "data", &kept, &locked); assert_eq!(s["asking"]["ask"]["field"]["secret"], true);
    assert!(n > 60); assert_eq!(kinds, Part::VARIANTS.iter().map(|x| x.to_string()).collect(), "a part nobody uses, or one that was not tried");
}
#[test]
fn a_caption_setting_keeps_the_rest() {
    let mut c = core(); let kept = json!({ "look": { "quality": "hd720", "captions": { "size": 120, "own": { "size": true } } } });
    let s = at(&mut c, "youtube", &kept, &app()); let step = parts(&s).into_iter().find(|p| p["part"] == "stepper").unwrap(); assert_eq!(step["text"], "120%");
    let r = call(&mut c, "act", json!({ "act": "caption", "of": step["more"]["of"], "kept": kept })); assert_eq!(r["deeds"], json!([{ "do": "keep", "key": "look", "value": { "quality": "hd720", "captions": { "size": 130, "own": { "size": true }, "ownV": 2 } } }]));
    let r = call(&mut c, "act", json!({ "act": "caption", "of": "bgOpacity", "value": 35.000001, "kept": kept })); assert_eq!(r["deeds"][0]["value"]["captions"]["bgOpacity"].to_string(), "35");
}
#[test]
fn words_and_numbers() {
    let mut c = core(); let none = json!({});
    assert!(labelled(&at(&mut c, "youtube", &none, &app()), "Block ads")["on"] == true); assert!(labelled(&at(&mut c, "youtube", &none, &app()), "Thumbnails")["on"] == true);
    let s = at(&mut c, "appearance", &none, &app()).to_string(); assert!(s.contains("It holds 2 watches. 1 watch could not be read"), "{s}");
    assert_eq!(labelled(&at(&mut c, "data", &none, &app()), "Recorded on this device")["note"], "2 watches");
    let kept = json!({ "pairedDevices": [{ "name": "PC", "id": "x", "key": "k", "last": 1_772_355_900_000u64 }, { "name": "Old" }] });
    let s = at(&mut c, "devices", &kept, &app()); assert_eq!(labelled(&s, "PC")["note"], "Last synced 1 Mar 2026, 10:05"); assert_eq!(labelled(&s, "Old")["note"], "Pair it once more to keep it linked");
    let r = call(&mut c, "act", json!({ "act": "forget", "of": 0, "kept": kept })); assert_eq!(r["deeds"][0]["value"], json!([{ "name": "Old" }]));
    assert_eq!(thousands(1_234_567), "1,234,567"); assert_eq!(thousands(12), "12"); assert_eq!(thousands(123), "123");
}
#[test]
fn the_painters_names_are_up_to_date() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../android/app/src/main/kotlin/app/turboviewer/Kinds.kt");
    let want = format!("// Written by native/core/tests/screens.rs (WRITE=1 cargo test -p tv-core --test screens). Do not edit.\n@file:Suppress(\"EnumEntryName\")\npackage app.turboviewer\n\n{}{}{}{}", kotlin("PartKind", Part::VARIANTS), kotlin("Tone", Tone::VARIANTS), kotlin("Icon", Icon::VARIANTS), kotlin("Deed", Deed::VARIANTS));
    if std::env::var("WRITE").is_ok() { std::fs::write(path, &want).unwrap(); }
    assert_eq!(std::fs::read_to_string(path).unwrap_or_default(), want, "run: WRITE=1 cargo test -p tv-core --test screens");
}
