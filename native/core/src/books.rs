//! Keeping the history: Google Takeout, imported files, profiles, repairs and merging (src/core/takeout.ts, imports.ts, accounts.ts, heal.ts, backup.ts and the
//! two repair files). Functions that change watches return only the changed ones, so the host stores just those.
use crate::model::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

// ---------- Takeout ----------
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Skipped { pub ads: usize, pub no_video: usize, pub other: usize }

fn word(s: &str) -> bool { s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-') }
fn video_id(s: &str) -> Option<String> { (s.len() == 11 && word(s)).then(|| s.to_string()) }
fn split_url(u: &str) -> Option<(String, &str, &str)> {
    let r = u.strip_prefix("https://").or_else(|| u.strip_prefix("http://"))?; let r = r.split('#').next()?;
    let (hp, q) = r.split_once('?').unwrap_or((r, "")); let (h, p) = match hp.find('/') { Some(i) => (&hp[..i], &hp[i..]), None => (hp, "/") };
    Some((h.split(':').next()?.to_lowercase(), p, q))
}
fn video_of(url: &str) -> Option<(String, &'static str)> {
    let (h, p, q) = split_url(url)?;
    if h == "youtu.be" { return video_id(&p[1..]).map(|i| (i, "video")); }
    if h != "youtube.com" && !h.ends_with(".youtube.com") { return None; }
    for (pre, kind) in [("/shorts/", "short"), ("/live/", "live")] { if let Some(i) = p.strip_prefix(pre).and_then(|r| r.get(..11)).and_then(video_id) { return Some((i, kind)); } }
    q.split('&').find_map(|kv| kv.strip_prefix("v=")).and_then(video_id).map(|i| (i, "video"))
}
fn channel_of(url: &str) -> Option<String> { let i = url.find("/channel/UC")? + 9; url.get(i..i + 24).filter(|s| word(s)).map(Into::into) }
/// "2026-12-01T10:00:00.123Z" or with an offset, as ms.
pub fn iso(s: &str) -> Option<f64> {
    let n = |a: usize, b: usize| s.get(a..b)?.parse::<i64>().ok();
    if s.as_bytes().get(10) != Some(&b'T') { return None; }
    let (d, h, m, sec) = (from_civil(n(0, 4)?, n(5, 7)?, n(8, 10)?), n(11, 13)?, n(14, 16)?, n(17, 19)?);
    let mut rest = s.get(19..)?; let mut ms = 0.0;
    if let Some(r) = rest.strip_prefix('.') { let e = r.find(|c: char| !c.is_ascii_digit()).unwrap_or(r.len()); ms = (format!("0.{}", &r[..e]).parse::<f64>().ok()? * 1000.0).floor(); rest = &r[e..]; }
    let off = match rest.as_bytes().first() { Some(b'Z') => 0, Some(c @ (b'+' | b'-')) => { let v = rest.get(1..3)?.parse::<i64>().ok()? * 60 + rest.get(rest.len() - 2..)?.parse::<i64>().ok()?; if *c == b'+' { v } else { -v } } _ => return None };
    Some(d as f64 * DAY + ((h * 60 + m - off) * 60 + sec) as f64 * 1000.0 + ms)
}

pub fn takeout(json: &Value, device: &str, import_id: &str) -> Result<(Vec<Watch>, Skipped, usize), String> {
    let list = json.as_array().ok_or("This is not a Takeout watch-history.json (expected a list of entries).")?;
    let (mut skipped, mut out) = (Skipped::default(), vec![]);
    for e in list {
        if !e.is_object() { skipped.other += 1; continue; }
        if e["details"].as_array().is_some_and(|d| d.iter().any(|x| x["name"].as_str().is_some_and(|n| n.to_lowercase().contains("google ads")))) { skipped.ads += 1; continue; }
        let (title, url) = (e["title"].as_str().unwrap_or(""), e["titleUrl"].as_str());
        let (Some(name), Some(url)) = (title.strip_prefix("Watched "), url.filter(|u| !u.is_empty())) else { if url.is_none() && title.starts_with("Watched") { skipped.no_video += 1 } else { skipped.other += 1 } continue; };
        let (Some((id, kind)), Some(ts)) = (video_of(url), e["time"].as_str().and_then(iso)) else { skipped.other += 1; continue; };
        let ch = &e["subtitles"][0];
        out.push(Watch { id: format!("tk-{ts}-{id}"), ts: N(ts), ms: N(0.0), exact: false, video_id: id, title: name.into(), channel: ch["name"].as_str().unwrap_or(UNKNOWN_CHANNEL).into(), channel_id: ch["url"].as_str().and_then(channel_of), kind: kind.into(), length: None, reached: None,
            source: "takeout".into(), device: Some(device.into()), asked: None, import_id: (!import_id.is_empty()).then(|| import_id.into()), avatar: None, account: None, platform: None, category: None, more: Default::default() });
    }
    out.sort_by(|a, b| a.ts.0.total_cmp(&b.ts.0));
    Ok((out, skipped, list.len()))
}
/// Takeout and the recorder both have a watch where the history overlaps: the imported one goes when the recorded one is within ten minutes of it.
pub fn drop_twins(all: Vec<Watch>) -> Vec<Watch> {
    let mut by: HashMap<&str, Vec<(f64, f64)>> = HashMap::new();
    for w in all.iter().filter(|w| w.exact) { by.entry(&w.video_id).or_default().push((w.ts.0 - w.ms.0 - 600_000.0, w.ts.0 + 600_000.0)); }
    if by.is_empty() { return all; }
    let keep: Vec<bool> = all.iter().map(|w| w.exact || !by.get(w.video_id.as_str()).is_some_and(|l| l.iter().any(|r| w.ts.0 >= r.0 && w.ts.0 <= r.1))).collect();
    let mut k = keep.into_iter(); all.into_iter().filter(|_| k.next().unwrap_or(true)).collect()
}

// ---------- imported files ----------
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct ImportInfo { pub id: String, pub name: String, pub at: N, #[serde(default = "tk")] pub kind: String, #[serde(default, skip_serializing_if = "std::ops::Not::not")] pub hidden: bool, #[serde(default, skip_serializing_if = "Option::is_none")] pub account: Option<String> }
fn tk() -> String { "takeout".into() }
pub const LEGACY: &str = "~earlier";
pub const RECORDED: &str = "~recorded";
pub fn import_id(name: &str, size: u64) -> String {
    let mut h: u32 = 0x811c_9dc5; for c in format!("{name}|{size}").chars() { h = (h ^ c as u32).wrapping_mul(0x0100_0193); }
    let mut s = vec![]; loop { s.push(char::from_digit(h % 36, 36).unwrap()); h /= 36; if h == 0 { break; } } format!("imp-{}", s.iter().rev().collect::<String>())
}
pub fn group_of(w: &Watch) -> &str { match w.import_id.as_deref() { Some(i) if !i.is_empty() => i, _ if w.source == "takeout" => LEGACY, _ => RECORDED } }
#[derive(Debug, Serialize)]
pub struct Group { pub account: String, pub id: String, pub name: String, pub at: Option<N>, pub count: usize, pub from: Option<N>, pub to: Option<N>, pub hidden: bool, pub known: bool, pub kind: &'static str }
pub fn groups(all: &[&Watch], infos: &[ImportInfo]) -> Vec<Group> {
    let mut out: Vec<Group> = infos.iter().map(|i| Group { account: i.account.clone().unwrap_or_default(), id: i.id.clone(), name: i.name.clone(), at: Some(i.at), count: 0, from: None, to: None, hidden: i.hidden, known: true, kind: if i.id == LEGACY { "earlier" } else { "file" } }).collect();
    for w in all {
        let id = group_of(w);
        let i = out.iter().position(|g| g.id == id).unwrap_or_else(|| { let (name, known, kind) = match id { RECORDED => ("Recorded on this device", true, "recorded"), LEGACY => ("Earlier imports (file not recorded)", false, "earlier"), _ => ("Imported file", false, "file") };
            out.push(Group { account: String::new(), id: id.into(), name: name.into(), at: None, count: 0, from: None, to: None, hidden: false, known, kind }); out.len() - 1 });
        let filed = i < infos.len(); let g = &mut out[i];
        g.count += 1; g.from = Some(N(g.from.map_or(w.ts.0, |f| f.0.min(w.ts.0)))); g.to = Some(N(g.to.map_or(w.ts.0, |f| f.0.max(w.ts.0))));
        // a group with no file record takes the profile its watches carry, when they all agree
        if !filed { if let Some(a) = &w.account { g.account = if g.count == 1 || g.account == *a { a.clone() } else { String::new() }; } }
    }
    out.sort_by(|a, b| (b.kind == "recorded").cmp(&(a.kind == "recorded")).then(b.at.map_or(0.0, |x| x.0).total_cmp(&a.at.map_or(0.0, |x| x.0))));
    out
}
/// What counts in the stats: everything but the watches of a hidden file.
pub fn visible<'a>(all: &'a [Watch], infos: &[ImportInfo]) -> Vec<&'a Watch> {
    let h: HashSet<&str> = infos.iter().filter(|i| i.hidden).map(|i| i.id.as_str()).collect();
    all.iter().filter(|w| h.is_empty() || w.source != "takeout" || !h.contains(group_of(w))).collect()
}
pub fn upsert(infos: &mut Vec<ImportInfo>, mut next: ImportInfo) {
    if let Some(i) = infos.iter().position(|i| i.id == next.id) { let old = infos.remove(i); next.hidden |= old.hidden; if next.account.as_deref().unwrap_or("").is_empty() { next.account = old.account; } }
    infos.push(next);
}

// ---------- profiles ----------
pub fn clean_account(s: &str) -> String { s.trim_start_matches(|c: char| c == '~' || c.is_whitespace()).trim().chars().take(40).collect() }
#[derive(Debug, Serialize)]
pub struct Account { pub name: String, pub count: usize }
pub fn accounts(all: &[Watch]) -> Vec<Account> {
    let mut m: Vec<Account> = vec![]; for w in all { let a = w.account.as_deref().unwrap_or(""); match m.iter_mut().find(|x| x.name == a) { Some(x) => x.count += 1, None => m.push(Account { name: a.into(), count: 1 }) } }
    m.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))); m
}

// ---------- repairs ----------
/// Fills in what other watches already know: a channel's name and id, and which imported videos are Shorts. Never guesses where watches disagree.
pub fn heal(all: &[Watch]) -> Vec<Watch> {
    let mut by_video: HashMap<&str, Option<(&str, Option<&str>)>> = HashMap::new(); let mut ids: HashMap<String, HashSet<&str>> = HashMap::new();
    let has = |w: &'_ Watch| w.channel_id.as_deref().filter(|c| !c.is_empty()).map(str::to_string);
    for w in all.iter().filter(|w| !unknown_channel(&w.channel)) {
        let mine = (w.channel.as_str(), w.channel_id.as_deref().filter(|c| !c.is_empty()));
        match by_video.get(w.video_id.as_str()).copied() {
            None => { by_video.insert(&w.video_id, Some(mine)); }
            Some(Some(seen)) => match (seen.1, mine.1) { (Some(a), Some(b)) if a != b => { by_video.insert(&w.video_id, None); } (None, Some(_)) => { by_video.insert(&w.video_id, Some(mine)); } _ => {} },
            Some(None) => {}
        }
        if let Some(c) = mine.1 { ids.entry(w.channel.to_lowercase()).or_default().insert(c); }
    }
    let shorts: HashSet<&str> = all.iter().filter(|w| w.kind == "short" && w.source != "takeout").map(|w| w.video_id.as_str()).collect();
    // YouTube was asked about this video before (an earlier import, another device): its answer holds for every watch of it
    let asked: HashMap<&str, &Watch> = all.iter().filter(|w| w.asked.is_some()).map(|w| (w.video_id.as_str(), w)).collect();
    all.iter().filter_map(|w| {
        let mut n = w.clone(); let a = if w.source == "takeout" && w.asked.is_none() { asked.get(w.video_id.as_str()) } else { None };
        if let Some(a) = a { n.asked = a.asked.clone(); n.length = w.length.or(a.length); }
        if w.source == "takeout" && w.kind == "video" { if shorts.contains(w.video_id.as_str()) { n.kind = "short".into(); } else if let Some(k) = a.and_then(|a| a.asked.as_ref()).filter(|k| *k != "gone") { n.kind = k.clone(); } }
        if unknown_channel(&w.channel) { if let Some(Some(v)) = by_video.get(w.video_id.as_str()) { n.channel = v.0.into(); if n.channel_id.is_none() { n.channel_id = v.1.map(Into::into); } } }
        if has(&n).is_none() && !unknown_channel(&n.channel) { if let Some(s) = ids.get(&n.channel.to_lowercase()) { if s.len() == 1 { n.channel_id = s.iter().next().map(|c| c.to_string()); } } }
        (n.channel != w.channel || n.channel_id != w.channel_id || n.kind != w.kind || a.is_some()).then_some(n)
    }).collect()
}
/// Distinct videos to ask YouTube about, newest watch first: what an imported one was, and who made one without a channel (src/core/kinds.ts).
pub fn to_ask(all: &[Watch]) -> Vec<&str> {
    let mut l: Vec<&Watch> = all.iter().filter(|w| w.asked.is_none() && w.platform.is_none() && w.video_id.len() == 11 && word(&w.video_id) && ((w.source == "takeout" && w.kind == "video") || unknown_channel(&w.channel))).collect(); l.sort_by(|a, b| b.ts.0.total_cmp(&a.ts.0));
    let mut seen = HashSet::new(); l.into_iter().map(|w| w.video_id.as_str()).filter(|v| seen.insert(*v)).collect()
}
/// How many different videos YouTube has answered about: the other half of `to_ask`.
pub fn told(all: &[Watch]) -> usize { all.iter().filter(|w| w.asked.is_some()).map(|w| w.video_id.as_str()).collect::<HashSet<_>>().len() }
/// How YouTube is asked: its player's own question, cut down to what `read_answer` reads (some 300 bytes). It needs no sign-in, and says nothing about the person.
pub fn question() -> Value {
    serde_json::json!({ "url": "https://www.youtube.com/youtubei/v1/player?prettyPrint=false", "mask": "playabilityStatus.status,videoDetails(videoId,lengthSeconds,isLiveContent,channelId,author),microformat.playerMicroformatRenderer.isShortsEligible",
        "body": { "context": { "client": { "clientName": "WEB", "clientVersion": "2.20261220.00.00", "hl": "en" } } } })
}
#[derive(Clone, Debug, PartialEq)]
pub struct Said { pub is: &'static str, pub length: Option<N>, pub channel: String, pub channel_id: Option<String> }
/// What YouTube's player answer says about a video. None when it says nothing about it (asked to slow down, to sign in, to prove one is a person).
pub fn read_answer(o: &Value) -> Option<Said> {
    let d = &o["videoDetails"]; let t = |k: &str| d[k].as_str().unwrap_or("").to_string();
    if t("videoId").is_empty() { return (o["playabilityStatus"]["status"] == "ERROR").then_some(Said { is: "gone", length: None, channel: String::new(), channel_id: None }); }
    let is = if d["isLiveContent"] == true { "live" } else if o["microformat"]["playerMicroformatRenderer"]["isShortsEligible"] == true { "short" } else { "video" };
    Some(Said { is, length: t("lengthSeconds").parse().ok().filter(|n| is != "live" && *n > 0.0).map(N), channel: t("author"), channel_id: Some(t("channelId")).filter(|c| !c.is_empty()) })
}
/// The watches an answer changes. What was recorded here keeps its own kind and length; only a missing channel is filled in. A length is the video's, never time watched.
pub fn apply_said(all: &[Watch], said: &HashMap<String, Said>) -> Vec<Watch> {
    all.iter().filter(|w| w.asked.is_none() && w.platform.is_none()).filter_map(|w| said.get(&w.video_id).map(|s| {
        let mut n = Watch { asked: Some(s.is.into()), ..w.clone() };
        if w.source == "takeout" && s.is != "gone" { if w.kind == "video" { n.kind = s.is.into(); } n.length = w.length.or(s.length); }
        if unknown_channel(&w.channel) && !s.channel.is_empty() { n.channel = s.channel.clone(); n.channel_id = w.channel_id.clone().or(s.channel_id.clone()); }
        n
    })).collect()
}
/// Channels with watches but no picture and no earlier answer, most watched first.
pub fn channels_to_check(all: &[Watch], known: &HashMap<String, String>) -> Vec<String> {
    let (mut has, mut l): (HashSet<&str>, Vec<(&str, usize)>) = Default::default(); let mut at: HashMap<&str, usize> = HashMap::new();
    for w in all { let Some(c) = w.channel_id.as_deref() else { continue }; if w.avatar.as_deref().is_some_and(|a| !a.is_empty()) { has.insert(c); } let i = *at.entry(c).or_insert_with(|| { l.push((c, 0)); l.len() - 1 }); l[i].1 += 1; }
    l.retain(|x| !has.contains(x.0) && !known.contains_key(x.0) && x.0.len() == 24 && x.0.starts_with("UC") && word(x.0)); l.sort_by(|a, b| b.1.cmp(&a.1)); l.into_iter().map(|x| x.0.into()).collect()
}
pub fn apply_answers(all: &[Watch], shorts: &HashMap<String, bool>, pics: &HashMap<String, String>) -> Vec<Watch> {
    all.iter().filter_map(|w| {
        let s = w.source == "takeout" && w.kind == "video" && shorts.get(&w.video_id) == Some(&true);
        let p = if w.avatar.as_deref().unwrap_or("").is_empty() { w.channel_id.as_ref().and_then(|c| pics.get(c)).filter(|u| !u.is_empty()) } else { None };
        (s || p.is_some()).then(|| { let mut n = w.clone(); if s { n.kind = "short".into(); } if let Some(p) = p { n.avatar = Some(p.clone()); } n })
    }).collect()
}

// ---------- merging ----------
/// Merges watches in, by id: the same backup twice changes nothing. A watch that was synced while it still played takes the longer record. Returns (merged, added).
pub fn merge(have: Vec<Watch>, incoming: Vec<Watch>) -> (Vec<Watch>, usize) {
    let mut at: HashMap<String, usize> = have.iter().enumerate().map(|(i, w)| (w.id.clone(), i)).collect(); let mut all = have; let mut added = 0usize;
    for w in incoming {
        match at.get(&w.id) {
            None => { at.insert(w.id.clone(), all.len()); all.push(w); added += 1; }
            Some(&i) => { let m = &mut all[i]; if w.asked.is_some() && m.asked.is_none() && !m.exact { m.asked = w.asked; m.kind = w.kind; m.length = w.length; } // the other device asked YouTube about it
                else if w.exact && m.exact && w.ms.0 > m.ms.0 { let old = m.clone(); let mut more = old.more; more.extend(w.more.clone());
                *m = Watch { import_id: w.import_id.clone().or(old.import_id), avatar: w.avatar.clone().or(old.avatar), account: w.account.clone().or(old.account), platform: w.platform.clone().or(old.platform), category: w.category.clone().or(old.category), more, ..w }; } }
        }
    }
    let n = all.len(); let mut all = drop_twins(all); all.sort_by(|a, b| a.ts.0.total_cmp(&b.ts.0));
    let gone = n - all.len(); (all, added.saturating_sub(gone))
}
