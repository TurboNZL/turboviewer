//! Settings as data: what is on it, what its actions do, and that the painter's list of names is up to date.
use serde_json::{json, Value};
use strum::VariantNames;
use tv_core::{screens::*, settings::*, stats_screen, Core};
use turbo_screens::*;

fn call(c: &mut Core, name: &str, a: Value) -> Value { serde_json::from_str(&c.call(name, &a.to_string())).unwrap() }
fn app() -> Value { json!({ "version": "1", "styles": [{ "id": "liquid", "label": "Liquid Glass" }], "night": true, "entryYouTube": true, "entryTwitch": false, "signedIn": true, "palettes": [{ "id": "ink", "label": "Ink", "dark": true, "pair": "paper", "bg": "#000000", "accent": "#ff0000" }, { "id": "paper", "label": "Paper", "dark": false, "pair": "ink", "bg": "#ffffff", "accent": "#ff0000" }], "ads": true, "pip": false, "doing": "", "error": "", "checking": "", "link": { "busy": "", "error": "", "code": "", "address": "" } }) }
fn watch(id: &str) -> Value { json!({ "id": id, "ts": 1_772_355_900_000u64, "ms": 60_000, "exact": true, "videoId": "aaaaaaaaaaa", "title": "A", "channel": "B", "source": "extension" }) }
fn core() -> Core { let mut c = Core::default(); call(&mut c, "load", json!({ "watches": [watch("a"), watch("b"), { "ts": "broken" }], "tz": [[0, 3_600_000]] })); c }
fn at(c: &mut Core, tab: &str, kept: &Value, app: &Value) -> Value { call(c, "act", json!({ "name": "settings", "act": "tab", "value": tab })); let s = call(c, "screen", json!({ "name": "settings", "kept": kept, "app": app })); assert!(s["error"].is_null(), "{s}"); assert_eq!(s["places"]["at"], tab); s }
/// Every action on a screen, wherever it stands.
fn acts(v: &Value, out: &mut Vec<Value>) { match v { Value::Object(o) => { if o.get("act").is_some_and(Value::is_string) { out.push(v.clone()); } o.values().for_each(|x| acts(x, out)) } Value::Array(l) => l.iter().for_each(|x| acts(x, out)), _ => {} } }
fn parts(s: &Value) -> Vec<Value> { s["sections"].as_array().unwrap().iter().flat_map(|x| x["parts"].as_array().unwrap().clone()).collect() }
fn labelled(s: &Value, l: &str) -> Value { parts(s).into_iter().find(|p| p["label"] == l || p["title"] == l).unwrap_or_else(|| panic!("no {l}")) }

fn act_json(name: &str, of: Value) -> Value { json!({ "act": name, "of": of }) }

/// What this app describes with, and so what its own painters draw until the shared ones do.
const DRAWN: [&str; 21] = ["text", "switch", "choices", "swatches", "slider", "number", "buttons", "field", "line", "shelf", "links", "numbers", "bars", "heat", "meter", "code", "busy", "blank", "lookSample", "textSample", "own"];
#[test]
fn every_action_on_every_tab_is_answered() {
    let mut c = core();
    let own = json!({ "size": true, "font": true, "edge": true, "color": true, "bg": true, "bgOpacity": true });
    let kept = json!({ "look": { "captions": { "own": own } }, "nativeLook": { "palette": "ink" }, "pairedDevices": [{ "name": "PC", "id": "x", "key": "k", "last": 1_772_355_900_000u64 }] });
    let mut busy = app(); busy["doing"] = json!("Reading"); busy["error"] = json!("no"); busy["checking"] = json!("Looked up 1"); busy["link"] = json!({ "busy": "Pairing", "error": "no", "code": "AAAA-BBBB-CCCC", "address": "10.0.0.2:8765", "asking": "PC", "found": [{ "name": "PC", "address": "10.0.0.3" }] });
    busy["update"] = json!({ "status": "found", "version": "2" }); let mut got = app(); got["update"] = json!({ "status": "ready", "version": "2" });
    let (mut kinds, mut n) = (std::collections::BTreeSet::new(), 0);
    for (tab, _) in TABS { for a in [&app(), &busy, &got] {
        let s = at(&mut c, tab, &kept, a); for p in parts(&s) { kinds.insert(p["part"].as_str().unwrap().to_string()); }
        let mut all = vec![]; acts(&s, &mut all);
        for x in all.iter().filter(|x| x["act"] != "tab") { n += 1; let r = call(&mut c, "act", json!({ "name": "settings", "act": x["act"], "of": x["of"], "value": true, "fields": {}, "kept": kept, "app": a })); assert!(r["deeds"].as_array().is_some_and(|d| !d.is_empty()), "{x} gave {r}"); }
    } }
    // on a computer: the same, with the browser's own things and without the phone's
    for a in [&app(), &busy, &got] { let mut a = a.clone(); a["desk"] = json!(true); for tab in ["appearance", "youtube", "data", "devices", "plugins"] {
        let s = at(&mut c, tab, &kept, &a); for p in parts(&s) { kinds.insert(p["part"].as_str().unwrap().to_string()); } let words = s.to_string(); for no in ["this phone", "Android", "home screen", "Scan the code"] { assert!(!words.contains(no), "{tab} says {no}"); }
        let mut all = vec![]; acts(&s, &mut all); for x in all.iter().filter(|x| x["act"] != "tab") { let r = call(&mut c, "act", json!({ "name": "settings", "act": x["act"], "of": x["of"], "value": true, "fields": {}, "kept": kept, "app": a })); assert!(r["deeds"].as_array().is_some_and(|d| !d.is_empty()), "{x} gave {r}"); }
    } }
    // the Twitch side has its own; nothing of Twitch's is left on the YouTube side but the icon and the history
    let s = call(&mut c, "screen", json!({ "name": "twitch", "kept": kept, "app": app() })); let mut all = vec![]; acts(&s, &mut all); assert_eq!(all.len(), 2);
    for x in &all { let r = call(&mut c, "act", json!({ "name": "twitch", "act": x["act"], "of": x["of"], "value": true, "kept": kept, "app": app() })); assert_eq!(r["deeds"].as_array().map(Vec::len), Some(1), "{x} gave {r}"); }
    let mut locked = app(); locked["locked"] = json!(true); let s = at(&mut c, "data", &kept, &locked); assert_eq!(s["asking"]["ask"]["field"]["kind"], "secret");
    assert!(n > 60);
    // Stats, over the made-up history the extension's own tests use, reading what changes the screen as well as what leaves it
    let v: Value = serde_json::from_str(include_str!("vectors.json")).unwrap(); let mut c = Core::default(); call(&mut c, "load", json!({ "watches": v["watches"], "imports": v["imports"], "tz": v["tz"] })); let now = &v["now"];
    let stats = |c: &mut Core| { let s = call(c, "screen", json!({ "name": "stats", "now": now, "kept": {} })); assert!(s["error"].is_null(), "{s}"); s };
    let use_it = |c: &mut Core, x: &Value, value: Value| { let r = call(c, "act", json!({ "name": "stats", "act": x["act"], "of": x["of"], "value": value })); assert!(r["deeds"].is_array(), "{x} gave {r}"); r };
    use_it(&mut c, &act_json("filters", json!(true)), Value::Null);
    let mut some = Value::Null;
    for (tab, _) in stats_screen::TABS {
        use_it(&mut c, &act_json("tab", Value::Null), json!(tab)); let s = stats(&mut c); assert_eq!(s["places"]["at"], tab); assert!(!s["sections"].as_array().unwrap().is_empty());
        for p in parts(&s) { kinds.insert(p["part"].as_str().unwrap().to_string()); } let mut all = vec![]; acts(&json!(s["sections"]), &mut all);
        for x in all.iter().filter(|x| x["act"] != "filter") { assert_eq!(use_it(&mut c, x, Value::Null)["deeds"].as_array().unwrap().len(), 1); if x["act"] == "channelStats" { some = x["of"].clone(); } }
        for p in s["sheet"]["parts"].as_array().unwrap().iter().filter(|p| p["part"] == "choices") { for o in p["options"].as_array().unwrap() { use_it(&mut c, &p["act"], o["id"].clone()); stats(&mut c); } use_it(&mut c, &p["act"], p["on"][0].clone()); }
    }
    let s = call(&mut c, "screen", json!({ "name": "channel", "id": some["key"], "now": now, "kept": {} })); assert_eq!(parts(&s)[0]["title"], some["name"]);
    let last = v["watches"].as_array().unwrap().iter().filter_map(|w| w["ts"].as_f64()).fold(0.0, f64::max);
    let s = call(&mut c, "screen", json!({ "name": "you", "now": last, "kept": {}, "app": app() })); kinds.extend(parts(&s).iter().map(|p| p["part"].as_str().unwrap().to_string())); assert_eq!(parts(&s)[1]["part"], "numbers", "today has figures");
    let mut all = vec![]; acts(&s, &mut all); assert!(all.len() > 8); assert!(!s.to_string().contains("Who is live")); for x in &all { let r = call(&mut c, "act", json!({ "name": "you", "act": x["act"], "of": x["of"] })); assert_eq!(r["deeds"].as_array().map(Vec::len), Some(1), "{x} gave {r}"); }
    use_it(&mut c, &act_json("filter", json!("kind")), json!("live")); use_it(&mut c, &act_json("filter", json!("text")), json!("no such thing")); kinds.extend(parts(&stats(&mut c)).iter().map(|p| p["part"].as_str().unwrap().to_string()));
    assert_eq!(kinds, DRAWN.iter().map(|x| x.to_string()).collect(), "a part the painter has no way to draw, or one that was not tried");
}
#[test]
fn a_caption_setting_keeps_the_rest() {
    let mut c = core(); let kept = json!({ "look": { "quality": "hd720", "captions": { "size": 120, "own": { "size": true } } } });
    let s = at(&mut c, "youtube", &kept, &app()); let step = parts(&s).into_iter().find(|p| p["part"] == "number").unwrap()["amount"].clone(); assert_eq!(step["text"], "120%");
    let r = call(&mut c, "act", json!({ "name": "settings", "act": "caption", "of": step["more"]["of"], "kept": kept })); assert_eq!(r["deeds"], json!([{ "do": "keep", "key": "look", "value": { "quality": "hd720", "captions": { "size": 130, "own": { "size": true }, "ownV": 2 } } }]));
    let r = call(&mut c, "act", json!({ "name": "settings", "act": "caption", "of": "bgOpacity", "value": 35.000001, "kept": kept })); assert_eq!(r["deeds"][0]["value"]["captions"]["bgOpacity"].to_string(), "35");
}
#[test]
fn words_and_numbers() {
    let mut c = core(); let none = json!({});
    assert!(labelled(&at(&mut c, "youtube", &none, &app()), "Block ads")["on"] == true); assert!(labelled(&at(&mut c, "youtube", &none, &app()), "Thumbnails")["on"] == true);
    let s = at(&mut c, "appearance", &none, &app()).to_string(); assert!(s.contains("It holds 2 watches. 1 watch could not be read"), "{s}");
    assert_eq!(labelled(&at(&mut c, "data", &none, &app()), "Recorded on this device")["note"], "2 watches");
    let kept = json!({ "pairedDevices": [{ "name": "PC", "id": "x", "key": "k", "last": 1_772_355_900_000u64 }, { "name": "Old" }] });
    let s = at(&mut c, "devices", &kept, &app()); assert_eq!(labelled(&s, "PC")["note"], "Last synced 1 Mar 2026, 10:05"); assert_eq!(labelled(&s, "Old")["note"], "Pair it once more to keep it linked");
    let r = call(&mut c, "act", json!({ "name": "settings", "act": "forget", "of": 0, "kept": kept })); assert_eq!(r["deeds"][0]["value"], json!([{ "name": "Old" }]));
    assert_eq!(day_name(20_812, 20_812), "Today"); assert_eq!(day_name(20_812, 20_900), "Friday 25 Dec 2026"); assert_eq!(thousands(1_234_567), "1,234,567"); assert_eq!(thousands(12), "12"); assert_eq!(thousands(123), "123");
}
#[test]
fn following_the_phone_keeps_the_colour() {
    let mut c = core(); let mut a = app(); let use_it = |c: &mut Core, kept: &Value, a: &Value, name: &str, of: Value, value: Value| call(c, "act", json!({ "name": "settings", "act": name, "of": of, "value": value, "kept": kept, "app": a }))["deeds"][0]["value"].clone();
    let on = |c: &mut Core, kept: &Value, a: &Value| parts(&at(c, "appearance", kept, a)).into_iter().find(|p| p["part"] == "swatches").unwrap()["on"].clone();
    let ink = json!({ "nativeLook": { "style": "jam", "palette": "ink" } }); let l = use_it(&mut c, &ink, &a, "follow", json!(true), Value::Null); assert_eq!(l, json!({ "style": "jam", "palette": "ink", "follow": true }));
    let kept = json!({ "nativeLook": l }); assert_eq!(on(&mut c, &kept, &a), "ink"); a["night"] = json!(false); assert_eq!(on(&mut c, &kept, &a), "paper");
    assert_eq!(use_it(&mut c, &kept, &a, "tone", Value::Null, json!("dark")), json!({ "style": "jam", "palette": "ink", "follow": false }));
    assert_eq!(use_it(&mut c, &kept, &a, "follow", json!(false), Value::Null), json!({ "style": "jam", "palette": "paper", "follow": false }), "what is on screen stays on screen");
}
#[test]
fn a_backup_brings_the_settings_along() {
    let mut c = core(); let kept = json!({ "look": { "quality": "hd720", "theme": { "bg": "#111111" } }, "nativeLook": { "style": "jam", "palette": "ink", "follow": false }, "thumbs": false, "device": "My phone", "pairedDevices": [{ "name": "PC", "key": "secret" }] });
    for pass in ["", "a word"] {
        let v = call(&mut c, "backup", json!({ "pass": pass, "kept": kept, "app": app() })); assert!(!v.to_string().contains("secret") && !v.to_string().contains("My phone"));
        let r = call(&mut c, "restore", json!({ "text": v.to_string(), "pass": pass, "kept": { "look": { "theme": { "bg": "#222222" } } } }));
        assert_eq!(r["deeds"], json!([{ "do": "keep", "key": "look", "value": { "quality": "hd720", "theme": { "bg": "#222222" } } }, { "do": "keep", "key": "nativeLook", "value": kept["nativeLook"] }, { "do": "keep", "key": "thumbs", "value": false }, { "do": "switch", "name": "ads", "on": true }, { "do": "switch", "name": "pip", "on": false }]));
    }
    let r = call(&mut c, "restore", json!({ "text": json!({ "format": "turboviewer-backup", "version": 2, "watches": [], "settings": { "look": "x", "thumbs": 3 } }).to_string() })); assert_eq!(r["deeds"], json!([]));
}
#[test]
fn the_painters_names_are_up_to_date() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../android/app/src/main/kotlin/app/turboviewer/Kinds.kt");
    let want = format!("// Written by native/core/tests/screens.rs (WRITE=1 cargo test -p tv-core --test screens). Do not edit.\n@file:Suppress(\"EnumEntryName\")\npackage app.turboviewer\n\n{}{}{}{}{}{}{}{}{}", kotlin("PartKind", &DRAWN), kotlin("Tone", Tone::VARIANTS), kotlin("Spread", Spread::VARIANTS), kotlin("Lettering", Lettering::VARIANTS), kotlin("Edge", Edge::VARIANTS), kotlin("Icon", Icon::VARIANTS), kotlin("SetKind", Set::VARIANTS), kotlin("Typing", Typing::VARIANTS), kotlin("Deed", Deed::VARIANTS)) + &kotlin("Mark", Mark::VARIANTS) + &kotlin_words();
    if std::env::var("WRITE").is_ok() { std::fs::write(path, &want).unwrap(); }
    assert_eq!(std::fs::read_to_string(path).unwrap_or_default().replace("\r\n", "\n"), want, "run: WRITE=1 cargo test -p tv-core --test screens");
}

#[test]
fn the_web_painters_words_are_up_to_date() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../src/desk/words.ts"); let want = format!("// Written by native/core/tests/screens.rs (WRITE=1 cargo test -p tv-core --test screens). Do not edit.\n{}", typescript_words());
    if std::env::var("WRITE").is_ok() { std::fs::write(path, &want).unwrap(); }
    assert_eq!(std::fs::read_to_string(path).unwrap_or_default().replace("\r\n", "\n"), want, "run: WRITE=1 cargo test -p tv-core --test screens");
    assert_eq!(call(&mut Core::default(), "words", json!({}))["back"], "Back");
}

#[test]
fn an_update_comes_first_and_is_only_fetched_when_asked() {
    let mut c = core(); let none = json!({}); let s = at(&mut c, "appearance", &none, &app()); assert_eq!(s["sections"][0]["id"], "appearance");
    let mut a = app(); a["update"] = json!({ "status": "found", "version": "2026.12.200", "percent": -1 });
    let s = at(&mut c, "appearance", &none, &a); assert_eq!(s["sections"][0]["id"], "about"); assert!(s.to_string().contains("TurboViewer 2026.12.200 is out"));
    let r = call(&mut c, "act", json!({ "name": "settings", "act": "update", "of": true, "kept": {}, "app": a })); assert_eq!(r["deeds"], json!([{ "do": "update", "get": true }]));
}

/// Watches as bars and the time as a line, each with its own scale; where nothing was measured the line stops.
#[test]
fn the_graph_shows_watches_and_time() {
    let mut c = Core::default(); let now = 1_790_000_000_000.0; let day = 86_400_000.0;
    let w = |id: &str, ago: f64, ms: f64, exact: bool, kind: &str| json!({ "id": id, "videoId": "aqz-KE-bpKQ", "title": "A", "channel": "B", "ts": now - ago * day, "ms": ms, "exact": exact, "kind": kind, "source": if exact { "extension" } else { "takeout" }, "device": "x" });
    let load = |c: &mut Core, l: Vec<Value>| { let r = c.call("load", &json!({ "watches": l }).to_string()); assert!(r.contains("\"unread\":0"), "{r}"); };
    let see = |c: &mut Core| -> Value { serde_json::from_str(&c.call("screen", &json!({ "name": "stats", "now": now, "kept": {}, "app": {} }).to_string())).unwrap() };
    let part = |v: &Value| -> (Value, Value) { let s = v["sections"].as_array().unwrap().iter().find(|s| s["id"] == "time").unwrap().clone(); (s["title"].clone(), s["parts"][0].clone()) };
    load(&mut c, vec![w("a", 3.0, 0.0, false, "video"), w("b", 1.0, 600_000.0, true, "short"), w("c", 1.0, 1_200_000.0, true, "short")]);
    let (title, p) = part(&see(&mut c)); assert_eq!(title, "Watches and time");
    assert_eq!(p["scales"], json!([{ "name": "Watches", "most": "2" }, { "name": "Time watched", "most": "30 min" }]));
    let b = p["bars"].as_array().unwrap(); assert_eq!((b[0]["value"].clone(), b[0].get("line")), (json!(1.0), None), "nothing was measured"); assert_eq!(b[1]["line"], 0.0); assert_eq!(b[2]["line"], 1_800_000.0);
    assert!(b[2]["said"].as_str().unwrap().ends_with("2 watches, 30 min"), "{}", b[2]["said"]);
    assert!(see(&mut c).to_string().contains("/shorts/aqz-KE-bpKQ"), "a video once watched as a Short opens as one");
    load(&mut c, vec![w("a", 3.0, 0.0, false, "video"), w("b", 1.0, 0.0, false, "video")]);
    let (title, p) = part(&see(&mut c)); assert_eq!(title, "Watches"); assert!(p.get("scales").is_none() && p["bars"][0].get("line").is_none());
}
/// What an imported watch was is asked by itself; the screens say how much is left and never call an unchecked one a video.
#[test]
fn imported_watches_say_what_is_not_known() {
    let mut c = core(); let old = |id: &str, n: u64| json!({ "id": format!("tk{n}"), "ts": 1_772_000_000_000u64 + n, "ms": 0, "videoId": id, "title": "T", "channel": "B", "source": "takeout" });
    call(&mut c, "load", json!({ "watches": [watch("a"), old("bbbbbbbbbbb", 1), old("bbbbbbbbbbb", 2), old("ccccccccccc", 3)] }));
    let mut asking = app(); asking["asking"] = json!("on"); let s = at(&mut c, "data", &json!({}), &asking).to_string(); assert!(s.contains("\"2 videos left\"") && s.contains("\"Stop\""), "{s}");
    let r = call(&mut c, "act", json!({ "name": "settings", "act": "stopLookUp", "of": "kinds", "kept": {} })); assert_eq!(r["deeds"], json!([{ "do": "keep", "key": "askOff", "value": true }, { "do": "stopLookUp", "kinds": true }]));
    let s = at(&mut c, "data", &json!({ "askOff": true }), &app()).to_string(); assert!(s.contains("Stopped, 2 videos left") && s.contains("\"Go on\""), "{s}");
    let stats = |c: &mut Core| { let s = call(c, "screen", json!({ "name": "stats", "now": 1_772_355_999_000u64, "kept": {} })); (labels(&s), s.to_string()) }; let (l, s) = stats(&mut c); assert_eq!(l, ["Videos 1 · 25%", "Not checked yet 3 · 75%"]); assert!(s.contains("YouTube is asked, newest first"));
    let how = call(&mut c, "toAsk", json!({})); assert_eq!((how["ids"][0].as_str(), how["left"].as_u64()), (Some("ccccccccccc"), Some(2))); assert!(how["how"]["url"].as_str().unwrap().starts_with("https://www.youtube.com/"));
    call(&mut c, "said", json!({ "answers": { "ccccccccccc": { "playabilityStatus": { "status": "ERROR" } } } }));
    let s = at(&mut c, "data", &json!({}), &asking).to_string(); assert!(s.contains("\"1 video sorted, 1 left\""), "{s}");
    call(&mut c, "said", json!({ "answers": { "bbbbbbbbbbb": { "videoDetails": { "videoId": "bbbbbbbbbbb", "lengthSeconds": "30" }, "microformat": { "playerMicroformatRenderer": { "isShortsEligible": true } } }, "ccccccccccc": { "playabilityStatus": { "status": "ERROR" } } } }));
    let (l, s) = stats(&mut c); assert_eq!(l, ["Videos 1 · 25%", "Shorts 2 · 50%", "No longer there 1 · 25%"]); assert!(!s.contains("YouTube is asked")); assert!(!at(&mut c, "data", &json!({}), &app()).to_string().contains(" left"));
}
fn labels(s: &Value) -> Vec<String> { parts(s).iter().filter(|p| p["part"] == "meter").map(|p| format!("{} {}", p["label"].as_str().unwrap(), p["note"].as_str().unwrap())).collect() }
/// The rail or the bottom dock: a choice on a computer only, the rail until something else is chosen.
#[test]
fn a_computer_chooses_where_the_navigation_is() {
    let mut c = core(); let mut desk = app(); desk["desk"] = json!(true);
    let nav = |s: &Value| parts(s).into_iter().find(|p| p["act"]["act"] == "nav" || p["act"]["name"] == "nav").map(|p| p["on"][0].as_str().unwrap().to_string());
    assert_eq!(nav(&at(&mut c, "appearance", &json!({}), &desk)).as_deref(), Some("rail"));
    assert_eq!(nav(&at(&mut c, "appearance", &json!({ "nav": "dock" }), &desk)).as_deref(), Some("dock"));
    assert_eq!(nav(&at(&mut c, "appearance", &json!({}), &app())), None);
    let r = call(&mut c, "act", json!({ "name": "settings", "act": "nav", "value": "dock", "kept": {} })); assert_eq!(r["deeds"], json!([{ "do": "keep", "key": "nav", "value": "dock" }]));
}
