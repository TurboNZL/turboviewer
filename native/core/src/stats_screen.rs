//! Stats: overview, top lists, when, insights and everything watched; and the page of one channel. The core keeps which tab shows and the filter.
use crate::{books, filter::*, insights, model::*, screens::*, stats::{self, Stats, TopRow}};
use serde_json::{json, Value};
use turbo_screens::*;

pub const TABS: [(&str, &str); 5] = [("overview", "Overview"), ("top", "Top"), ("when", "When"), ("insights", "Insights"), ("history", "History")];
const RANGES: [(&str, &str); 5] = [("all", "All time"), ("4w", "4 weeks"), ("6m", "6 months"), ("1y", "1 year"), ("ytd", "This year")];
const PAGE: usize = 100;

#[derive(Default)]
pub struct State { pub tab: String, pub filter: Filter, sheet: bool, shown: usize }
pub struct World<'a> { pub watches: &'a [&'a Watch], pub all: &'a [Watch], pub kept: &'a Value, pub tz: &'a Tz, pub now: f64 }

impl State {
    pub fn act(&mut self, u: &Value) -> Result<Vec<Deed>, String> {
        let (of, value) = (&u["of"], &u["value"]); let word = |v: &Value| v.as_str().unwrap_or("").to_string();
        match s(u, "act") {
            "tab" => { self.tab = word(value); self.shown = PAGE; }
            "filters" => self.sheet = of == true,
            "reset" => self.filter = Filter { range: self.filter.range.clone(), ..Filter::default() },
            "more" => self.shown = self.shown.max(PAGE) + PAGE,
            "filter" => {
                let mut f = self.filter.clone(); let v = word(value);
                match of.as_str().unwrap_or("") { "range" => f.range = v, "kind" => f.kind = v, "platform" => f.platform = v, "minMs" => f.min_ms = N(v.parse().map_err(|_| "not a number")?), "dayPart" => f.day_part = v, "days" => f.days = v, "account" => f.account = v, "text" => f.text = v, x => return Err(format!("The filter has no \"{x}\"")) }
                f.check()?; self.filter = f; self.shown = PAGE;
            }
            _ => return go(u),
        }
        Ok(vec![])
    }
}
/// What the lines of the lists do.
pub fn go(u: &Value) -> Result<Vec<Deed>, String> {
    let of = &u["of"]; let word = |k: &str| s(of, k).to_string();
    Ok(vec![match s(u, "act") {
        "play" => Deed::Play { path: of.as_str().unwrap_or("").into() },
        "channelStats" => Deed::Screen { name: "channel".into(), id: word("key"), title: word("name") },
        "channel" => match s(of, "id").strip_prefix("tw:") { Some(login) => Deed::Twitch { login: login.into() }, None => Deed::Channel { path: format!("/channel/{}", s(of, "id")), name: word("name"), pic: word("pic") } },
        "removeWatch" => Deed::Change { name: "remove".into(), args: json!({ "ids": [of] }), doing: "Removing".into(), said: String::new() },
        x => return Err(format!("Stats has no \"{x}\"")),
    }])
}

/// How often as a bar and how long as the line over it. Imported watches have no time: where nothing was measured the line stops, it does not fall to nothing.
fn both(label: &str, name: &str, plays: f64, ms: f64) -> Bar {
    let time = if ms > 0.0 { format!(", {}", duration(ms)) } else { String::new() };
    Bar { label: label.into(), said: format!("{name}: {}{time}", watches(plays as usize)), value: plays, line: (ms > 0.0 || plays == 0.0).then_some(ms) }
}
fn over_time(all: Vec<Bar>) -> Part {
    let most = |f: fn(&Bar) -> f64| all.iter().map(f).fold(0.0, f64::max); let (n, t) = (most(|b| b.value), most(|b| b.line.unwrap_or(0.0)));
    let scales = if t > 0.0 { vec![Scale { name: "Watches".into(), most: thousands(n as usize) }, Scale { name: "Time watched".into(), most: duration(t) }] } else { vec![] };
    let bars_ = if t > 0.0 { all } else { all.into_iter().map(|b| Bar { line: None, ..b }).collect() }; let Part::Bars { bars, most, .. } = bars(bars_) else { unreachable!() }; Part::Bars { bars, most, scales }
}
fn number(big: String, small: &str) -> Number { Number { big, small: small.into() } }
fn full_day(said: &str) -> String { let p: Vec<&str> = said.split(' ').collect(); if p.len() == 4 { format!("{} {} {}", p[2].trim_start_matches('0'), p[1], p[3]) } else { said.into() } }

impl World<'_> {
    fn flag(&self, k: &str) -> bool { self.kept[k].as_bool().unwrap_or(true) }
    fn compute(&self, f: &Filter, rows: &[&Watch], top: usize) -> (Stats, bool, Vec<Bar>) {
        let r = f.range(self.now, self.tz); let st = stats::compute(rows, r, f.min_ms.0, self.now, top, self.tz); let by = st.ms.0 > 0.0;
        let points = |by_ms| stats::series(&st, r, self.now, by_ms, self.tz).points;
        let line = points(false).into_iter().zip(points(true)).map(|(n, t)| both(&n.label, &full_day(&n.full), n.value.0, t.value.0)).collect(); (st, by, line)
    }

    pub fn screen(&self, st: &State) -> Screen {
        let (f, tab) = (&st.filter, or(&st.tab, "overview")); let rows = f.apply(self.watches, self.tz);
        let mut out = Screen {
            title: "Stats".into(), tabs: TABS.iter().map(|(i, l)| Choice { id: (*i).into(), label: (*l).into() }).collect(), tab: tab.into(), go: Some(act("tab")),
            tools: vec![MenuItem { icon: Some(Icon::Filter), on: f.active() > 0 || f.min_ms.0 != 30_000.0, ..item("Filter", act("filters").of(json!(true))) }],
            top: vec![Part::Choices { options: RANGES.iter().map(|(i, l)| Choice { id: (*i).into(), label: (*l).into() }).collect(), on: f.range.clone(), act: act("filter").of(json!("range")), set: Spread::Line, beside: None }],
            sheet: st.sheet.then(|| self.filters(f)), ..Screen::default()
        };
        if tab == "history" { self.history(st, &rows, &mut out); return out; }
        let (x, by, line) = self.compute(f, &rows, 100);
        let none = |text: &str| vec![section("none", "", vec![Part::Blank { icon: Icon::ChartColumn, text: text.into() }]).bare()];
        out.sections = if self.watches.is_empty() { none("What you watch here is counted from now on. Older history comes in under Settings > Data.") } else if x.plays == 0 { none("Nothing was watched in this time with this filter.") } else { match tab {
            "top" => { let mut l = vec![self.top("channels", "Channels", &x.top_channels, by, true), self.top("videos", "Videos", &x.top_videos, by, false)]; if !x.top_categories.is_empty() { l.push(self.top("categories", "Twitch categories", &x.top_categories, by, false)); } l }
            "when" => self.when(&x),
            "insights" => { let l = insights::compute(&rows, f.range(self.now, self.tz), 0.0, self.now, self.tz); if l.is_empty() { none("Nothing stands out yet.") } else { l.into_iter().map(|i| section(i.id, i.title, vec![text(Tone::Figure, i.value), text(Tone::Plain, i.text)])).collect() } }
            _ => self.overview(&x, by, line),
        } };
        out
    }
    fn overview(&self, x: &Stats, by: bool, line: Vec<Bar>) -> Vec<Section> {
        let n = |v: usize| thousands(v); let mut t = vec![];
        if x.ms.0 > 0.0 { t.push(number(duration(x.ms.0), "watched")); }
        t.extend([number(n(x.plays), if x.plays == 1 { "watch" } else { "watches" }), number(n(x.distinct_videos), "different videos"), number(n(x.distinct_channels), "channels"), number(n(x.days_active), "days with a watch")]);
        if x.avg_ms_per_day.0 > 0.0 { t.push(number(duration(x.avg_ms_per_day.0), "a day")); }
        t.extend([number(n(x.current_streak as usize), "days in a row now"), number(n(x.longest_streak.days as usize), "days in a row at most")]);
        let mut l = vec![section("numbers", "", vec![Part::Numbers { numbers: t, tiles: true }]).bare()];
        if line.len() > 1 { l.push(section("time", if line.iter().any(|b| b.line.unwrap_or(0.0) > 0.0) { "Watches and time" } else { "Watches" }, vec![over_time(line)]).wide()); }
        l.push(self.top("channels", "Top channels", &x.top_channels[..x.top_channels.len().min(5)], by, true)); l.push(self.top("videos", "Top videos", &x.top_videos[..x.top_videos.len().min(5)], by, false));
        let mut kinds: Vec<Part> = [("Videos", x.kinds.video), ("Shorts", x.kinds.short), ("Live", x.kinds.live), ("Not checked yet", x.kinds.unchecked), ("No longer there", x.kinds.gone)].iter().filter(|k| k.1.plays > 0).map(|(name, k)| { let p = f64::from(k.plays) / x.plays as f64; Part::Meter { label: (*name).into(), note: format!("{} · {}%", n(k.plays as usize), round(p * 100.0)), share: p } }).collect();
        if x.kinds.unchecked.plays > 0 { kinds.push(quiet(if self.kept["askOff"] == true { "Google’s file does not say what these were. Asking YouTube is stopped, under Settings > Data." } else { "Google’s file does not say what these were. YouTube is asked, newest first, while the app is open." })); }
        l.push(section("kinds", "What you open", kinds));
        if !x.on_this_day.is_empty() { l.push(section("day", "On this day", x.on_this_day.iter().map(|d| Part::Row { title: format!("{}: {}", d.year, watches(d.plays as usize)), note: d.top.clone().unwrap_or_default(), buttons: vec![], menu: vec![] }).collect())); }
        l
    }
    fn when(&self, x: &Stats) -> Vec<Section> {
        let top = x.clock.iter().flatten().copied().max().unwrap_or(1).max(1); let at = highest(x.clock.iter().flatten().map(|v| f64::from(*v))); let said = |d: usize, h: usize| format!("{} {h}:00, {}", WEEKDAYS[d], watches(x.clock[d][h] as usize));
        let mut l = vec![section("week", "Week by hour", vec![Part::Heat { rows: WEEKDAYS.iter().map(|d| d[..3].to_string()).collect(), columns: [0, 6, 12, 18].map(|h| format!("{h}:00")).to_vec(), cells: x.clock.iter().map(|r| r.iter().map(|v| f64::from(*v) / f64::from(top)).collect()).collect(), said: (0..7).map(|d| (0..24).map(|h| said(d, h)).collect()).collect(), most: (at / 24, at % 24) }]).wide(),
            section("days", "Days of the week", vec![bars(x.by_weekday.iter().enumerate().map(|(i, v)| Bar { label: WEEKDAYS[i][..3].into(), said: format!("{}: {}", WEEKDAYS[i], watches(*v as usize)), value: f64::from(*v), line: None }).collect())]),
            section("hours", "Hours of the day", vec![bars((0..24).map(|h| { let v: u32 = x.clock.iter().map(|d| d[h]).sum(); Bar { label: h.to_string(), said: format!("{h}:00: {}", watches(v as usize)), value: f64::from(v), line: None } }).collect())])];
        let m = &x.by_month[x.by_month.len().saturating_sub(36)..];
        if m.len() > 1 { l.push(section("months", "Months", vec![over_time(m.iter().map(|m| { let name = month_label(&m.month); both(&name[..3], &name, f64::from(m.plays), m.ms.0) }).collect())]).wide()); }
        let mut n = vec![number(thousands(x.sessions.count as usize), "sittings")]; if x.sessions.longest_ms.0 > 0.0 { n.push(number(duration(x.sessions.longest_ms.0), "longest")); }
        l.push(section("sittings", "Sittings", vec![Part::Numbers { numbers: n, tiles: false }])); l
    }
    fn top(&self, id: &str, title: &str, rows: &[TopRow], by: bool, channels: bool) -> Section {
        let size = |t: &TopRow| if by && t.ms.0 > 0.0 { t.ms.0 } else { f64::from(t.plays) }; let most = rows.iter().map(size).fold(1.0, f64::max); let videos = id == "videos";
        let parts = rows.iter().enumerate().map(|(i, t)| Part::Media {
            title: t.label.clone(), rank: (i + 1).to_string(), share: Some((size(t) / most).clamp(0.01, 1.0)), menu: vec![],
            note: [if videos { t.sub.clone() } else { String::new() }, watches(t.plays as usize), if t.ms.0 > 0.0 { duration(t.ms.0) } else { String::new() }].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" · "),
            picture: if channels { Some(Picture { url: t.pic.clone().filter(|_| self.flag("channelPics")).unwrap_or_default(), name: t.label.clone(), round: true }) } else if videos { Some(Picture { url: if self.flag("thumbs") { thumb(&t.key) } else { String::new() }, ..Picture::default() }) } else { None },
            act: if channels { Some(act("channelStats").of(json!({ "key": t.key, "name": t.label }))) } else { open_video(&t.key, &t.kind).filter(|_| videos).map(|p| act("play").of(p)) },
        }).collect::<Vec<_>>();
        section(id, title, if parts.is_empty() { vec![quiet("Nothing yet.")] } else { parts })
    }
    fn history(&self, st: &State, rows: &[&Watch], out: &mut Screen) {
        let f = &st.filter; let mut l = stats::select(rows, f.range(self.now, self.tz), f.min_ms.0); stats::by_time(&mut l); l.reverse(); let today = self.tz.day(self.now); let n = st.shown.max(PAGE);
        out.sections.push(section("find", "", vec![Part::Field { field: Input { id: "find".into(), label: "Find a title or channel".into(), text: f.text.clone(), secret: false }, save: None, live: Some(act("filter").of(json!("text"))) }, quiet(watches(l.len()))]).bare());
        if l.is_empty() { out.sections.push(section("none", "", vec![Part::Blank { icon: Icon::History, text: "Nothing here.".into() }]).bare()); }
        for w in l.iter().take(n) {
            let d = self.tz.day(w.ts.0); let id = day_key(d); if out.sections.last().is_none_or(|x| x.id != id) { out.sections.push(section(&id, &day_name(d, today), vec![]).bare()); }
            let chan = w.channel_id.clone().filter(|c| !c.is_empty()); let to = |c: &str| act("channel").of(json!({ "id": c, "name": w.channel, "pic": w.avatar }));
            let mut menu = vec![]; if let Some(c) = &chan { menu.push(MenuItem { icon: Some(Icon::UserRound), ..item(format!("Go to {}", w.channel), to(c)) }); }
            menu.push(MenuItem { icon: Some(Icon::Trash2), bad: true, group: true, ..item("Remove from the history", act("removeWatch").of(json!(w.id))) });
            let at = moment(w.ts.0, self.tz); let at = at.rsplit(' ').next().unwrap_or("").to_string();
            let line = Part::Media { title: w.title.clone(), note: [w.channel.clone(), at, if w.ms.0 > 0.0 { duration(w.ms.0) } else { String::new() }].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" · "), rank: String::new(), share: None, picture: Some(Picture { url: if self.flag("thumbs") { thumb(&w.video_id) } else { String::new() }, ..Picture::default() }),
                act: if w.twitch() { chan.as_deref().map(to) } else { open_video(&w.video_id, &w.kind).map(|p| act("play").of(p)) }, menu };
            if let Some(x) = out.sections.last_mut() { x.parts.push(line); }
        }
        if l.len() > n { out.more = Some(act("more")); }
    }
    fn filters(&self, f: &Filter) -> Sheet {
        let mut p = vec![]; let mut pick = |title: &str, key: &str, now: &str, all: &[(&str, &str)]| { p.push(text(Tone::Title, title)); p.push(choices(all, now, act("filter").of(json!(key)))); };
        let mut kinds = vec![("all", "Everything"), ("video", "Videos"), ("short", "Shorts"), ("live", "Live")];
        for (k, l) in [("unchecked", "Not checked yet"), ("gone", "No longer there")] { if f.kind == k || self.watches.iter().any(|w| w.known_kind() == k) { kinds.push((k, l)); } }
        pick("Kind", "kind", &f.kind, &kinds);
        pick("Site", "platform", &f.platform, &[("youtube", "YouTube"), ("twitch", "Twitch"), ("all", "Both")]);
        pick("Shortest watch", "minMs", &(f.min_ms.0 as i64).to_string(), &[("0", "Any length"), ("30000", "30 s"), ("60000", "1 min"), ("300000", "5 min")]);
        pick("Time of day", "dayPart", &f.day_part, &[("any", "Any"), ("morning", "Morning"), ("afternoon", "Afternoon"), ("evening", "Evening"), ("night", "Night")]);
        pick("Days", "days", &f.days, &[("all", "All"), ("weekdays", "Weekdays"), ("weekends", "Weekend")]);
        let names: Vec<String> = books::accounts(self.all).into_iter().map(|a| a.name).filter(|n| !n.is_empty()).collect();
        if !names.is_empty() { let mut l = vec![("all", "All")]; l.extend(names.iter().map(|n| (n.as_str(), n.as_str()))); l.push((NO_ACCOUNT, "No profile")); pick("Profile", "account", &f.account, &l); }
        Sheet { title: "Filter".into(), button: Some(button("Reset", act("reset"))), parts: p, close: act("filters").of(json!(false)) }
    }

    /// One channel in this history, with the filter of Stats.
    pub fn channel(&self, st: &State, key: &str) -> Screen {
        let f = Filter { text: String::new(), ..st.filter.clone() }; let rows: Vec<&Watch> = f.apply(self.watches, self.tz).into_iter().filter(|w| w.channel_key() == key).collect(); let (x, by, line) = self.compute(&f, &rows, 50);
        let Some(t) = x.top_channels.first() else { return Screen { sections: vec![section("none", "", vec![Part::Blank { icon: Icon::ChartColumn, text: "Nothing was watched in this time with this filter.".into() }]).bare()], ..Screen::default() } };
        let mut n = vec![]; if x.ms.0 > 0.0 { n.push(number(duration(x.ms.0), "watched")); } n.extend([number(thousands(x.plays), if x.plays == 1 { "watch" } else { "watches" }), number(thousands(x.distinct_videos), "different videos"), number(thousands(x.days_active), "days with a watch")]);
        let mut l = vec![section("who", "", vec![Part::Media { title: t.label.clone(), note: x.first_ts.map_or(String::new(), |f| { let m = moment(f.0, self.tz); format!("Since {}", m.split(',').next().unwrap_or("")) }), rank: String::new(), share: None, menu: vec![], picture: Some(Picture { url: t.pic.clone().filter(|_| self.flag("channelPics")).unwrap_or_default(), name: t.label.clone(), round: true }), act: t.channel_id.as_ref().map(|c| act("channel").of(json!({ "id": c, "name": t.label, "pic": t.pic }))) }, Part::Numbers { numbers: n, tiles: true }]).bare()];
        if line.len() > 1 { l.push(section("time", if line.iter().any(|b| b.line.unwrap_or(0.0) > 0.0) { "Watches and time" } else { "Watches" }, vec![over_time(line)]).wide()); }
        l.push(self.top("videos", "Videos", &x.top_videos, by, false).wide()); Screen { sections: l, ..Screen::default() }
    }
}
