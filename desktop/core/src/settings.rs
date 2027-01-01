//! Settings: what is on it, and what each action does. The host gives what it keeps (`kept`, the values under `KEYS`) and what only it knows (`app`), draws the
//! screen (turbo-screens) and does the deeds an action answers with.
use crate::{books::{self, ImportInfo}, model::*, screens::*, share::Peer};
use serde_json::{json, Map, Value};
use turbo_screens::*;

/// The settings this screen reads, as the host stores them.
pub const KEYS: [&str; 12] = ["opens", "nav", "look", "nativeLook", "thumbs", "channelPics", "recordOff", "device", "account", "pairedDevices", "autoUpdate", "askOff"];

/// What a backup holds besides the history: every setting but this device's name and the devices it is paired with.
const SAVED: [&str; 6] = ["look", "nativeLook", "thumbs", "channelPics", "recordOff", "account"];
const SWITCHES: [&str; 3] = ["ads", "pip", "alerts"];
pub fn saved(kept: &Value, app: &Value) -> Value {
    let mut o = Map::new(); for k in SAVED { if !kept[k].is_null() { o.insert(k.into(), kept[k].clone()); } } if let Some(l) = o.get_mut("look").and_then(Value::as_object_mut) { l.remove("theme"); }
    let w: Map<String, Value> = SWITCHES.iter().filter(|k| app[**k].is_boolean()).map(|k| (k.to_string(), app[*k].clone())).collect(); if !w.is_empty() { o.insert("switches".into(), w.into()); } o.into()
}
/// The deeds that put a backup's settings in place; what is not of the expected kind is left out.
pub fn restore(v: &Value, kept: &Value) -> Vec<Deed> {
    let mut d = vec![];
    for k in SAVED {
        let mut x = v[k].clone(); if !(match k { "look" | "nativeLook" => x.is_object(), "account" => x.is_string(), _ => x.is_boolean() }) { continue; }
        if k == "look" && kept[k]["theme"].is_object() { x["theme"] = kept[k]["theme"].clone(); }
        d.push(Deed::Keep { key: k.into(), value: x });
    }
    for k in SWITCHES { if let Some(on) = v["switches"][k].as_bool() { d.push(Deed::Switch { name: k.into(), on }); } }
    d
}

pub const TABS: [(&str, &str); 4] = [("appearance", "Appearance"), ("youtube", "YouTube"), ("data", "Data"), ("devices", "Devices")];
/// On a computer Settings also holds the plugins; there the engine draws the page for the looks itself.
const MORE: (&str, &str) = ("plugins", "Plugins");
/// Where the computer's page has its navigation: the same entries either way.
const NAVS: [(&str, &str); 2] = [("rail", "Side rail"), ("dock", "Bottom dock")];
const OPENS: [(&str, &str); 3] = [("youtube", "YouTube"), ("twitch", "Twitch"), ("settings", "Settings")];
pub const QUALITIES: [(&str, &str); 9] = [("auto", "Auto"), ("hd2160", "4K"), ("hd1440", "1440p"), ("hd1080", "1080p"), ("hd720", "720p"), ("large", "480p"), ("medium", "360p"), ("small", "240p"), ("tiny", "144p")];

pub struct World<'a> { pub kept: &'a Value, pub app: &'a Value, pub watches: &'a [Watch], pub imports: &'a [ImportInfo], pub unread: usize, pub tz: &'a Tz }

fn account(name: &str, on: bool, yes: (&str, &str), no: (&str, &str)) -> Part {
    let (l, p) = if on { yes } else { no };
    Line { title: name.into(), note: if on { "Signed in" } else { "Not signed in" }.into(), buttons: vec![button(l, act("visit").of(json!(p))).tone(if on { Tone::Plain } else { Tone::Strong })], ..Line::default() }.into()
}
/// YouTube's; Twitch has its own on its own side of the app.
pub fn accounts(app: &Value) -> Section {
    let mut all = vec![account("YouTube", app["signedIn"] == true, ("Switch account", "switchAccount"), ("Sign in", "signIn"))];
    if app["signedIn"] == true { all.push(Line { title: "Channel".into(), note: "A brand account, or another channel of yours".into(), buttons: vec![button("Switch channel", act("visit").of(json!("switchChannel")))], ..Line::default() }.into()); }
    card("accounts", "Account", all)
}
/// The settings of the Twitch side, which only the Twitch icon opens (owner, 25 Dec: Twitch is not to be inside the YouTube app).
pub fn twitch(app: &Value) -> Screen {
    Screen { title: "Settings".into(), sections: vec![
        card("alerts", "Alerts", vec![
            switch("Tell me when a channel I watch goes live", app["alerts"] == true, act("switch").of(json!("alerts"))),
            quiet("Twitch is asked every 15 minutes, about the channels you watched most and, when you are signed in, the ones you follow."),
        ]),
        card("accounts", "Account", vec![account("Twitch", app["twitchIn"] == true, ("Open Twitch", "twitchSite"), ("Sign in", "twitchSignIn"))]),
        card("rest", "", vec![quiet("Colours, your history and paired devices are in TurboViewer’s own settings.")]).bare(),
    ], ..Screen::default() }
}

/// What the test version for the computer says about itself.
fn tried() -> Section {
    let part = |title: &str, body: &str| vec![text(Tone::Title, title), text(Tone::Quiet, body)];
    let mut parts = [
        part("What this is", "TurboViewer on youtube.com, drawn by the same painter as its phone app. It is new and still being tested."),
        part("Not in it yet", "Notifications, plugins, casting and Twitch. Shorts have no like or comment buttons. Some emoji and scripts show as boxes. Screen readers find nothing in it."),
        part("If something is slow", "Alt+Shift+M shows how fast each screen has been drawing."),
        part("The old viewer", "Your history and settings are the same in both. Alt+Shift+C switches between them."),
    ].concat();
    parts.push(button("Back to the old viewer", act("switch").of(json!("classic"))).part());
    parts.push(button("Updates and old screens", act("switch").of(json!("screens"))).part());
    card("tryout", "About this version", parts)
}

impl World<'_> {
    fn flag(&self, k: &str, otherwise: bool) -> bool { self.kept[k].as_bool().unwrap_or(otherwise) }

    /// On a computer, where TurboViewer is a page in the browser.
    fn desk(&self) -> bool { self.app["desk"] == true }
    fn here(&self) -> &str { if self.desk() { "computer" } else { "phone" } }

    pub fn screen(&self, tab: &str) -> Screen {
        let sections = match tab {
            "youtube" if self.desk() => vec![self.video(), self.captions(), self.pages(), accounts(self.app)],
            "youtube" => vec![self.video(), self.captions(), accounts(self.app)],
            "plugins" if self.desk() => vec![card("plugins", "", vec![own(OwnPart::Plugins)]).bare()],
            "data" => vec![self.bring_in(), self.files(), self.backup(), self.look_up(), self.recording()],
            "devices" => vec![self.pair(), self.peers()],
            _ if self.app["tryout"] == true => vec![tried(), self.appearance(), self.entries()],
            _ if self.newer() => vec![self.about(), self.appearance(), self.entries()], // what waits to be done comes first
            _ => vec![self.appearance(), self.entries(), self.about()],
        };
        Screen { title: "Settings".into(), places: Some(Places { all: options(TABS.into_iter().chain(self.desk().then_some(MORE))), at: or(tab, "appearance").into(), go: act("tab") }), sections, asking: self.asking(), ..Screen::default() }
    }

    /// The palette on screen: the chosen one or, following the phone, whichever of it and its twin matches the phone. With it: following, and dark.
    fn worn(&self) -> (Value, bool) {
        let look = &self.kept["nativeLook"]; let pal = s(look, "palette"); let all = self.app["palettes"].as_array().cloned().unwrap_or_default(); let night = self.app["night"] == true;
        let follow = look["follow"].as_bool().unwrap_or(pal.is_empty()); let find = |id: &str| all.iter().find(|x| s(x, "id") == id).cloned();
        let own = find(pal).or_else(|| find(if night { "purple" } else { "purple-light" })).or_else(|| all.first().cloned()).unwrap_or_default();
        (if follow && (own["dark"] == true) != night { self.twin(&own, night) } else { own }, follow)
    }
    /// The same colour for the dark or for the light; itself when it has no such twin.
    fn twin(&self, own: &Value, dark: bool) -> Value {
        if (own["dark"] == true) == dark { return own.clone(); }
        self.app["palettes"].as_array().and_then(|l| l.iter().find(|x| s(x, "id") == s(own, "pair") && (x["dark"] == true) == dark)).cloned().unwrap_or_else(|| own.clone())
    }
    /// The engine's appearance panel: how it looks, then the look, then the colours.
    fn appearance(&self) -> Section {
        if self.desk() { return card("appearance", "Appearance", vec![own(OwnPart::Looks), text(Tone::Title, "Navigation"), choices(options(NAVS), or(s(self.kept, "nav"), "rail"), act("nav")), own(OwnPart::Packs)]).wide(); }
        let (worn, follow) = self.worn(); let dark = worn["dark"] == true; let all = self.app["palettes"].as_array().cloned().unwrap_or_default(); let words = |l: &[&str]| l.iter().map(|x| x.to_string()).collect();
        card("appearance", "Appearance", vec![
            Part::LookSample { search: "Search YouTube".into(), button: "Subscribe".into(), title: "Up next".into(), lines: [("How bridges are built", "12:40"), ("A walk in the rain", "1:02:11"), ("Bread in five steps", "8:15")].map(|(a, b)| (a.into(), b.into())).into(), menu: words(&["Watch later", "Play next", "Share"]) },
            text(Tone::Title, "Look"), quiet("The shape, type and motion of everything."),
            Part::Choices { options: self.app["styles"].as_array().map_or(vec![], |l| l.iter().map(|x| Choice { id: s(x, "id").into(), label: s(x, "label").into(), ..Choice::default() }).collect()), on: vec![or(s(&self.kept["nativeLook"], "style"), "liquid").into()], many: false, act: act("style"), set: Spread::Tiles, beside: None },
            text(Tone::Title, "Colours"), quiet("Any colour works with any look."),
            Part::Choices { options: vec![Choice { id: "dark".into(), label: "Dark".into(), ..Choice::default() }, Choice { id: "light".into(), label: "Light".into(), ..Choice::default() }], on: vec![if dark { "dark" } else { "light" }.into()], many: false, act: act("tone"), set: Spread::Pill, beside: Some(button("Follow my phone’s light or dark", act("follow").of(json!(!follow))).tone(if follow { Tone::Strong } else { Tone::Plain })) },
            Part::Swatches { options: all.iter().filter(|x| (x["dark"] == true) == dark).map(|x| Swatch { id: s(x, "id").into(), label: s(x, "label").into(), colour: s(x, "bg").into(), inner: s(x, "accent").into() }).collect(), on: s(&worn, "id").into(), act: act("palette") },
        ])
    }
    fn entries(&self) -> Section {
        if self.desk() { return card("entries", "The button in the toolbar", vec![quiet("What a click on it opens. The others are in its right-click menu."), choices(options(OPENS), or(s(self.kept, "opens"), "youtube"), act("opens"))]); }
        let own = |label, name: &str| switch(label, self.app[name] == true, act("switch").of(json!(name)));
        card("entries", "Icons on the home screen", vec![own("YouTube", "entryYouTube"), own("Twitch", "entryTwitch"), quiet("Each opens its own part. While YouTube has its icon, TurboViewer’s own opens these settings. The launcher can take a moment.")])
    }
    fn about(&self) -> Section {
        let mut t = format!("TurboViewer {}.", s(self.app, "version")); if !self.watches.is_empty() { t += &format!(" It holds {}.", watches(self.watches.len())); }
        if self.unread > 0 { t += &format!(" {} could not be read; they are kept as they are.", watches(self.unread)); }
        let up = &self.app["update"]; let to = s(up, "version"); let look = |l: &str| button(l, act("update").of(json!(false))).part();
        let mut p = vec![quiet(t)];
        match s(up, "status") {
            "checking" => p.push(Part::Busy { text: "Looking for an update…".into() }),
            "found" => p.extend([text(Tone::Title, format!("TurboViewer {to} is out")), button("Update", act("update").of(json!(true))).tone(Tone::Strong).part()]),
            "downloading" => p.push(Part::Busy { text: format!("Getting {to}{}", up["percent"].as_i64().filter(|n| *n > 0).map_or(String::new(), |n| format!(", {n}%"))) }),
            "ready" => p.extend([quiet(if self.desk() { "The page starts again with it. Your history and settings stay." } else { "Android asks you before it installs it. Your history and settings stay." }), button(&format!("Install {to}"), act("update").of(json!(true))).tone(Tone::Strong).part()]),
            "none" => p.extend([quiet(or(s(up, "message"), "This is the newest version.")), look("Look again")]),
            "error" => p.extend([text(Tone::Bad, s(up, "message")), look("Try again")]),
            _ => p.push(look("Look for an update")),
        }
        p.push(switch("Look for updates by itself", self.flag("autoUpdate", true), act("flag").of(json!("autoUpdate"))));
        card("about", "This app", p)
    }
    fn newer(&self) -> bool { ["found", "downloading", "ready"].contains(&s(&self.app["update"], "status")) }

    fn video(&self) -> Section {
        let own = |label, name: &str| switch(label, self.app[name] == true, act("switch").of(json!(name))); let kept = |label, key: &str| switch(label, self.flag(key, true), act("flag").of(json!(key)));
        card("video", "Video", vec![text(Tone::Title, "Quality"), choices(options(QUALITIES), or(s(&self.kept["look"], "quality"), "auto"), act("quality"))].into_iter().chain(if self.desk() { vec![] } else { vec![own("Block ads", "ads"), own("Picture in picture when you leave the app", "pip")] }).chain([kept("Thumbnails", "thumbs"), kept("Channel pictures", "channelPics")]).collect())
    }
    /// What becomes of YouTube's own pages in the browser.
    fn pages(&self) -> Section {
        let look = &self.kept["look"]; let mine = look["playerChosen"] != true || look["ownPlayer"] != false;
        card("pages", "YouTube’s own pages", vec![switch("TurboViewer’s player and Shorts", mine, act("ownPlayer")), switch("Your colours on the pages TurboViewer does not replace", look["page"] != "off", act("tint"))])
    }
    /// Each setting has a switch: off leaves it to the video, whose maker may colour captions by speaker.
    fn captions(&self) -> Section {
        let c = &self.kept["look"]["captions"]; let own = |k: &str| c["own"][k] == true;
        let shown = |k: &str, otherwise: Value| if own(k) && !c[k].is_null() { c[k].clone() } else { otherwise }; let word = |v: Value| v.as_str().unwrap_or("").to_string();
        // an own setting never touched has the default of the web app's list (core/look.ts), an off one YouTube's own look
        let mut p = vec![Part::TextSample { text: "This is how captions look".into(), size: shown("size", json!(100)).as_f64().unwrap_or(100.0),
            font: match word(shown("font", json!("default"))).as_str() { "smallcaps" => Lettering::Smallcaps, "mono" => Lettering::Mono, _ => Lettering::Default }, edge: match word(shown("edge", json!(if own("edge") { "shadow" } else { "none" }))).as_str() { "shadow" => Edge::Shadow, "outline" => Edge::Outline, _ => Edge::None },
            colour: word(shown("color", json!("#ffffff"))), back: word(shown("bg", json!("#000000"))), strength: shown("bgOpacity", json!(if own("bgOpacity") { 0 } else { 75 })).as_f64().unwrap_or(75.0) }, quiet("What is off is left to the video.")];
        let set = |k: &str| act("caption").of(json!(k)); let row = |label: &str, k: &str| switch(label, own(k), act("captionOwn").of(json!(k)));
        p.push(row("Size", "size"));
        if own("size") { let n = c["size"].as_i64().unwrap_or(100); let to = |n: i64| act("caption").of(json!({ "k": "size", "v": n })); p.push(Part::Number { label: String::new(), note: String::new(), amount: Amount { text: format!("{n}%"), of: "Size".into(), less: (n > 50).then(|| to(n - 10)), more: (n < 300).then(|| to(n + 10)), ..Amount::default() } }); }
        for (k, label, first, all) in [("font", "Font", "default", &[("default", "YouTube"), ("smallcaps", "Small caps"), ("mono", "Mono")]), ("edge", "Edge", "shadow", &[("none", "None"), ("shadow", "Shadow"), ("outline", "Outline")])] { p.push(row(label, k)); if own(k) { p.push(choices(options(all.iter().copied()), or(s(c, k), first), set(k))); } }
        let mut colours = |k: &str, label: &str, first: &str, all: &[(&str, &str)]| { p.push(row(label, k)); if own(k) { p.push(Part::Swatches { options: all.iter().map(|(v, l)| Swatch { id: (*v).into(), label: (*l).into(), colour: (*v).into(), inner: String::new() }).collect(), on: or(s(c, k), first).into(), act: set(k) }); } };
        colours("color", "Text colour", "#ffffff", &[("#ffffff", "White"), ("#ffff00", "Yellow"), ("#00ffff", "Cyan"), ("#00ff00", "Green"), ("#ff79c6", "Pink"), ("#000000", "Black")]);
        colours("bg", "Background colour", "#000000", &[("#000000", "Black"), ("#1f1f26", "Grey"), ("#ffffff", "White"), ("#003366", "Blue"), ("#4a0033", "Purple")]);
        p.push(row("Background strength", "bgOpacity"));
        if own("bgOpacity") { p.push(Part::Slider { label: "Background strength".into(), said: String::new(), steps: None, value: c["bgOpacity"].as_f64().unwrap_or(0.0), min: 0.0, max: 100.0, act: set("bgOpacity") }); }
        card("captions", "Captions", p)
    }

    // ---------- the history's files ----------
    fn idle(&self) -> bool { s(self.app, "doing").is_empty() }
    fn bring_in(&self) -> Section {
        let mut p = vec![quiet("A TurboViewer backup, or Google Takeout’s watch history in JSON (the zip will do). Watches that are here already are not added twice."), button("Choose a file", act("chooseFile")).tone(Tone::Strong).when(self.idle()).part()];
        if !self.idle() { p.push(Part::Busy { text: format!("{}…", s(self.app, "doing")) }); }
        if !s(self.app, "error").is_empty() { p.push(text(Tone::Bad, s(self.app, "error"))); }
        card("bring", "Bring history in", p)
    }
    fn files(&self) -> Section {
        let groups = books::groups(&self.watches.iter().collect::<Vec<_>>(), self.imports); let names: Vec<String> = books::accounts(self.watches).into_iter().map(|a| a.name).filter(|n| !n.is_empty()).chain([String::new()]).collect();
        let mut p: Vec<Part> = groups.iter().map(|g| {
            let to = |a: &str| act("assign").of(json!({ "group": g.id, "to": a }));
            let mut menu = vec![MenuItem { icon: Some(Icon::EyeOff), ..item(if g.hidden { "Show in stats" } else { "Hide from stats" }, act("hide").of(json!({ "id": g.id, "hidden": !g.hidden }))) }];
            menu.extend(names.iter().enumerate().map(|(i, a)| MenuItem { on: g.account == *a, group: i == 0, ..item(if a.is_empty() { "No profile".to_string() } else { format!("Profile: {a}") }, to(a)) }));
            menu.push(MenuItem { icon: Some(Icon::Plus), ..item("New profile", act("assignNew").of(json!({ "group": g.id })).after(Ask { title: "New profile".into(), yes: "Add".into(), no: "Cancel".into(), icon: Some(Icon::UserRound), field: Some(input("newProfile", "Name", "", Typing::Words)), ..Ask::default() })) });
            if g.kind != "recorded" { menu.push(MenuItem { icon: Some(Icon::Trash2), bad: true, group: true, ..item("Remove this file’s watches", act("removeFile").of(json!({ "id": g.id, "name": g.name })).after(Ask { text: format!("Remove {} that came from {}? The file itself is not touched, so you can add it again.", watches(g.count), g.name), yes: "Remove".into(), no: "Cancel".into(), bad: true, icon: Some(Icon::Trash2), ..Ask::default() })) }); }
            Line { title: g.name.clone(), note: [watches(g.count), g.account.clone(), if g.hidden { "hidden from stats".into() } else { String::new() }].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" · "), menu, ..Line::default() }.into()
        }).collect();
        if p.is_empty() { p.push(quiet("Nothing yet.")); }
        card("files", "Your history", p)
    }
    fn backup(&self) -> Section {
        card("backup", "Backup", vec![quiet("Everything in one file: every profile, every import, and the settings. With a password only that password opens it, and nobody can recover it."),
            Part::Field { field: input("backupPass", "Password (leave empty for none)", "", Typing::Secret), save: None, live: None, left: None }, button("Back up", act("backup")).tone(Tone::Strong).when(self.idle()).part()])
    }
    /// It runs by itself after an import; `askOff` is the person's own Stop. `asking`: "on", "wait" (YouTube wants a pause), "offline" or "".
    fn look_up(&self) -> Section {
        let left = books::to_ask(self.watches).len(); let now = s(self.app, "checking"); let off = self.flag("askOff", false);
        let mut p = vec![quiet(format!("Google’s file does not say what was a Short or a stream, and has no channel pictures. YouTube is asked about each video once, slowly, newest first, while {} is open.", if self.desk() { "the browser" } else { "the app" }))];
        if left > 0 {
            let n = match books::told(self.watches) { 0 if left == 1 => "1 video left".to_string(), 0 => format!("{} videos left", thousands(left)), 1 => format!("1 video sorted, {} left", thousands(left)), done => format!("{} videos sorted, {} left", thousands(done), thousands(left)) };
            p.push(match (off, s(self.app, "asking")) { (true, _) => quiet(format!("Stopped, {n}")), (_, "on") => Part::Busy { text: n }, (_, "wait") => quiet(format!("YouTube wants a pause. It goes on within the hour, {n}")), (_, "offline") => quiet(format!("YouTube cannot be reached. It tries again by itself, {n}")), _ => quiet(n) });
        }
        if !now.is_empty() { p.push(Part::Busy { text: now.into() }); }
        let mut b = vec![]; if left > 0 { b.push(if off { button("Go on", act("lookUp").of(json!("kinds"))) } else { button("Stop", act("stopLookUp").of(json!("kinds"))) }); }
        b.push(if now.is_empty() { button("Get channel pictures", act("lookUp").of(json!("pictures"))) } else { button("Stop the pictures", act("stopLookUp").of(json!("pictures"))) }); p.push(Part::Buttons { buttons: b });
        card("lookup", "What the files do not say", p)
    }
    fn recording(&self) -> Section {
        let field = |id: &str, label: &str| Part::Field { field: input(id, label, Some(s(self.kept, id).trim()).filter(|t| !t.is_empty()).unwrap_or(s(self.app, id)), Typing::Words), save: Some(button("Save", act("name").of(json!(id))).tone(Tone::Strong)), live: None, left: None };
        card("recording", "Recording", vec![switch("Keep what I watch here", !self.flag("recordOff", false), act("record")), field("device", &format!("Name of this {}", self.here())), field("account", "Profile for new watches"),
            button(&format!("Delete the history on this {}", self.here()), act("clear").after(Ask { text: "Delete everything in TurboViewer’s history? Make a backup first if you may want it back.".into(), yes: "Delete".into(), no: "Cancel".into(), bad: true, icon: Some(Icon::Trash2), ..Ask::default() })).tone(Tone::Bad).part()])
    }

    // ---------- other devices ----------
    fn pair(&self) -> Section {
        let l = &self.app["link"]; let free = s(l, "busy").is_empty(); let (code, at) = (s(l, "code"), s(l, "address"));
        let mut p = vec![quiet("Both on the same Wi-Fi. After pairing they keep each other up to date by themselves.")];
        if !self.desk() { p.push(button("Scan the code on a computer", act("scan")).tone(Tone::Strong).wide().when(free).part()); }
        if code.is_empty() { p.push(if self.desk() { button("Show a code for your phone", act("showCode")).tone(Tone::Strong).when(free) } else { button("Show a code here", act("showCode")) }.wide().part()); } else {
            let (h, port) = at.split_once(':').unwrap_or((at, "8765"));
            p.extend([Part::Code { text: format!("turboviewer://sync?h={h}&p={port}&c={code}"), label: "Pairing code".into() }, text(Tone::Big, code), quiet(format!("Address: {at}. It works for ten minutes.")), button("Stop", act("hideCode")).part()]);
        }
        p.push(button("Look for devices", act("findDevices")).wide().when(free).part());
        if let Some(all) = l["found"].as_array() {
            if all.is_empty() { p.push(quiet("None found. Open the pairing screen on the other device first.")); }
            p.extend(all.iter().map(|f| Line { title: s(f, "name").into(), note: s(f, "address").into(), buttons: vec![button("Pair", act("askDevice").of(f["address"].clone())).when(free)], ..Line::default() }.into()));
        }
        p.push(Part::Field { field: input("address", "Or type its address", "", Typing::Words), save: Some(button("Ask to pair", act("askDevice")).when(free)), live: None, left: None });
        if !free { p.push(Part::Busy { text: format!("{}…", s(l, "busy").trim_end_matches('.')) }); }
        if !s(l, "error").is_empty() { p.push(text(Tone::Bad, s(l, "error"))); }
        if !s(l, "said").is_empty() { p.push(quiet(s(l, "said"))); }
        card("pair", "Pair a device", p)
    }
    fn peers(&self) -> Section {
        let free = s(&self.app["link"], "busy").is_empty();
        let mut p: Vec<Part> = list::<Peer>(&self.kept["pairedDevices"]).iter().enumerate().map(|(i, d)| {
            let linked = d.id.as_deref().is_some_and(|x| !x.is_empty()) && d.key.as_deref().is_some_and(|x| !x.is_empty());
            Line { title: d.name.clone(), note: if linked { format!("Last synced {}", moment(d.last.0, self.tz)) } else { "Pair it once more to keep it linked".into() }, buttons: if linked { vec![button("Sync now", act("sync").of(json!(d.id))).when(free)] } else { vec![] },
                menu: vec![MenuItem { icon: Some(Icon::Trash2), bad: true, ..item("Forget this device", act("forget").of(json!(i))) }], ..Line::default() }.into()
        }).collect();
        if p.is_empty() { p.push(quiet("None yet.")); }
        card("peers", "Paired devices", p)
    }
    fn asking(&self) -> Option<Asking> {
        if let Some(who) = self.app["link"]["asking"].as_str() {
            return Some(Asking { ask: Ask { title: format!("Pair with {who}?"), text: format!("It gets this {0}’s watch history, and this {0} gets its history. Only say yes if you asked for this.", self.here()), yes: "Pair".into(), no: "No".into(), icon: Some(Icon::Link2), ..Ask::default() }, yes: act("answer").of(json!(true)), no: act("answer").of(json!(false)) });
        }
        (self.app["locked"] == true && self.idle()).then(|| Asking { ask: Ask { title: "This backup has a password".into(), text: s(self.app, "error").into(), yes: "Open".into(), no: "Cancel".into(), icon: Some(Icon::Shield), field: Some(input("unlock", "Password", "", Typing::Secret)), ..Ask::default() }, yes: act("unlock"), no: act("forgetFile") })
    }

    /// `u` is what a painter sends: {act, of, value, fields}.
    pub fn act(&self, u: &Value) -> Result<Vec<Deed>, String> {
        let (of, value) = (&u["of"], &u["value"]); let field = |k: &str| s(&u["fields"], k).to_string();
        let keep = |key: &str, value: Value| vec![Deed::Keep { key: key.into(), value }]; let word = |v: &Value| v.as_str().unwrap_or("").to_string();
        let obj = |v: &Value| v.as_object().cloned().unwrap_or_default(); let on = value == true;
        let skin = |all: &[(&str, Value)]| {
            let (worn, follow) = self.worn(); let mut l = obj(&self.kept["nativeLook"]); l.entry("style").or_insert(json!("liquid")); if s(&self.kept["nativeLook"], "palette").is_empty() { l.insert("palette".into(), worn["id"].clone()); } l.entry("follow").or_insert(json!(follow));
            for (k, v) in all { l.insert((*k).into(), v.clone()); } keep("nativeLook", l.into())
        };
        let look = |f: &dyn Fn(&mut Map<String, Value>)| { let mut l = obj(&self.kept["look"]); f(&mut l); keep("look", l.into()) };
        let caption = |k: &str, v: Option<Value>, on: bool| look(&|l| { let mut c = obj(&l.get("captions").cloned().unwrap_or_default()); let mut own = obj(&c.get("own").cloned().unwrap_or_default()); own.insert(k.into(), json!(on)); if let Some(v) = &v { c.insert(k.into(), v.clone()); } c.insert("ownV".into(), json!(2)); c.insert("own".into(), own.into()); l.insert("captions".into(), c.into()); });
        let change = |name: &str, args: Value, doing: &str, said: String| vec![Deed::Change { name: name.into(), args, doing: doing.into(), said }];
        Ok(match s(u, "act") {
            "style" => skin(&[("style", value.clone())]),
            "palette" => skin(&[("palette", value.clone())]),
            // the twin of the colour you wear comes along; choosing for yourself stops following the phone
            "tone" => skin(&[("palette", self.twin(&self.worn().0, value != "light")["id"].clone()), ("follow", json!(false))]),
            "follow" => skin(&[("palette", self.worn().0["id"].clone()), ("follow", json!(of == true))]),
            "opens" => keep("opens", value.clone()),
            "nav" => keep("nav", value.clone()),
            "ownPlayer" => look(&|l| { l.insert("ownPlayer".into(), json!(on)); l.insert("playerChosen".into(), json!(true)); }),
            "tint" => look(&|l| { l.insert("page".into(), json!(if on { "app" } else { "off" })); }),
            "quality" => look(&|l| { l.insert("quality".into(), value.clone()); }),
            "switch" => vec![Deed::Switch { name: word(of), on }],
            "flag" => keep(of.as_str().filter(|k| KEYS.contains(k)).ok_or("no such setting")?, json!(on)),
            "record" => keep("recordOff", json!(!on)),
            "captionOwn" => caption(&word(of), None, on),
            "caption" => if of.is_object() { caption(s(of, "k"), Some(of["v"].clone()), true) } else { caption(&word(of), Some(match value.as_f64() { Some(n) => json!(N(round(n))), None => value.clone() }), true) },
            "name" => { let k = of.as_str().filter(|k| ["device", "account"].contains(k)).ok_or("no such name")?; let mut d = keep(k, json!(word(value).trim())); d.push(Deed::Say { text: "Saved. It counts from the next video.".into() }); d }
            "visit" => vec![Deed::Visit { place: word(of) }],
            "update" => vec![Deed::Update { get: of == true }],
            "chooseFile" => vec![Deed::ChooseFile {}],
            "backup" => vec![Deed::SaveBackup { pass: field("backupPass") }],
            "unlock" => vec![Deed::Unlock { pass: Some(field("unlock")) }],
            "forgetFile" => vec![Deed::Unlock { pass: None }],
            "hide" => change("hideImport", of.clone(), "Changing", String::new()),
            "assign" => change("assign", of.clone(), "Changing", String::new()),
            "assignNew" => change("assign", json!({ "group": of["group"], "to": field("newProfile").trim() }), "Changing", String::new()),
            "removeFile" => change("removeImport", json!({ "id": of["id"] }), "Removing", format!("Removed {}", s(of, "name"))),
            "lookUp" => { let kinds = of == "kinds"; let mut d = if kinds { vec![Deed::Keep { key: "askOff".into(), value: json!(false) }] } else { vec![] }; d.push(Deed::LookUp { kinds }); d },
            "stopLookUp" => { let kinds = of == "kinds"; let mut d = if kinds { vec![Deed::Keep { key: "askOff".into(), value: json!(true) }] } else { vec![] }; d.push(Deed::StopLookUp { kinds }); d },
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
