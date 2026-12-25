//! Settings: what is on it, and what each action does. The host gives what it keeps (`kept`, the values under `KEYS`) and what only it knows (`app`), draws the
//! screen (turbo-screens) and does the deeds an action answers with.
use crate::{books::{self, ImportInfo}, model::*, share::Peer};
use serde::Serialize;
use serde_json::{json, Map, Value};
use strum::VariantNames;
use turbo_screens::*;

/// The settings this screen reads, as the host stores them.
pub const KEYS: [&str; 8] = ["look", "nativeLook", "thumbs", "channelPics", "recordOff", "device", "account", "pairedDevices"];

/// What the host has to do after an action.
#[derive(Clone, Debug, Serialize, VariantNames)]
#[serde(tag = "do", rename_all = "camelCase")]
#[strum(serialize_all = "camelCase")]
pub enum Deed {
    /// Write a setting down, and use it from now on.
    Keep { key: String, value: Value },
    /// A switch the platform keeps for itself: ads, pip, alerts.
    Switch { name: String, on: bool },
    Say { text: String },
    /// Ask the core `name` with `args`, showing `doing` meanwhile and `said` after.
    Change { name: String, args: Value, doing: String, said: String },
    Clear {},
    ChooseFile {},
    SaveBackup { pass: String },
    /// The password for the backup that waits for one; without it, forget that backup.
    Unlock { pass: Option<String> },
    LookUp { shorts: bool },
    StopLookUp {},
    /// A place outside Settings: twitch, twitchSite, twitchSignIn, signIn, switchAccount.
    Visit { place: String },
    Scan {},
    ShowCode {},
    HideCode {},
    Answer { yes: bool },
    FindDevices {},
    AskDevice { address: String },
    Sync { id: String },
}

pub const TABS: [(&str, &str); 5] = [("appearance", "Appearance"), ("youtube", "YouTube"), ("twitch", "Twitch"), ("data", "Data"), ("devices", "Devices")];
pub const QUALITIES: [(&str, &str); 9] = [("auto", "Auto"), ("hd2160", "4K"), ("hd1440", "1440p"), ("hd1080", "1080p"), ("hd720", "720p"), ("large", "480p"), ("medium", "360p"), ("small", "240p"), ("tiny", "144p")];

pub struct World<'a> { pub kept: &'a Value, pub app: &'a Value, pub watches: &'a [Watch], pub imports: &'a [ImportInfo], pub unread: usize, pub tz: &'a Tz }

fn s<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("") }
fn or<'a>(v: &'a str, otherwise: &'a str) -> &'a str { if v.is_empty() { otherwise } else { v } }
fn list<T: serde::de::DeserializeOwned>(v: &Value) -> Vec<T> { v.as_array().map_or(vec![], |l| l.iter().filter_map(|x| serde_json::from_value(x.clone()).ok()).collect()) }
pub fn thousands(n: usize) -> String { let d = n.to_string(); let mut o = String::new(); for (i, c) in d.chars().enumerate() { if i > 0 && (d.len() - i) % 3 == 0 { o.push(','); } o.push(c); } o }
pub fn many(n: usize, one: &str, more: &str) -> String { format!("{} {}", thousands(n), if n == 1 { one } else { more }) }
fn watches(n: usize) -> String { many(n, "watch", "watches") }
/// "1 Mar 2026, 09:05"
pub fn moment(ts: f64, tz: &Tz) -> String { let (d, h) = tz.local(ts); let (y, m, day) = civil(d); let min = ((ts + tz.offset(ts)).rem_euclid(3_600_000.0) / 60_000.0) as u32; format!("{day} {} {y}, {h:02}:{min:02}", MONTHS[m as usize - 1]) }

impl World<'_> {
    fn flag(&self, k: &str, otherwise: bool) -> bool { self.kept[k].as_bool().unwrap_or(otherwise) }

    pub fn screen(&self, tab: &str) -> Screen {
        let sections = match tab {
            "youtube" => vec![self.video(), self.captions(), self.accounts()],
            "twitch" => vec![section("twitch", "Twitch", vec![
                switch("Tell me when a channel I watch goes live", self.app["alerts"] == true, act("switch").of(json!("alerts"))),
                quiet("Twitch is asked every 15 minutes, about the channels you watched most and, when you are signed in, the ones you follow."),
                button("Who is live", act("open").of(json!("twitch"))).part(),
            ])],
            "data" => vec![self.bring_in(), self.files(), self.backup(), self.look_up(), self.recording()],
            "devices" => vec![self.pair(), self.peers()],
            _ => vec![self.appearance(), self.about()],
        };
        Screen { title: "Settings".into(), tabs: TABS.iter().map(|(i, l)| Choice { id: (*i).into(), label: (*l).into() }).collect(), tab: or(tab, "appearance").into(), go: Some(act("tab")), sections, asking: self.asking() }
    }

    /// Until the kit brings its own appearance panel.
    fn appearance(&self) -> Section {
        let look = &self.kept["nativeLook"]; let pal = s(look, "palette"); let all = self.app["palettes"].as_array().cloned().unwrap_or_default();
        let mut p = vec![text(Tone::Title, "Style"), Part::Choices { options: self.app["styles"].as_array().map_or(vec![], |l| l.iter().map(|x| Choice { id: s(x, "id").into(), label: s(x, "label").into() }).collect()), on: or(s(look, "style"), "liquid").into(), act: act("style") },
            text(Tone::Title, "Colours"), switch("Follow the phone’s light and dark", pal.is_empty(), act("followColours").of(json!(all.first().map_or("", |x| s(x, "id")))))];
        if !pal.is_empty() {
            p.push(Part::Swatches { options: all.iter().map(|x| Swatch { id: s(x, "id").into(), label: s(x, "label").into(), colour: s(x, "bg").into(), inner: s(x, "accent").into() }).collect(), on: pal.into(), act: act("palette") });
            if let Some(x) = all.iter().find(|x| s(x, "id") == pal) { p.push(quiet(s(x, "label"))); }
        }
        section("appearance", "Appearance", p)
    }
    fn about(&self) -> Section {
        let mut t = format!("TurboViewer Native {}, a try-out beside the TurboViewer you have. It holds {}.", s(self.app, "version"), watches(self.watches.len()));
        if self.unread > 0 { t += &format!(" {} could not be read; they are kept as they are.", watches(self.unread)); }
        section("about", "This app", vec![quiet(t)])
    }

    fn video(&self) -> Section {
        let own = |label, name: &str| switch(label, self.app[name] == true, act("switch").of(json!(name))); let kept = |label, key: &str| switch(label, self.flag(key, true), act("flag").of(json!(key)));
        section("video", "Video", vec![text(Tone::Title, "Quality"), choices(&QUALITIES, or(s(&self.kept["look"], "quality"), "auto"), act("quality")), own("Block ads", "ads"), own("Picture in picture when you leave the app", "pip"), kept("Thumbnails", "thumbs"), kept("Channel pictures", "channelPics")])
    }
    /// Each setting has a switch: off leaves it to the video, whose maker may colour captions by speaker.
    fn captions(&self) -> Section {
        let c = &self.kept["look"]["captions"]; let own = |k: &str| c["own"][k] == true;
        let mut p = vec![quiet("What is off is left to the video.")];
        let set = |k: &str| act("caption").of(json!(k)); let row = |label: &str, k: &str| switch(label, own(k), act("captionOwn").of(json!(k)));
        p.push(row("Size", "size"));
        if own("size") { let n = c["size"].as_i64().unwrap_or(100); let to = |n: i64| act("caption").of(json!({ "k": "size", "v": n })); p.push(Part::Stepper { text: format!("{n}%"), less: (n > 50).then(|| to(n - 10)), more: (n < 300).then(|| to(n + 10)) }); }
        for (k, label, first, all) in [("font", "Font", "default", &[("default", "YouTube"), ("smallcaps", "Small caps"), ("mono", "Mono")]), ("edge", "Edge", "shadow", &[("none", "None"), ("shadow", "Shadow"), ("outline", "Outline")])] { p.push(row(label, k)); if own(k) { p.push(choices(all, or(s(c, k), first), set(k))); } }
        let mut colours = |k: &str, label: &str, first: &str, all: &[(&str, &str)]| { p.push(row(label, k)); if own(k) { p.push(Part::Swatches { options: all.iter().map(|(v, l)| Swatch { id: (*v).into(), label: (*l).into(), colour: (*v).into(), inner: String::new() }).collect(), on: or(s(c, k), first).into(), act: set(k) }); } };
        colours("color", "Text colour", "#ffffff", &[("#ffffff", "White"), ("#ffff00", "Yellow"), ("#00ffff", "Cyan"), ("#00ff00", "Green"), ("#ff79c6", "Pink"), ("#000000", "Black")]);
        colours("bg", "Background colour", "#000000", &[("#000000", "Black"), ("#1f1f26", "Grey"), ("#ffffff", "White"), ("#003366", "Blue"), ("#4a0033", "Purple")]);
        p.push(row("Background strength", "bgOpacity"));
        if own("bgOpacity") { p.push(Part::Slider { label: "Background strength".into(), value: c["bgOpacity"].as_f64().unwrap_or(0.0), min: 0.0, max: 100.0, act: set("bgOpacity") }); }
        section("captions", "Captions", p)
    }
    fn accounts(&self) -> Section {
        let row = |name: &str, on: bool, yes: (&str, &str), no: (&str, &str)| { let (l, p) = if on { yes } else { no }; Part::Row { title: name.into(), note: if on { "Signed in" } else { "Not signed in" }.into(), buttons: vec![button(l, act("open").of(json!(p))).tone(if on { Tone::Plain } else { Tone::Strong })], menu: vec![] } };
        section("accounts", "Accounts", vec![row("YouTube", self.app["signedIn"] == true, ("Switch account", "switchAccount"), ("Sign in", "signIn")), row("Twitch", self.app["twitchIn"] == true, ("Open Twitch", "twitchSite"), ("Sign in", "twitchSignIn"))])
    }

    // ---------- the history's files ----------
    fn idle(&self) -> bool { s(self.app, "doing").is_empty() }
    fn bring_in(&self) -> Section {
        let mut p = vec![quiet("A TurboViewer backup, or Google Takeout’s watch history in JSON (the zip will do). Watches that are here already are not added twice."), button("Choose a file", act("chooseFile")).tone(Tone::Strong).when(self.idle()).part()];
        if !self.idle() { p.push(Part::Busy { text: format!("{}…", s(self.app, "doing")) }); }
        if !s(self.app, "error").is_empty() { p.push(text(Tone::Bad, s(self.app, "error"))); }
        section("bring", "Bring history in", p)
    }
    fn files(&self) -> Section {
        let groups = books::groups(&self.watches.iter().collect::<Vec<_>>(), self.imports); let names: Vec<String> = books::accounts(self.watches).into_iter().map(|a| a.name).filter(|n| !n.is_empty()).chain([String::new()]).collect();
        let mut p: Vec<Part> = groups.iter().map(|g| {
            let to = |a: &str| act("assign").of(json!({ "group": g.id, "to": a }));
            let mut menu = vec![MenuItem { icon: Some(Icon::EyeOff), ..item(if g.hidden { "Show in stats" } else { "Hide from stats" }, act("hide").of(json!({ "id": g.id, "hidden": !g.hidden }))) }];
            menu.extend(names.iter().enumerate().map(|(i, a)| MenuItem { on: g.account == *a, group: i == 0, ..item(if a.is_empty() { "No profile".to_string() } else { format!("Profile: {a}") }, to(a)) }));
            menu.push(MenuItem { icon: Some(Icon::Plus), ..item("New profile", act("assignNew").of(json!({ "group": g.id })).after(Ask { title: "New profile".into(), yes: "Add".into(), no: "Cancel".into(), icon: Some(Icon::UserRound), field: Some(Input { id: "newProfile".into(), label: "Name".into(), ..Input::default() }), ..Ask::default() })) });
            if g.kind != "recorded" { menu.push(MenuItem { icon: Some(Icon::Trash2), bad: true, group: true, ..item("Remove this file’s watches", act("removeFile").of(json!({ "id": g.id, "name": g.name })).after(Ask { text: format!("Remove {} that came from {}? The file itself is not touched, so you can add it again.", watches(g.count), g.name), yes: "Remove".into(), no: "Cancel".into(), bad: true, icon: Some(Icon::Trash2), ..Ask::default() })) }); }
            Part::Row { title: g.name.clone(), note: [watches(g.count), g.account.clone(), if g.hidden { "hidden from stats".into() } else { String::new() }].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" · "), buttons: vec![], menu }
        }).collect();
        if p.is_empty() { p.push(quiet("Nothing yet.")); }
        section("files", "Your history", p)
    }
    fn backup(&self) -> Section {
        section("backup", "Backup", vec![quiet("Everything in one file: every profile, every import. With a password only that password opens it, and nobody can recover it."),
            Part::Field { field: Input { id: "backupPass".into(), label: "Password (leave empty for none)".into(), secret: true, ..Input::default() }, save: None }, button("Back up", act("backup")).tone(Tone::Strong).when(self.idle()).part()])
    }
    fn look_up(&self) -> Section {
        let now = s(self.app, "checking"); let mut p = vec![quiet("Google’s file does not say which videos are Shorts, and has no channel pictures. This asks YouTube, slowly, and goes on next time from where it stopped.")];
        if now.is_empty() { p.push(Part::Buttons { buttons: vec![button("Find Shorts", act("lookUp").of(json!("shorts"))), button("Channel pictures", act("lookUp").of(json!("pictures")))] }); } else { p.push(Part::Busy { text: now.into() }); p.push(button("Stop", act("stopLookUp")).part()); }
        section("lookup", "Ask YouTube what the files do not say", p)
    }
    fn recording(&self) -> Section {
        let field = |id: &str, label: &str| Part::Field { field: Input { id: id.into(), label: label.into(), text: s(self.kept, id).trim().into(), secret: false }, save: Some(button("Save", act("name").of(json!(id))).tone(Tone::Strong)) };
        section("recording", "Recording", vec![switch("Keep what I watch here", !self.flag("recordOff", false), act("record")), field("device", "Name of this phone"), field("account", "Profile for new watches"),
            button("Delete the history on this phone", act("clear").after(Ask { text: "Delete everything in this app’s history? Make a backup first if you may want it back.".into(), yes: "Delete".into(), no: "Cancel".into(), bad: true, icon: Some(Icon::Trash2), ..Ask::default() })).tone(Tone::Bad).part()])
    }

    // ---------- other devices ----------
    fn pair(&self) -> Section {
        let l = &self.app["link"]; let free = s(l, "busy").is_empty(); let (code, at) = (s(l, "code"), s(l, "address"));
        let mut p = vec![quiet("Both on the same Wi-Fi. After pairing they keep each other up to date by themselves."), button("Scan the code on a computer", act("scan")).tone(Tone::Strong).wide().when(free).part()];
        if code.is_empty() { p.push(button("Show a code here", act("showCode")).wide().part()); } else {
            let (h, port) = at.split_once(':').unwrap_or((at, "8765"));
            p.extend([Part::Code { text: format!("turboviewer://sync?h={h}&p={port}&c={code}"), label: "Pairing code".into() }, text(Tone::Big, code), quiet(format!("Address: {at}. It works for ten minutes.")), button("Stop", act("hideCode")).part()]);
        }
        p.push(button("Look for devices", act("findDevices")).wide().when(free).part());
        if let Some(all) = l["found"].as_array() {
            if all.is_empty() { p.push(quiet("None found. Open the pairing screen on the other device first.")); }
            p.extend(all.iter().map(|f| Part::Row { title: s(f, "name").into(), note: s(f, "address").into(), buttons: vec![button("Pair", act("askDevice").of(f["address"].clone())).when(free)], menu: vec![] }));
        }
        p.push(Part::Field { field: Input { id: "address".into(), label: "Or type its address".into(), ..Input::default() }, save: Some(button("Ask to pair", act("askDevice")).when(free)) });
        if !free { p.push(Part::Busy { text: format!("{}…", s(l, "busy").trim_end_matches('.')) }); }
        if !s(l, "error").is_empty() { p.push(text(Tone::Bad, s(l, "error"))); }
        section("pair", "Pair a device", p)
    }
    fn peers(&self) -> Section {
        let free = s(&self.app["link"], "busy").is_empty();
        let mut p: Vec<Part> = list::<Peer>(&self.kept["pairedDevices"]).iter().enumerate().map(|(i, d)| {
            let linked = d.id.as_deref().is_some_and(|x| !x.is_empty()) && d.key.as_deref().is_some_and(|x| !x.is_empty());
            Part::Row { title: d.name.clone(), note: if linked { format!("Last synced {}", moment(d.last.0, self.tz)) } else { "Pair it once more to keep it linked".into() }, buttons: if linked { vec![button("Sync now", act("sync").of(json!(d.id))).when(free)] } else { vec![] },
                menu: vec![MenuItem { icon: Some(Icon::Trash2), bad: true, ..item("Forget this device", act("forget").of(json!(i))) }] }
        }).collect();
        if p.is_empty() { p.push(quiet("None yet.")); }
        section("peers", "Paired devices", p)
    }
    fn asking(&self) -> Option<Asking> {
        if let Some(who) = self.app["link"]["asking"].as_str() {
            return Some(Asking { ask: Ask { title: format!("Pair with {who}?"), text: "It gets this phone’s watch history, and this phone gets its history. Only say yes if you asked for this.".into(), yes: "Pair".into(), no: "No".into(), icon: Some(Icon::Link2), ..Ask::default() }, yes: act("answer").of(json!(true)), no: act("answer").of(json!(false)) });
        }
        (self.app["locked"] == true && self.idle()).then(|| Asking { ask: Ask { title: "This backup has a password".into(), text: s(self.app, "error").into(), yes: "Open".into(), no: "Cancel".into(), icon: Some(Icon::Shield), field: Some(Input { id: "unlock".into(), label: "Password".into(), secret: true, ..Input::default() }), ..Ask::default() }, yes: act("unlock"), no: act("forgetFile") })
    }

    /// `u` is what a painter sends: {act, of, value, fields}.
    pub fn act(&self, u: &Value) -> Result<Vec<Deed>, String> {
        let (of, value) = (&u["of"], &u["value"]); let field = |k: &str| s(&u["fields"], k).to_string();
        let keep = |key: &str, value: Value| vec![Deed::Keep { key: key.into(), value }]; let word = |v: &Value| v.as_str().unwrap_or("").to_string();
        let obj = |v: &Value| v.as_object().cloned().unwrap_or_default(); let on = value == true;
        let skin = |k: &str, v: Value| { let mut l = obj(&self.kept["nativeLook"]); l.entry("style").or_insert(json!("liquid")); l.entry("palette").or_insert(json!("")); l.insert(k.into(), v); keep("nativeLook", l.into()) };
        let look = |f: &dyn Fn(&mut Map<String, Value>)| { let mut l = obj(&self.kept["look"]); f(&mut l); keep("look", l.into()) };
        let caption = |k: &str, v: Option<Value>, on: bool| look(&|l| { let mut c = obj(&l.get("captions").cloned().unwrap_or_default()); let mut own = obj(&c.get("own").cloned().unwrap_or_default()); own.insert(k.into(), json!(on)); if let Some(v) = &v { c.insert(k.into(), v.clone()); } c.insert("ownV".into(), json!(2)); c.insert("own".into(), own.into()); l.insert("captions".into(), c.into()); });
        let change = |name: &str, args: Value, doing: &str, said: String| vec![Deed::Change { name: name.into(), args, doing: doing.into(), said }];
        Ok(match s(u, "act") {
            "style" => skin("style", value.clone()),
            "palette" => skin("palette", value.clone()),
            "followColours" => skin("palette", if on { json!("") } else { of.clone() }),
            "quality" => look(&|l| { l.insert("quality".into(), value.clone()); }),
            "switch" => vec![Deed::Switch { name: word(of), on }],
            "flag" => keep(of.as_str().filter(|k| KEYS.contains(k)).ok_or("no such setting")?, json!(on)),
            "record" => keep("recordOff", json!(!on)),
            "captionOwn" => caption(&word(of), None, on),
            "caption" => if of.is_object() { caption(s(of, "k"), Some(of["v"].clone()), true) } else { caption(&word(of), Some(match value.as_f64() { Some(n) => json!(N(round(n))), None => value.clone() }), true) },
            "name" => { let k = of.as_str().filter(|k| ["device", "account"].contains(k)).ok_or("no such name")?; let mut d = keep(k, json!(word(value).trim())); d.push(Deed::Say { text: "Saved. It counts from the next video.".into() }); d }
            "open" => vec![Deed::Visit { place: word(of) }],
            "chooseFile" => vec![Deed::ChooseFile {}],
            "backup" => vec![Deed::SaveBackup { pass: field("backupPass") }],
            "unlock" => vec![Deed::Unlock { pass: Some(field("unlock")) }],
            "forgetFile" => vec![Deed::Unlock { pass: None }],
            "hide" => change("hideImport", of.clone(), "Changing", String::new()),
            "assign" => change("assign", of.clone(), "Changing", String::new()),
            "assignNew" => change("assign", json!({ "group": of["group"], "to": field("newProfile").trim() }), "Changing", String::new()),
            "removeFile" => change("removeImport", json!({ "id": of["id"] }), "Removing", format!("Removed {}", s(of, "name"))),
            "lookUp" => vec![Deed::LookUp { shorts: of == "shorts" }],
            "stopLookUp" => vec![Deed::StopLookUp {}],
            "clear" => vec![Deed::Clear {}],
            "scan" => vec![Deed::Scan {}],
            "showCode" => vec![Deed::ShowCode {}],
            "hideCode" => vec![Deed::HideCode {}],
            "answer" => vec![Deed::Answer { yes: of == true }],
            "findDevices" => vec![Deed::FindDevices {}],
            "askDevice" => vec![Deed::AskDevice { address: if of.is_string() { word(of) } else { word(value).trim().into() } }],
            "sync" => vec![Deed::Sync { id: word(of) }],
            "forget" => { let mut l = self.kept["pairedDevices"].as_array().cloned().unwrap_or_default(); let i = of.as_u64().unwrap_or(u64::MAX) as usize; if i < l.len() { l.remove(i); } keep("pairedDevices", l.into()) }
            x => return Err(format!("Settings has no \"{x}\"")),
        })
    }
}
