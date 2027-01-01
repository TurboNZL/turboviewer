//! Home, the video page and Shorts from made-up lists: what is on them and what pressing it asks of the host.
use serde_json::{json, Value};
use tv_core::Core;

fn call(c: &mut Core, name: &str, a: Value) -> Value { serde_json::from_str(&c.call(name, &a.to_string())).unwrap() }
fn card(i: usize, kind: &str) -> Value { json!({ "id": format!("abcdefgh{i:03}"), "kind": kind, "title": format!("Title {i}"), "channel": "A channel", "channelId": "UCa", "length": "3:00", "views": "5K views", "age": null, "thumb": "", "avatar": "" }) }
/// Every action on a screen, wherever it stands.
fn acts(v: &Value, out: &mut Vec<Value>) { match v { Value::Object(o) => { if o.get("act").is_some_and(Value::is_string) { out.push(v.clone()); } o.values().for_each(|x| acts(x, out)) } Value::Array(l) => l.iter().for_each(|x| acts(x, out)), _ => {} } }
fn every_act_is_answered(c: &mut Core, name: &str, screen: &Value) {
    let mut all = vec![]; acts(screen, &mut all); assert!(!all.is_empty());
    for x in all { let r = call(c, "act", json!({ "name": name, "act": x["act"], "of": x["of"] })); assert!(r["deeds"].is_array(), "{name} {x} gave {r}"); }
}
fn section<'a>(s: &'a Value, id: &str) -> &'a Value { s["sections"].as_array().unwrap().iter().find(|x| x["id"] == id).unwrap_or_else(|| panic!("no {id}")) }

#[test]
fn home_puts_the_shorts_after_the_first_videos() {
    let mut c = Core::default();
    let mut feed: Vec<Value> = (0..10).map(|i| card(i, "video")).collect(); feed.extend((10..13).map(|i| card(i, "short")));
    let s = call(&mut c, "screen", json!({ "name": "home", "feed": feed }));
    let ids: Vec<&str> = s["sections"].as_array().unwrap().iter().map(|x| x["id"].as_str().unwrap()).collect();
    assert_eq!(ids, ["first", "shorts", "rest"]);
    assert_eq!(section(&s, "first")["parts"].as_array().unwrap().len(), 8, "a null in a card keeps the card");
    every_act_is_answered(&mut c, "home", &s);
    let empty = call(&mut c, "screen", json!({ "name": "home", "busy": true }));
    assert_eq!(empty["sections"][0]["parts"][0]["part"], "busy");
    assert!(empty.get("more").is_none());
}

#[test]
fn a_video_has_its_player_what_is_next_and_comments() {
    let mut c = Core::default();
    let a = json!({ "name": "watch", "opening": card(1, "video"), "about": { "id": "abcdefgh001", "title": "Title 1", "channel": "A channel", "channelId": "UCa", "sub": false, "date": null, "desc": "See 2:15 and https://example.com/x." },
        "related": [card(2, "video"), card(3, "short")], "queue": [card(4, "video")], "talk": { "state": "done", "count": "2", "items": [{ "cid": "c1", "author": "@a", "text": "At 1:02:03", "replies": "1", "rt": "r1" }] } });
    let s = call(&mut c, "screen", a);
    assert_eq!(section(&s, "player")["parts"][0], json!({ "part": "own", "name": "video" }));
    for id in ["queue", "next", "shorts"] { assert_eq!(section(&s, id)["area"], "side", "{id}"); }
    assert_eq!(section(&s, "talk")["title"], "Comments 2");
    let words = s.to_string();
    assert!(words.contains("\"seek\"") && words.contains("\"135\"") && words.contains("https://example.com/x") && words.contains("\"3723\"") && words.contains("1 reply"), "{words}");
    every_act_is_answered(&mut c, "watch", &s);
}

#[test]
fn comments_are_liked_replied_to_and_written() {
    let mut c = Core::default();
    let a = json!({ "name": "watch", "about": { "id": "abcdefgh001", "title": "T" }, "talk": { "state": "done", "items": [{ "cid": "c1", "author": "@a", "text": "x", "replies": "2", "rt": "r1" }],
        "threads": { "r1": { "busy": false, "next": "more", "items": [{ "cid": "c1.a", "author": "@b", "text": "an answer" }] } } } });
    let tube = |c: &mut Core, what: &str, id: &str, value: Value| call(c, "act", json!({ "name": "watch", "act": "tube", "of": { "what": what, "id": id }, "value": value }))["deeds"].clone();
    assert!(!call(&mut c, "screen", a.clone()).to_string().contains("an answer"));
    assert_eq!(tube(&mut c, "replies", "r1", Value::Null)[0]["do"], "tube");
    assert_eq!(tube(&mut c, "reply", "c1", Value::Null), json!([]));
    let open = call(&mut c, "screen", a.clone()).to_string();
    assert!(open.contains("an answer") && open.contains("More replies") && open.contains("Reply to @a"), "{open}");
    assert_eq!(tube(&mut c, "post", "c1", json!("  ")), json!([]));
    assert_eq!(tube(&mut c, "post", "c1", json!(" hello "))[0]["id"], json!({ "cid": "c1", "text": "hello" }).to_string());
    call(&mut c, "sent", json!({}));
    let shut = call(&mut c, "screen", a).to_string();
    assert!(!shut.contains("Reply to @a") && shut.contains("new1"), "{shut}");
}

#[test]
fn a_shorts_comments_open_and_close() {
    let mut c = Core::default();
    let a = json!({ "name": "shorts", "about": { "id": "abcdefgh009", "title": "Short", "channel": "A channel", "channelId": "UCa" }, "talk": { "state": "done", "count": "7", "items": [] } });
    let s = call(&mut c, "screen", a.clone());
    assert!(s.get("sheet").is_none());
    every_act_is_answered(&mut c, "shorts", &s);
    call(&mut c, "act", json!({ "name": "shorts", "act": "tube", "of": { "what": "next", "id": "" } }));
    call(&mut c, "act", json!({ "name": "shorts", "act": "comments" }));
    assert_eq!(call(&mut c, "screen", a.clone())["sheet"]["title"], "Comments 7");
    call(&mut c, "act", json!({ "name": "shorts", "act": "comments" }));
    assert!(call(&mut c, "screen", a).get("sheet").is_none());
}

#[test]
fn a_list_and_a_search() {
    let mut core = tv_core::Core::default();
    let card = serde_json::json!({ "id": "abcdefghijk", "kind": "video", "title": "One", "channel": "A", "channelId": null });
    let screen = core.screen("list", &serde_json::json!({ "title": "Watch later", "cards": [card], "more": true })).unwrap();
    assert_eq!(screen.title, "Watch later"); assert!(screen.more.is_some()); assert_eq!(screen.sections.len(), 1);
    assert!(core.screen("home", &serde_json::json!({})).unwrap().find.is_none());
    assert!(core.screen("home", &serde_json::json!({ "search": true })).unwrap().find.is_some());
    let press = |core: &mut tv_core::Core, what: &str, value: &str| core.call("act", &serde_json::json!({ "name": "home", "act": "tube", "of": { "what": what }, "value": value }).to_string());
    press(&mut core, "typing", " cats ");
    assert!(press(&mut core, "search", "").contains("search:cats"));
}
