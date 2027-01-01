//! The interesting things in a history (src/core/insights.ts). Each one guards itself: it shows only when there is enough to say something honest.
use crate::{model::*, stats::{by_time, select, Range}};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Serialize)]
pub struct Insight { pub id: &'static str, pub title: &'static str, pub text: String, pub value: String, pub needs: &'static str }
fn pct(x: f64) -> String { format!("{}%", round(x * 100.0)) }
fn plural(n: usize, one: &str) -> String { if n == 1 { format!("1 {one}") } else { format!("{n} {one}s") } }
struct Group { label: String, plays: usize, ms: f64, first: f64, last: f64, comp: Vec<f64> }
fn group(rows: &[&Watch], key: impl Fn(&Watch) -> String, label: impl Fn(&Watch) -> String) -> Vec<Group> {
    let (mut at, mut out): (HashMap<String, usize>, Vec<Group>) = Default::default();
    for w in rows {
        let i = *at.entry(key(w)).or_insert_with(|| { out.push(Group { label: label(w), plays: 0, ms: 0.0, first: w.ts.0, last: w.ts.0, comp: vec![] }); out.len() - 1 });
        let g = &mut out[i]; g.plays += 1; g.ms += w.ms.0; g.first = g.first.min(w.ts.0); g.last = g.last.max(w.ts.0); if let Some(c) = w.completion() { g.comp.push(c); }
    }
    out
}
fn avg(a: &[f64]) -> f64 { a.iter().sum::<f64>() / a.len() as f64 }

pub fn compute(all: &[&Watch], range: Range, min_ms: f64, now: f64, tz: &Tz) -> Vec<Insight> {
    let mut rows = select(all, range, min_ms); by_time(&mut rows);
    let exact: Vec<&Watch> = rows.iter().copied().filter(|w| w.exact).collect();
    let mut out = vec![];
    if rows.len() < 5 { return out; }
    let mut push = |id, title, value: String, needs, text: String| out.push(Insight { id, title, text, value, needs });
    let mut channels = group(&rows, |w| w.channel_key(), |w| w.channel.clone());
    let total: f64 = exact.iter().map(|w| w.ms.0).sum();

    let comps: Vec<f64> = exact.iter().filter_map(|w| w.completion()).collect();
    if comps.len() >= 20 {
        let a = pct(avg(&comps));
        push("completion", "Finisher or sampler?", a.clone(), "exact", format!("On average you watch {a} of a video before leaving. {} of {} were watched to the end (90% or more).", comps.iter().filter(|c| **c >= 0.9).count(), comps.len()));
        let with: Vec<&Watch> = exact.iter().copied().filter(|w| w.completion().is_some()).collect();
        let mut cg: Vec<(String, f64)> = group(&with, |w| w.channel_key(), |w| w.channel.clone()).into_iter().filter(|g| g.comp.len() >= 5).map(|g| (g.label, avg(&g.comp))).collect();
        cg.sort_by(|a, b| b.1.total_cmp(&a.1));
        if cg.len() >= 2 { let (hi, lo) = (&cg[0], &cg[cg.len() - 1]); push("completion-channels", "Always finished vs always dropped", format!("{} / {}", pct(hi.1), pct(lo.1)), "exact", format!("You watch {} of {}'s videos, but only {} of {}'s.", pct(hi.1), hi.0, pct(lo.1), lo.0)); }
    }
    if exact.len() >= 30 {
        let b = exact.iter().filter(|w| w.ms.0 < 30_000.0).count(); let p = pct(b as f64 / exact.len() as f64);
        if b > 0 { push("bounce", "Quick exits", p.clone(), "exact", format!("{} ({p}) were closed or skipped within 30 seconds.", plural(b, "video"))); }
    }
    let mut repeats: Vec<Group> = group(&rows, |w| w.video_id.clone(), |w| w.title.clone()).into_iter().filter(|g| g.plays >= 2).collect();
    if !repeats.is_empty() {
        let share = repeats.iter().map(|g| g.plays - 1).sum::<usize>() as f64 / rows.len() as f64; repeats.sort_by(|a, b| b.plays.cmp(&a.plays)); let b = &repeats[0];
        if b.plays >= 3 { push("rewatch", "On repeat", format!("{}×", b.plays), "any", format!("\"{}\" is your most rewatched video, played {} times. {} of all your watches are repeats.", b.label, b.plays, pct(share))); }
    }
    let shorts: Vec<_> = rows.iter().filter(|w| w.kind == "short").collect();
    let known = rows.iter().filter(|w| !matches!(w.known_kind(), "unchecked" | "gone")).count(); // of an imported watch nobody asked about, nothing is known
    if known >= 30 && !shorts.is_empty() {
        let p = pct(shorts.len() as f64 / known as f64); let sm: f64 = shorts.iter().map(|w| w.ms.0).sum();
        push("shorts", "Shorts share", p.clone(), "any", format!("{p} of {} is Shorts{}.", if known < rows.len() { "the watches whose kind is known" } else { "what you open" }, if total > 0.0 { format!(", but they take only {} of your watch time", pct(sm / total)) } else { String::new() }));
    }
    if exact.len() >= 10 {
        let (mut best, mut cur, mut end) = ((0.0, 0.0, 0), (0.0, 0.0, 0), f64::NEG_INFINITY);
        for w in &exact { let start = w.ts.0 - w.ms.0; if start - end > 1_800_000.0 { if cur.0 > best.0 { best = cur; } cur = (0.0, start, 0); } cur.0 += w.ms.0; cur.2 += 1; end = w.ts.0; }
        if cur.0 > best.0 { best = cur; }
        if best.0 >= 3_600_000.0 { push("binge", "Longest binge", duration(best.0), "exact", format!("Your longest unbroken session was {} across {}, starting {}.", duration(best.0), plural(best.2, "video"), date_string(tz.day(best.1)))); }
    }
    if channels.len() >= 10 {
        let mut by: Vec<(String, usize)> = vec![];
        for g in &channels { let k = day_key(tz.day(g.first))[..7].to_string(); match by.iter_mut().find(|x| x.0 == k) { Some(x) => x.1 += 1, None => by.push((k, 1)) } }
        by.sort_by(|a, b| b.1.cmp(&a.1)); let recent = channels.iter().filter(|g| g.first >= now - 30.0 * DAY).count();
        push("discovery", "Rabbit-hole month", by[0].1.to_string(), "any", format!("{} was your big discovery month: {} channels you had never watched before. In the last 30 days you met {}.", month_label(&by[0].0), by[0].1, plural(recent, "new channel")));
    }
    if total > 0.0 && channels.len() >= 5 {
        channels.sort_by(|a, b| b.ms.total_cmp(&a.ms)); let (mut acc, mut n) = (0.0, 0); for g in &channels { acc += g.ms; n += 1; if acc >= total / 2.0 { break; } }
        push("concentration", "Where your time goes", n.to_string(), "exact", format!("Half of your watch time goes to just {} out of {}. The top one, {}, is {} of everything.", plural(n, "channel"), channels.len(), channels[0].label, pct(channels[0].ms / total)));
    }
    if now - rows[0].ts.0 > 180.0 * DAY {
        let channels = group(&rows, |w| w.channel_key(), |w| w.channel.clone()); // first-seen order again, for ties
        let mut gh: Vec<&Group> = channels.iter().filter(|g| g.plays >= 8 && g.last < now - 90.0 * DAY).collect(); gh.sort_by(|a, b| b.plays.cmp(&a.plays));
        if let Some(g) = gh.first() { push("ghosts", "Channels you drifted from", gh.len().to_string(), "any", format!("You watched {} {} times, but not once in the last 90 days.{}", g.label, g.plays, if gh.len() > 1 { format!(" {} more channels share that fate.", gh.len() - 1) } else { String::new() })); }
    }
    let mut hours = [0.0f64; 24]; for w in &rows { hours[tz.local(w.ts.0).1] += if w.exact { w.ms.0 } else { 60_000.0 }; } // an unknown watch counts as a minute
    let sum: f64 = hours.iter().sum();
    if sum > 0.0 && rows.len() >= 20 {
        let max = hours.iter().copied().fold(f64::MIN, f64::max); let peak = hour_label(hours.iter().position(|h| *h == max).unwrap_or(0)); let night = hours[..5].iter().sum::<f64>() / sum;
        push("peak-hour", "Peak hour", peak.clone(), "any", format!("You watch most around {peak}.{}", if night >= 0.1 { format!(" {} of it happens between midnight and 5am.", pct(night)) } else { String::new() }));
        let we = pct(rows.iter().filter(|w| matches!(weekday(tz.day(w.ts.0)), 0 | 6)).count() as f64 / rows.len() as f64);
        push("weekend", "Weekend share", we.clone(), "any", format!("{we} of your watches are on a weekend; an even spread would be 29%."));
    }
    let mut per: Vec<(Day, f64, usize)> = vec![]; for w in &rows { let d = tz.day(w.ts.0); match per.last_mut() { Some(x) if x.0 == d => { x.1 += w.ms.0; x.2 += 1; } _ => per.push((d, w.ms.0, 1)) } }
    if per.len() >= 7 {
        let ex = !exact.is_empty(); per.sort_by(|a, b| if ex { b.1.total_cmp(&a.1) } else { b.2.cmp(&a.2) }); let d = per[0];
        push("busiest-day", "Busiest day", if ex { duration(d.1) } else { format!("{} videos", d.2) }, "any", format!("{}: {}{}.", date_string(d.0), plural(d.2, "video"), if d.1 > 0.0 { format!(" and {}", duration(d.1)) } else { String::new() }));
    }
    let lengths: Vec<_> = exact.iter().filter(|w| w.kind == "video" && w.length.is_some_and(|l| l.0 > 0.0)).collect();
    if lengths.len() >= 20 {
        let long: Vec<_> = lengths.iter().filter(|w| w.length.is_some_and(|l| l.0 >= 3600.0)).collect();
        if long.len() >= 3 { let n = plural(long.len(), "video"); push("long-form", "Long-form appetite", n.clone(), "exact", format!("{n} over an hour, which is {} of your watch time.", pct(long.iter().map(|w| w.ms.0).sum::<f64>() / total))); }
    }
    let f = rows[0]; let d = tz.day(f.ts.0);
    push("first", "Where it started", civil(d).0.to_string(), "any", format!("The first video on record is \"{}\" by {}, on {}.", f.title, f.channel, date_string(d)));
    out
}
