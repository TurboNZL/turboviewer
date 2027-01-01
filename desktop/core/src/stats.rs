//! Everything the stats screens show (src/core/stats.ts). Lists keep first-seen order and stable sorting, so ties fall the same way as in the extension.
use crate::model::*;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Clone, Copy, Debug, Default)]
pub struct Range { pub from: Option<f64>, pub to: Option<f64> }

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TopRow { pub key: String, pub label: String, pub sub: String, pub plays: u32, pub ms: N, pub video_id: Option<String>, pub channel_id: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] pub pic: Option<String>, /** video, short or live, for a video */ #[serde(skip)] pub kind: String }
#[derive(Clone, Debug, Serialize)]
pub struct Streak { pub days: i64, pub from: String, pub to: String, pub running: bool }
#[derive(Debug, Serialize)]
pub struct Best { pub days: i64, pub from: Option<String>, pub to: Option<String> }
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Month { pub month: String, pub ms: N, pub plays: u32, pub new_channels: u32 }
#[derive(Debug, Default, Clone, Copy, Serialize)]
pub struct Kind { pub plays: u32, pub ms: N }
#[derive(Debug, Default, Serialize)]
pub struct Kinds { pub video: Kind, pub short: Kind, pub live: Kind, /** imported, and nobody asked YouTube yet what it was */ pub unchecked: Kind, /** asked, but the video is no longer there */ pub gone: Kind }
#[derive(Debug, Serialize)]
pub struct Named { pub name: String, pub plays: u32 }
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sessions { pub count: u32, pub longest_ms: N, pub avg_ms: N }
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnThisDay { pub year: i64, pub plays: u32, pub top: Option<String>, pub top_plays: u32 }
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct First { pub video_id: String, pub title: String, pub channel: String }

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub plays: usize, pub ms: N, pub exact_plays: usize, pub estimated_plays: usize, pub distinct_videos: usize, pub distinct_channels: usize, pub days_active: usize, pub days: N, pub avg_ms_per_day: N,
    pub longest_streak: Best, pub current_streak: i64, pub streaks: Vec<Streak>, pub first_ts: Option<N>, pub last_ts: Option<N>, pub first: Option<First>,
    pub top_videos: Vec<TopRow>, pub top_channels: Vec<TopRow>, pub top_categories: Vec<TopRow>,
    pub by_hour: Vec<N>, pub by_weekday: Vec<u32>, pub clock: Vec<Vec<u32>>, pub by_day: BTreeMap<String, N>, pub plays_by_day: BTreeMap<String, u32>, pub by_month: Vec<Month>,
    pub kinds: Kinds, pub devices: Vec<Named>, pub sessions: Sessions, pub on_this_day: Vec<OnThisDay>,
}

/// A map that remembers the order things were first seen in.
struct Tally { at: HashMap<String, usize>, rows: Vec<TopRow> }
impl Tally {
    fn new() -> Self { Tally { at: HashMap::new(), rows: Vec::new() } }
    fn hit(&mut self, key: &str, ms: f64, make: impl FnOnce() -> TopRow) -> &mut TopRow {
        let i = match self.at.get(key) { Some(&i) => i, None => { self.rows.push(make()); self.at.insert(key.into(), self.rows.len() - 1); self.rows.len() - 1 } };
        let r = &mut self.rows[i]; r.plays += 1; r.ms.0 += ms; r
    }
    fn top(mut self, n: usize) -> Vec<TopRow> { self.rows.sort_by(|a, b| b.plays.cmp(&a.plays).then(b.ms.0.total_cmp(&a.ms.0))); self.rows.truncate(n); self.rows }
}
fn row(key: &str, label: &str, sub: &str) -> TopRow { TopRow { key: key.into(), label: label.into(), sub: sub.into(), plays: 0, ms: N(0.0), video_id: None, channel_id: None, pic: None, kind: String::new() } }

/// Exact watches need at least `min_ms`; imported ones always count. Inside `range`.
pub fn select<'a>(all: &[&'a Watch], r: Range, min_ms: f64) -> Vec<&'a Watch> {
    all.iter().copied().filter(|w| (!w.exact || w.ms.0 >= min_ms) && r.from.is_none_or(|f| w.ts.0 >= f) && r.to.is_none_or(|t| w.ts.0 < t)).collect()
}
pub fn by_time(v: &mut [&Watch]) { v.sort_by(|a, b| a.ts.0.total_cmp(&b.ts.0)); }

pub fn compute(all: &[&Watch], range: Range, min_ms: f64, now: f64, top_n: usize, tz: &Tz) -> Stats {
    let mut rows = select(all, range, min_ms); by_time(&mut rows);
    let (mut videos, mut channels, mut cats) = (Tally::new(), Tally::new(), Tally::new());
    let (mut by_hour, mut by_weekday, mut clock) = (vec![N(0.0); 24], vec![0u32; 7], vec![vec![0u32; 24]; 7]);
    let (mut by_day, mut plays_by_day): (BTreeMap<Day, f64>, BTreeMap<Day, u32>) = Default::default();
    let mut months: BTreeMap<String, Month> = BTreeMap::new();
    let mut devices: Vec<Named> = Vec::new();
    let mut kinds = Kinds::default();
    // a channel is new in a month when no watch before the range, or earlier in it, was of it
    let mut seen: HashSet<String> = range.from.map_or_else(HashSet::new, |f| all.iter().filter(|w| w.ts.0 < f).map(|w| w.channel_key()).collect());
    // a channel's picture from any watch of it: an imported watch has none of its own
    let mut pics: HashMap<String, &str> = HashMap::new();
    for w in all { if let Some(a) = w.avatar.as_deref().filter(|a| !a.is_empty()) { pics.insert(w.channel_key(), a); } }
    let (mut ms, mut exact) = (0.0, 0);
    for w in &rows {
        ms += w.ms.0; exact += usize::from(w.exact);
        let v = videos.hit(&w.video_id, w.ms.0, || TopRow { video_id: Some(w.video_id.clone()), channel_id: w.channel_id.clone(), kind: w.kind.clone(), ..row(&w.video_id, &w.title, &w.channel) });
        if v.kind == "video" && w.kind != "video" { v.kind = w.kind.clone(); } // an imported Short says "video" until one was watched here
        let key = w.channel_key(); let known = !unknown_channel(&w.channel); // "Unknown channel" is a gap in the data, not a channel
        if known {
            let r = channels.hit(&key, w.ms.0, || TopRow { channel_id: w.channel_id.clone(), ..row(&key, &w.channel, "") });
            if r.channel_id.is_none() { r.channel_id = w.channel_id.clone(); }
            if r.pic.is_none() { r.pic = pics.get(&key).map(|s| s.to_string()); }
        }
        let k = match w.known_kind() { "short" => &mut kinds.short, "live" => &mut kinds.live, "unchecked" => &mut kinds.unchecked, "gone" => &mut kinds.gone, _ => &mut kinds.video }; k.plays += 1; k.ms.0 += w.ms.0;
        if let Some(c) = w.category.as_deref().filter(|c| !c.is_empty()) { let k = c.to_lowercase(); cats.hit(&k, w.ms.0, || row(&k, c, "")); }
        let (d, h) = tz.local(w.ts.0); let wd = (weekday(d) + 6) % 7;
        by_hour[h].0 += w.ms.0; by_weekday[wd] += 1; clock[wd][h] += 1;
        *by_day.entry(d).or_default() += w.ms.0; *plays_by_day.entry(d).or_default() += 1;
        let mk = day_key(d)[..7].to_string(); let m = months.entry(mk.clone()).or_insert(Month { month: mk, ms: N(0.0), plays: 0, new_channels: 0 });
        m.ms.0 += w.ms.0; m.plays += 1; if known && seen.insert(key) { m.new_channels += 1; }
        let dev = w.device.as_deref().unwrap_or("Unknown"); match devices.iter_mut().find(|x| x.name == dev) { Some(x) => x.plays += 1, None => devices.push(Named { name: dev.into(), plays: 1 }) }
    }
    devices.sort_by(|a, b| b.plays.cmp(&a.plays));

    // sessions: a gap of 30 minutes ends one; only exact watches have a start
    let (mut count, mut longest, mut total, mut cur, mut end) = (0u32, 0.0f64, 0.0, 0.0, f64::NEG_INFINITY);
    for w in rows.iter().filter(|w| w.exact) {
        if w.ts.0 - w.ms.0 - end > 1_800_000.0 { if cur > 0.0 { count += 1; longest = longest.max(cur); total += cur; } cur = 0.0; }
        cur += w.ms.0; end = w.ts.0;
    }
    if cur > 0.0 { count += 1; longest = longest.max(cur); total += cur; }

    // runs of days with at least one watch
    let days: Vec<Day> = plays_by_day.keys().copied().collect();
    let mut runs: Vec<(i64, Day, Day)> = Vec::new();
    for &d in &days { match runs.last_mut() { Some(r) if r.2 + 1 == d => { r.0 += 1; r.2 = d; } _ => runs.push((1, d, d)) } }
    let best = runs.iter().fold(None::<(i64, Day, Day)>, |b, r| if b.is_none_or(|b| r.0 > b.0) { Some(*r) } else { b });
    let today = tz.day(now);
    let current_streak = runs.iter().find(|r| r.1 <= today && r.2 >= today).map(|r| today - r.1 + 1).or_else(|| runs.iter().find(|r| r.2 == today - 1).map(|r| r.0)).unwrap_or(0);
    let running = days.last().filter(|d| **d == today || **d == today - 1).copied();
    let mut st: Vec<_> = runs.iter().filter(|r| r.0 >= 2 || Some(r.2) == running).collect();
    st.sort_by(|a, b| b.0.cmp(&a.0).then(b.2.cmp(&a.2))); st.truncate(8);

    let (first, last) = (rows.first().map(|w| w.ts.0), rows.last().map(|w| w.ts.0));
    let span = match (first, last) { (Some(f), Some(l)) => round((l.max(range.to.unwrap_or(l)) - f.min(range.from.unwrap_or(f))) / DAY).max(1.0), _ => 0.0 };

    // the same calendar day in earlier years, whatever the range
    let (ty, tm, td) = civil(today); let mut years: BTreeMap<i64, Vec<(String, u32)>> = BTreeMap::new();
    for w in all.iter().filter(|w| !w.exact || w.ms.0 >= min_ms) {
        let (y, m, d) = civil(tz.day(w.ts.0)); if (m, d) != (tm, td) || y == ty { continue; }
        let k = format!("{} · {}", w.title, w.channel); let l = years.entry(y).or_default(); match l.iter_mut().find(|x| x.0 == k) { Some(x) => x.1 += 1, None => l.push((k, 1)) }
    }
    let on_this_day = years.into_iter().rev().map(|(year, mut l)| { let plays = l.iter().map(|x| x.1).sum(); l.sort_by(|a, b| b.1.cmp(&a.1)); OnThisDay { year, plays, top: l.first().map(|x| x.0.clone()), top_plays: l.first().map_or(0, |x| x.1) } }).collect();

    Stats {
        plays: rows.len(), ms: N(ms), exact_plays: exact, estimated_plays: rows.len() - exact, distinct_videos: videos.rows.len(), distinct_channels: channels.rows.len(), days_active: days.len(), days: N(span),
        avg_ms_per_day: N(if span > 0.0 { ms / span } else { 0.0 }), longest_streak: Best { days: best.map_or(0, |b| b.0), from: best.map(|b| day_key(b.1)), to: best.map(|b| day_key(b.2)) }, current_streak,
        streaks: st.into_iter().map(|r| Streak { days: r.0, from: day_key(r.1), to: day_key(r.2), running: Some(r.2) == running }).collect(),
        first_ts: first.map(N), last_ts: last.map(N), first: rows.first().map(|w| First { video_id: w.video_id.clone(), title: w.title.clone(), channel: w.channel.clone() }),
        top_videos: videos.top(top_n), top_channels: channels.top(top_n), top_categories: cats.top(top_n), by_hour, by_weekday, clock,
        by_day: by_day.into_iter().map(|(d, v)| (day_key(d), N(v))).collect(), plays_by_day: plays_by_day.into_iter().map(|(d, v)| (day_key(d), v)).collect(), by_month: months.into_values().collect(),
        kinds, devices, sessions: Sessions { count, longest_ms: N(longest), avg_ms: N(if count > 0 { total / f64::from(count) } else { 0.0 }) }, on_this_day,
    }
}

#[derive(Debug, Serialize)]
pub struct Point { pub label: String, pub full: String, pub value: N }
#[derive(Debug, Serialize)]
pub struct Series { pub unit: &'static str, pub points: Vec<Point> }

/// The range as an unbroken line: a point per day up to about three months, else per month, with empty stretches as zero.
pub fn series(s: &Stats, range: Range, now: f64, by_ms: bool, tz: &Tz) -> Series {
    let Some(first) = s.first_ts else { return Series { unit: "month", points: vec![] } };
    let get = |k: &str| if by_ms { s.by_day.get(k).map_or(0.0, |v| v.0) } else { f64::from(s.plays_by_day.get(k).copied().unwrap_or(0)) };
    let start = range.from.unwrap_or(first.0); let end = start.max(range.to.map_or_else(|| now.max(s.last_ts.map_or(now, |l| l.0)), |t| t - 1.0));
    let (a, b) = (tz.day(start), tz.day(end)); let ((ay, am, _), (by, bm, _)) = (civil(a), civil(b));
    if round((end - start) / DAY) + 1.0 <= 92.0 {
        return Series { unit: "day", points: (a..=b).map(|d| { let (y, m, dd) = civil(d); Point { label: format!("{dd} {}{}", MONTHS[m as usize - 1], if ay != by { format!(" {:02}", y % 100) } else { String::new() }), full: date_string(d), value: N(get(&day_key(d))) } }).collect() };
    }
    let mut per: HashMap<String, f64> = HashMap::new();
    if by_ms { for (k, v) in &s.by_day { *per.entry(k[..7].into()).or_default() += v.0; } } else { for (k, v) in &s.plays_by_day { *per.entry(k[..7].into()).or_default() += f64::from(*v); } }
    let (mut y, mut m, mut points) = (ay, am, vec![]);
    while (y, m) <= (by, bm) {
        points.push(Point { label: format!("{} {:02}", MONTHS[m as usize - 1], y % 100), full: format!("{} {y}", MONTHS[m as usize - 1]), value: N(per.get(&format!("{y}/{m:02}")).copied().unwrap_or(0.0)) });
        m += 1; if m > 12 { m = 1; y += 1; }
    }
    Series { unit: "month", points }
}
