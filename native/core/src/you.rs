//! You: the ways to what is yours on YouTube, today in figures, what was watched last, and the accounts.
use crate::{model::*, screens::*, settings, stats};
use serde_json::{json, Value};
use turbo_screens::*;

const LINKS: [(&str, &str, Icon, &str); 6] = [
    ("Subscriptions", "New videos from your channels", Icon::Rss, "/feed/subscriptions"), ("Watch later", "Saved for later", Icon::Clock, "/playlist?list=WL"), ("Liked videos", "Everything you liked", Icon::Heart, "/playlist?list=LL"),
    ("Playlists", "Your own and saved ones", Icon::ListVideo, "/feed/playlists"), ("YouTube’s history", "What YouTube remembers", Icon::History, "/feed/history"), ("Twitch", "Who is live now", Icon::Tv, ""),
];

pub fn screen(watches: &[&Watch], kept: &Value, app: &Value, tz: &Tz, now: f64) -> Screen {
    let links = LINKS.iter().map(|(title, note, icon, path)| Link { title: (*title).into(), note: (*note).into(), icon: *icon, act: if path.is_empty() { act("visit").of(json!("twitch")) } else { act("list").of(json!({ "path": path, "title": title })) } }).collect();
    let today = tz.day(now); let l: Vec<&Watch> = watches.iter().copied().filter(|w| tz.day(w.ts.0) == today).collect(); let x = stats::compute(&l, stats::Range::default(), 0.0, now, 1, tz);
    let mut n = vec![Number { big: thousands(x.plays), small: if x.plays == 1 { "watch" } else { "watches" }.into() }]; if x.ms.0 > 0.0 { n.push(Number { big: duration(x.ms.0), small: "watched".into() }); } n.push(Number { big: thousands(x.distinct_channels), small: if x.distinct_channels == 1 { "channel" } else { "channels" }.into() });
    let mut out = vec![section("links", "", vec![Part::Links { links }]).bare(), section("today", "Today", vec![if x.plays == 0 { quiet("Nothing yet.") } else { Part::Numbers { numbers: n, tiles: false } }]).wide()];
    let mut last: Vec<&Watch> = vec![]; let mut l: Vec<&Watch> = watches.iter().copied().filter(|w| !w.twitch()).collect(); stats::by_time(&mut l);
    for w in l.iter().rev() { if !last.iter().any(|x| x.video_id == w.video_id) { last.push(w); } if last.len() == 12 { break; } }
    if !last.is_empty() { out.push(section("recent", "Watched recently", vec![Part::Shelf { items: last.iter().map(|w| Tile { title: w.title.clone(), note: if unknown_channel(&w.channel) { String::new() } else { w.channel.clone() }, picture: Picture { url: if kept["thumbs"] == false { String::new() } else { thumb(&w.video_id) }, ..Picture::default() }, act: open_video(&w.video_id, &w.kind).map(|p| act("play").of(p)) }).collect() }]).bare()); }
    out.push(settings::accounts(app).wide()); Screen { sections: out, ..Screen::default() }
}
pub fn go(u: &Value) -> Result<Vec<Deed>, String> {
    let of = &u["of"]; Ok(vec![match s(u, "act") {
        "list" => Deed::List { path: s(of, "path").into(), title: s(of, "title").into() },
        "play" => Deed::Play { path: of.as_str().unwrap_or("").into() },
        "visit" => Deed::Visit { place: of.as_str().unwrap_or("").into() },
        x => return Err(format!("You has no \"{x}\"")),
    }])
}
