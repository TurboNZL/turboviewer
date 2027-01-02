//! TurboViewer's rules, once, for the Android app (over JNI) and the computer's helper. The host owns the storage and the clock; this holds the history in
//! memory and answers questions by name: `Core::call("stats", {...}) -> {...}`. Whatever changed comes back as `changed` (watches to store), `removed` (ids) and
//! `imports` (the file list), for the host to write down.
pub mod books;
pub mod filter;
pub mod insights;
pub mod model;
pub mod pages;
pub mod rules;
pub mod screens;
pub mod settings;
pub mod share;
pub mod stats;
pub mod stats_screen;
pub mod you;

use books::ImportInfo;
use filter::Filter;
use model::*;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

#[derive(Default)]
pub struct Core { watches: Vec<Watch>, imports: Vec<ImportInfo>, tz: Tz, unread: usize, settings_tab: String, stats: stats_screen::State, pages: pages::State }

fn arg<T: DeserializeOwned + Default>(a: &Value, k: &str) -> T { a.get(k).and_then(|v| serde_json::from_value(v.clone()).ok()).unwrap_or_default() }
fn text<'a>(a: &'a Value, k: &str) -> &'a str { a[k].as_str().unwrap_or("") }

impl Core {
    /// Never panics on bad input: the answer is then `{"error": "words for the person"}`.
    pub fn call(&mut self, name: &str, args: &str) -> String {
        let a: Value = if args.is_empty() { Value::Null } else { match serde_json::from_str(args) { Ok(v) => v, Err(e) => return json!({ "error": format!("bad arguments: {e}") }).to_string() } };
        self.run(name, &a).unwrap_or_else(|e| json!({ "error": e })).to_string()
    }

    /// "load" without writing the history out as text a second time.
    pub fn load(&mut self, a: &Value) { let _ = self.run("load", a); }

    /// Puts merged watches in place and says what the host has to store.
    fn take(&mut self, incoming: Vec<Watch>) -> (Vec<Watch>, Vec<String>, usize) {
        let before: HashMap<String, f64> = self.watches.iter().map(|w| (w.id.clone(), w.ms.0)).collect();
        let (all, added) = books::merge(std::mem::take(&mut self.watches), incoming); self.watches = all;
        let now: HashSet<&str> = self.watches.iter().map(|w| w.id.as_str()).collect(); let removed = before.keys().filter(|k| !now.contains(k.as_str())).cloned().collect();
        (self.watches.iter().filter(|w| before.get(&w.id) != Some(&w.ms.0)).cloned().collect(), removed, added)
    }
    fn swap(&mut self, changed: &[Watch]) { let m: HashMap<&str, &Watch> = changed.iter().map(|w| (w.id.as_str(), w)).collect(); for w in &mut self.watches { if let Some(n) = m.get(w.id.as_str()) { *w = (*n).clone(); } } }
    fn add_imports(&mut self, l: Vec<ImportInfo>) { for i in l { if !self.imports.iter().any(|x| x.id == i.id) { self.imports.push(i); } } }

    fn run(&mut self, name: &str, a: &Value) -> Result<Value, String> {
        let now = arg::<N>(a, "now").0;
        Ok(match name {
            // the history as stored; entries that are not watches are skipped and counted, never thrown away
            "load" => {
                self.tz = arg(a, "tz"); self.imports = arg(a, "imports"); let l = a["watches"].as_array().ok_or("no watches given")?;
                self.watches = l.iter().filter_map(|w| serde_json::from_value(w.clone()).ok()).collect(); let bad = l.len() - self.watches.len(); self.unread = bad; self.watches = books::drop_twins(std::mem::take(&mut self.watches));
                self.watches.sort_by(|a, b| a.ts.0.total_cmp(&b.ts.0)); json!({ "count": self.watches.len(), "unread": bad })
            }
            "tz" => { self.tz = arg(a, "tz"); json!({}) }
            // one watch from the recorder, again every few seconds while it plays: the newest record wins
            "put" => {
                let w: Watch = serde_json::from_value(a["watch"].clone()).map_err(|_| "not a watch")?;
                match self.watches.iter().rposition(|x| x.id == w.id) { Some(i) => { self.watches[i] = w; } None => { let i = self.watches.partition_point(|x| x.ts.0 <= w.ts.0); self.watches.insert(i, w); } } json!({})
            }
            "remove" => { let ids: HashSet<String> = arg(a, "ids"); self.watches.retain(|w| !ids.contains(&w.id)); json!({ "removed": ids }) }
            "clear" => { self.watches.clear(); self.imports.clear(); json!({}) }

            "stats" => {
                let f: Filter = arg(a, "filter"); f.check()?; let vis = books::visible(&self.watches, &self.imports); let rows = f.apply(&vis, &self.tz); let r = f.range(now, &self.tz);
                let s = stats::compute(&rows, r, f.min_ms.0, now, a["top"].as_u64().unwrap_or(50) as usize, &self.tz); let by_ms = match text(a, "by") { "ms" => true, "plays" => false, _ => s.ms.0 > 0.0 };
                json!({ "stats": s, "series": stats::series(&s, r, now, by_ms, &self.tz), "byMs": by_ms, "active": f.active(), "total": vis.len() })
            }
            "insights" => { let f: Filter = arg(a, "filter"); f.check()?; let vis = books::visible(&self.watches, &self.imports); json!({ "insights": insights::compute(&f.apply(&vis, &self.tz), f.range(now, &self.tz), 0.0, now, &self.tz) }) }
            "history" => {
                let f: Filter = arg(a, "filter"); f.check()?; let vis = books::visible(&self.watches, &self.imports); let mut l = f.all(&vis, now, &self.tz); stats::by_time(&mut l); l.reverse();
                let (off, n) = (a["offset"].as_u64().unwrap_or(0) as usize, a["limit"].as_u64().unwrap_or(100) as usize);
                json!({ "total": l.len(), "watches": l.iter().skip(off).take(n).map(|w| { let (d, _) = self.tz.local(w.ts.0); json!({ "watch": w, "day": date_string(d) }) }).collect::<Vec<_>>() })
            }
            "groups" => json!({ "groups": books::groups(&self.watches.iter().collect::<Vec<_>>(), &self.imports), "accounts": books::accounts(&self.watches), "unknown": self.watches.iter().filter(|w| unknown_channel(&w.channel)).count(), "count": self.watches.len(), "exact": self.watches.iter().filter(|w| w.exact).count(), "first": self.watches.first().map(|w| w.ts), "last": self.watches.last().map(|w| w.ts) }),

            "takeout" => {
                let id = books::import_id(text(a, "name"), a["size"].as_u64().unwrap_or(0)); let v: Value = serde_json::from_str(text(a, "text")).map_err(|_| "This file is not JSON. In Takeout choose JSON for the History format.")?;
                let (mut l, skipped, total) = books::takeout(&v, "Takeout import", &id)?; let acc = books::clean_account(text(a, "account")); if !acc.is_empty() { for w in &mut l { w.account = Some(acc.clone()); } }
                let found = l.len(); if found == 0 { return Err("No watched videos were found in this file.".into()); }
                books::upsert(&mut self.imports, ImportInfo { id, name: text(a, "name").into(), at: N(now), kind: "takeout".into(), hidden: false, account: (!acc.is_empty()).then_some(acc) });
                let (changed, removed, added) = self.take(l); json!({ "changed": changed, "removed": removed, "imports": self.imports, "added": added, "found": found, "skipped": skipped, "total": total })
            }
            "hideImport" => { let id = text(a, "id"); let h = a["hidden"] == true; if let Some(i) = self.imports.iter_mut().find(|i| i.id == id) { i.hidden = h; } else if id != books::RECORDED { self.imports.push(ImportInfo { id: id.into(), name: "Earlier imports (file not recorded)".into(), at: N(0.0), kind: "takeout".into(), hidden: h, account: None }); } json!({ "imports": self.imports }) }
            "removeImport" => {
                let id = text(a, "id"); if id == books::RECORDED { return Err("What this device recorded is not a file.".into()); }
                let removed: Vec<String> = self.watches.iter().filter(|w| books::group_of(w) == id).map(|w| w.id.clone()).collect(); self.watches.retain(|w| books::group_of(w) != id); self.imports.retain(|i| i.id != id); json!({ "removed": removed, "imports": self.imports })
            }
            // a group of watches, or a whole profile, moved to another profile ("" clears it)
            "assign" => {
                let (g, from, to) = (a["group"].as_str(), a["from"].as_str(), books::clean_account(text(a, "to")));
                let changed: Vec<Watch> = self.watches.iter().filter(|w| g.is_none_or(|g| books::group_of(w) == g) && from.is_none_or(|f| w.account.as_deref().unwrap_or("") == f) && w.account.as_deref().unwrap_or("") != to).map(|w| Watch { account: (!to.is_empty()).then(|| to.clone()), ..w.clone() }).collect();
                self.swap(&changed); for i in &mut self.imports { if g.is_some_and(|g| i.id == g) || (g.is_none() && from == i.account.as_deref()) { i.account = (!to.is_empty()).then(|| to.clone()); } } json!({ "changed": changed, "imports": self.imports })
            }
            "heal" => {
                let first = books::heal(&self.watches); self.swap(&first); let second = books::apply_answers(&self.watches, &arg(a, "shorts"), &arg(a, "pics")); self.swap(&second);
                let ids: HashSet<String> = first.iter().chain(&second).map(|w| w.id.clone()).collect(); json!({ "changed": self.watches.iter().filter(|w| ids.contains(&w.id)).collect::<Vec<_>>() })
            }
            // what to ask YouTube next, and how many videos are left; then what it answered. `stop`: it said nothing about any of them, so it wants to be left alone
            "toAsk" => { let l = books::to_ask(&self.watches); json!({ "ids": l.iter().take(a["limit"].as_u64().unwrap_or(8) as usize).collect::<Vec<_>>(), "left": l.len(), "how": books::question() }) }
            "said" => {
                let asked = a["answers"].as_object().ok_or("no answers given")?; let mut said: HashMap<String, books::Said> = asked.iter().filter_map(|(id, o)| books::read_answer(o).map(|s| (id.clone(), s))).collect(); let stop = said.is_empty();
                // it does answer, only not about this one: private or for members, and asking again would not help
                if !stop { for id in asked.keys() { said.entry(id.clone()).or_insert(books::Said { is: "gone", length: None, channel: String::new(), channel_id: None }); } }
                let changed = books::apply_said(&self.watches, &said); self.swap(&changed); json!({ "changed": changed, "stop": stop })
            }
            "toCheck" => json!({ "channels": books::channels_to_check(&self.watches, &arg(a, "pics")) }),
            // the channel pictures and names other screens ask for
            "channels" => { let mut m = serde_json::Map::new(); for w in &self.watches { if let Some(c) = w.channel_id.as_ref().filter(|c| !c.is_empty()) { let e = m.entry(c.clone()).or_insert_with(|| json!({ "name": "", "pic": "" })); if !unknown_channel(&w.channel) { e["name"] = json!(w.channel); } if let Some(p) = &w.avatar { e["pic"] = json!(p); } } } json!({ "channels": m }) }

            "backup" => { let mut v = share::backup(&self.watches.iter().collect::<Vec<_>>(), &self.imports, now); let set = settings::saved(&a["kept"], &a["app"]); if set.as_object().is_some_and(|o| !o.is_empty()) { v["settings"] = set; } if text(a, "pass").is_empty() { v } else { share::seal(&v, text(a, "pass")) } }
            "restore" => { let mut v: Value = serde_json::from_str(text(a, "text")).map_err(|_| "This is not a TurboViewer backup.")?; if v["format"] == "turboviewer-sealed" { if text(a, "pass").is_empty() { return Ok(json!({ "needsPass": true })); } v = share::unseal(&v, text(a, "pass"))?; } let mut r = self.take_in(&v)?; r["deeds"] = json!(settings::restore(&v["settings"], &a["kept"])); r }

            "code" => json!({ "code": share::code(), "key": format!("{}-{}", share::code(), share::code()) }),
            "deviceId" => json!({ "id": share::device_id() }),
            "address" => json!({ "address": share::address(text(a, "text")) }),
            // this history sealed for another device; since 0 is everything, else what is new since a day before then
            "part" => self.part(text(a, "pass"), arg::<N>(a, "since").0, &a["link"], now),
            "takePart" => { let v = share::unseal(&serde_json::from_str(text(a, "text")).map_err(|_| "That could not be read.")?, text(a, "pass"))?; let mut r = self.take_in(&v)?; r["link"] = json!(share::read_link(&v)); r["full"] = json!(v["full"] != false); r }
            "remember" => { let l: Option<share::Link> = serde_json::from_value(a["link"].clone()).ok(); json!({ "peers": Self::remember(&arg::<Vec<share::Peer>>(a, "peers"), l, text(a, "name"), text(a, "address"), a["key"].as_str(), now) }) }
            // a linked device sent its part: merge it and answer with ours. An unknown device or a wrong key is refused with an empty reply.
            "answer" => {
                let peers: Vec<share::Peer> = arg(a, "peers"); let v: Value = serde_json::from_str(text(a, "body")).unwrap_or_default(); let no = json!({ "reply": "" });
                let Some(p) = peers.iter().find(|p| p.id.is_some() && p.id.as_deref() == v["from"].as_str() && p.key.is_some()) else { return Ok(no) }; let key = p.key.clone().unwrap_or_default();
                let Ok(got) = share::unseal(&v["sealed"], &key) else { return Ok(no) }; let Ok(mut r) = self.take_in(&got) else { return Ok(no) }; let link = share::read_link(&got);
                let mine = self.part(&key, if got["full"] == false { p.last.0.max(1.0) } else { 0.0 }, &a["link"], now); r["reply"] = json!(json!({ "sealed": mine }).to_string());
                let at = link.as_ref().map_or(String::new(), |l| l.address.clone()); r["peers"] = json!(Self::remember(&peers, link, &p.name, if at.is_empty() { &p.address } else { &at }, Some(&key), now)); r
            }
            // the screens described here (turbo-screens): which settings one reads, what is on it, and what using a part does
            "words" => json!(turbo_screens::Words::of("TurboViewer")),
            "screenKeys" => json!({ "keys": settings::KEYS }),
            "screen" => json!(self.screen(text(a, "name"), a)?),
            "sent" => { self.pages.sent(); json!({}) }
            "act" => json!({ "deeds": match (text(a, "name"), text(a, "act")) { ("settings", "tab") => { self.settings_tab = text(a, "value").into(); vec![] } ("settings" | "twitch", _) => self.settings(a).act(a)?, ("stats", _) => self.stats.act(a)?, ("you", _) => you::go(a)?, ("home" | "watch" | "shorts" | "list", _) => self.pages.act(a)?, _ => stats_screen::go(a)? } }),
            _ => return Err(format!("the core has no \"{name}\"")),
        })
    }

    /// A described screen as the type itself, for a host that paints it without going through words (the computer's try-out).
    pub fn screen(&mut self, name: &str, a: &Value) -> Result<turbo_screens::Screen, String> {
        let now = arg::<N>(a, "now").0;
        Ok(match name {
            "settings" => self.settings(a).screen(&self.settings_tab), "home" => pages::home(a), "watch" => pages::watch(&self.pages, a), "list" => pages::listing(a), "shorts" => pages::shorts(&self.pages, a), "twitch" => settings::twitch(&a["app"]),
            n => { let vis = books::visible(&self.watches, &self.imports); let w = stats_screen::World { watches: &vis, all: &self.watches, kept: &a["kept"], tz: &self.tz, now }; match n { "stats" => w.screen(&self.stats), "you" => you::screen(&vis, &a["kept"], &a["app"], &self.tz, now), "channel" => w.channel(&self.stats, text(a, "id")), _ => return Err(format!("the core has no screen \"{n}\"")) } }
        })
    }

    fn settings<'a>(&'a self, a: &'a Value) -> settings::World<'a> { settings::World { kept: &a["kept"], app: &a["app"], watches: &self.watches, imports: &self.imports, unread: self.unread, tz: &self.tz } }
    fn take_in(&mut self, v: &Value) -> Result<Value, String> {
        let (w, i) = share::read_backup(v)?; self.add_imports(i); let (changed, removed, added) = self.take(w); Ok(json!({ "changed": changed, "removed": removed, "imports": self.imports, "added": added }))
    }
    fn part(&self, pass: &str, since: f64, link: &Value, now: f64) -> Value {
        let all: Vec<&Watch> = self.watches.iter().filter(|w| since <= 0.0 || w.ts.0 + w.ms.0 >= since - DAY).collect();
        let mut v = share::backup(&all, if since > 0.0 { &[] } else { &self.imports }, now); v["link"] = link.clone(); v["full"] = json!(since <= 0.0); share::seal(&v, pass)
    }
    fn remember(peers: &[share::Peer], link: Option<share::Link>, name: &str, addr: &str, key: Option<&str>, now: f64) -> Vec<share::Peer> {
        let at = share::address(addr); let l = link.as_ref();
        share::with_peer(peers, share::Peer { name: l.map_or_else(|| if name.is_empty() { "A device".into() } else { name.chars().take(40).collect() }, |l| l.name.clone()), address: if at.is_empty() { l.map_or(String::new(), |l| l.address.clone()) } else { at }, last: N(now), id: l.map(|l| l.id.clone()), kind: l.map(|l| l.kind.clone()), key: l.and_then(|l| key.map(Into::into).or_else(|| l.key.clone())), fails: 0 })
    }
}
