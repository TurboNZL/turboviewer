//! The computer's pages on the engine's egui painter, to try by hand: what the core describes, drawn in a browser. The history is made up and nothing is kept.
//! `cargo run --release` for a window, `-- --shot out.png [--tab stats] [--size 1280x800]` for a picture, `build.sh` for the browser page.

use egui::Context;
use serde_json::{Value, json};
use turbo_egui::{Page, kit::{Glass, Kit, Palette}};
use turbo_egui_paint::{Kitchen, Painter, Sent};
use turbo_screens::{Icon, OwnPart, Screen, Tab, Window, Words, say};

mod real;
mod site;

include!(concat!(env!("OUT_DIR"), "/icons.rs"));

const HISTORY: &str = "[]";
/// The made-up history ends here, so "today" has something in it.
const NOW: u64 = 1_798_534_800_000;

struct Try { made: Option<(String, Screen)>, changes: u32, based: bool, on_page: Option<String>, waiting: Option<(String, String)>, painter: Painter, core: tv_core::Core, tab: &'static str, above: Vec<(String, String, String)>, kept: Value, app: Value, site: site::Site, real: bool }

const TABS: [&str; 5] = ["home", "shorts", "you", "stats", "settings"];

impl Try {
    fn ask(&mut self, name: &str, args: Value) -> Value { self.changes += 1; serde_json::from_str(&self.core.call(name, &args.to_string())).unwrap_or_default() }
    fn at(&self) -> (String, String) { self.above.last().map_or_else(|| (self.tab.to_string(), String::new()), |(n, id, _)| (n.clone(), id.clone())) }
    fn window(&mut self) -> Window {
        let (name, id) = self.at();
        let mut args = json!({ "id": id, "now": now(self.real), "kept": self.kept, "app": self.app });
        if self.real {
            real::here(&name);
            if name == "settings" { args["app"]["tryout"] = json!(true); }
            real::listing(if name == "list" { &id } else { "" });
            if name == "home" { args["feed"] = real::feed(); args["search"] = json!(true); }
            if name == "list" {
                let got = real::listed();
                if got["path"].as_str() == Some(id.as_str()) { for (k, v) in got.as_object().into_iter().flatten() { args[k] = v.clone(); } } else { args["busy"] = json!(true); }
                args["title"] = json!(self.above.last().map_or("", |a| a.2.as_str()));
            }
            if name == "watch" || name == "shorts" { for (k, v) in real::watch().as_object().into_iter().flatten() { args[k] = v.clone(); } }
        }
        else if matches!(name.as_str(), "home" | "watch" | "shorts") { for (k, v) in self.site.args(&name, &id).as_object().into_iter().flatten() { args[k] = v.clone(); } }
        let mut screen: Screen = self.screen(&name, &args);
        if !self.above.is_empty() {
            if screen.title.is_empty() { screen.title = self.above.last().unwrap().2.clone(); }
            screen.back = Some(turbo_screens::act("close"));
        }
        let tab = |id: &str, label: &str, icon| Tab { id: id.into(), label: label.into(), icon, count: String::new() };
        Window { key: format!("{name} {id}"), depth: self.above.len() as i32 as _, tab: self.tab.into(), tabs: vec![tab("home", "Home", Icon::House), tab("shorts", "Shorts", Icon::ListVideo), tab("you", "You", Icon::UserRound), tab("stats", "Stats", Icon::ChartColumn), tab("settings", "Settings", Icon::Settings)], screen, running: Vec::new(), again: None }
    }
    /// A screen counted from the history takes far longer than a picture may, so it is kept until something it was
    /// counted from changes: any call of the core, what it was asked with, or (for "2 min ago") half a minute passing.
    fn screen(&mut self, name: &str, args: &Value) -> Screen {
        let counted = !matches!(name, "home" | "watch" | "shorts" | "list");
        let key = counted.then(|| {
            let mut asked = args.clone();
            asked["now"] = json!((args["now"].as_f64().unwrap_or(0.0) / 30_000.0).floor());
            format!("{name} {} {asked}", self.changes)
        });
        if let (Some(key), Some((had, screen))) = (&key, &self.made) { if key == had { return screen.clone(); } }
        let screen = self.core.screen(name, args).unwrap_or_else(|e| Screen { title: e, ..Screen::default() });
        if let Some(key) = key { self.made = Some((key, screen.clone())); }
        screen
    }
    /// What the store holds, as the core reads it: only what differs from this is ever written back. Reading it all
    /// out is slow with a long history, so it is done before the first change to the history, not at every load.
    fn baseline(&mut self) {
        if !self.real || self.based { return; }
        let read = self.ask("backup", json!({ "kept": self.kept, "app": self.app, "pass": "", "now": now(true) }));
        real::store(json!({ "baseline": read }).to_string());
        self.based = true;
    }
    fn hear(&mut self, ctx: &Context, s: Sent) {
        // leaving a video page is leaving YouTube's page for it
        if self.real && s.act == "tab" && s.value.as_str() == Some("shorts") { real::go("/shorts".into()); return; }
        if self.real && real::video().is_some() && (s.act == "close" || s.act == "tab") {
            if let Some(t) = TABS.into_iter().find(|t| Some(*t) == s.value.as_str()) { self.tab = t; }
            if s.act == "tab" { self.above.clear(); } else { self.above.retain(|a| a.0 != "watch"); }
            real::go("/".into());
            return;
        }
        if s.act == "close" { self.above.pop(); return; }
        let word = s.value.as_str().unwrap_or("");
        if s.act == "tab" { if let Some(t) = TABS.into_iter().find(|t| *t == word) { self.tab = t; self.above.clear(); return; } }
        let (name, id) = self.at();
        let answer = self.ask("act", json!({ "name": name, "id": id, "act": s.act, "of": s.of, "value": s.value, "fields": s.fields, "now": now(self.real), "kept": self.kept, "app": self.app }));
        if let Some(e) = answer["error"].as_str() { self.painter.say(say(e, None)); return; }
        for d in answer["deeds"].as_array().cloned().unwrap_or_default() {
            let text = |k: &str| d[k].as_str().unwrap_or("").to_string();
            match d["do"].as_str().unwrap_or("") {
                "keep" => {
                    self.kept[text("key")] = d["value"].clone();
                    if self.real { let mut one = json!({}); one[text("key")] = d["value"].clone(); real::store(json!({ "kept": one }).to_string()); }
                    if let Some(id) = self.kept["nativeLook"]["palette"].as_str() { let id = id.to_string(); self.dress(ctx, &id); }
                }
                // these two are the extension's to do: the old viewer, and its own screens
                "switch" if matches!(text("name").as_str(), "classic" | "screens") => real::store(json!({ "open": text("name") }).to_string()),
                "switch" => self.app[text("name")] = d["on"].clone(),
                "chooseFile" => real::choose(),
                "saveBackup" => { let v = self.ask("backup", json!({ "kept": self.kept, "app": self.app, "pass": text("pass"), "now": now(self.real) })); real::save(v.to_string()); }
                "unlock" => { let waiting = self.waiting.take(); self.app["locked"] = json!(false); if let (Some((name, file)), Some(pass)) = (waiting, d["pass"].as_str().map(String::from)) { self.take_file(ctx, name, file, &pass); } }
                "change" => { self.baseline(); let r = self.ask(&text("name"), d["args"].clone()); if let Some(e) = r["error"].as_str() { self.painter.say(say(e, None)); } else { if !text("said").is_empty() { self.painter.say(say(text("said"), None)); } self.save_history(); } }
                "clear" => { self.baseline(); self.ask("clear", json!({})); self.save_history(); }
                "say" => self.painter.say(say(text("text"), None)),
                "screen" => self.above.push((text("name"), text("id"), text("title"))),
                "list" if self.real => self.list(text("path"), text("title")),
                "channel" if self.real => self.list(text("path"), text("name")),
                "play" => {
                    let path = text("path");
                    if self.real {
                        if path.starts_with("/playlist?list=") { self.list(path, "Playlist".into()); } else { real::go(path); }
                        continue;
                    }
                    if let Some(v) = path.strip_prefix("/watch?v=") { self.above.push(("watch".into(), v.into(), String::new())); }
                    else if let Some(v) = path.strip_prefix("/shorts/") { self.tab = "shorts"; self.above.clear(); self.site.short = v.trim_start_matches(|c: char| c.is_ascii_alphabetic()).parse().unwrap_or(0); }
                    else { self.painter.say(say("In the app this opens in the browser", None)); }
                }
                "tube" if self.real && matches!(text("what").as_str(), "more" | "moreComments") => real::more(),
                "tube" if self.real && matches!(text("what").as_str(), "next" | "previous") => real::step(if text("what") == "next" { 1 } else { -1 }),
                "tube" if self.real && matches!(text("what").as_str(), "like" | "dislike" | "subscribe" | "likeComment" | "post" | "replies" | "moreReplies") => real::act(json!({ "what": text("what"), "id": text("id") }).to_string()),
                "tube" if self.real => self.painter.say(say("Not in the new viewer yet", None)),
                "tube" => if let Some(words) = self.site.tube(&text("what"), &text("id")) { self.painter.say(say(words, None)); },
                other => self.painter.say(say(format!("Not in the new viewer yet: {other}"), None)),
            }
        }
    }
    /// Takes in a chosen file: a TurboViewer backup (with its password, once given) or a Takeout watch history.
    fn take_file(&mut self, ctx: &Context, name: String, text: String, pass: &str) {
        let backup = serde_json::from_str::<Value>(&text).is_ok_and(|v| v["format"].as_str().is_some_and(|f| f.starts_with("turboviewer")));
        let args = json!({ "text": text, "pass": pass, "name": name, "size": text.len(), "account": "", "kept": self.kept, "app": self.app, "now": now(self.real) });
        self.baseline();
        let answer = self.ask(if backup { "restore" } else { "takeout" }, args);
        self.app["locked"] = json!(false);
        self.app["error"] = json!("");
        if answer["needsPass"] == true || (!pass.is_empty() && answer["error"].is_string()) {
            self.app["locked"] = json!(true);
            self.app["error"] = answer["error"].clone();
            if !answer["error"].is_string() { self.app["error"] = json!(""); }
            self.waiting = Some((name, text));
        }
        else if let Some(e) = answer["error"].as_str() { self.painter.say(say(e, None)); }
        else {
            for d in answer["deeds"].as_array().into_iter().flatten() { if d["do"] == "keep" { if let Some(k) = d["key"].as_str() { self.kept[k] = d["value"].clone(); } } }
            self.painter.say(say(format!("Added {} watches", answer["added"].as_u64().unwrap_or(0)), None));
            self.save_history();
        }
        ctx.request_repaint();
    }
    fn save_history(&mut self) {
        if !self.real { return; }
        let history = self.ask("backup", json!({ "kept": self.kept, "app": self.app, "pass": "", "now": now(true) }));
        real::store(json!({ "history": history }).to_string());
    }
    /// What came from the page since the last picture: what it kept, and a file the person chose.
    fn take_in(&mut self, ctx: &Context) {
        if let Some(v) = real::stored().and_then(|s| serde_json::from_str::<Value>(&s).ok()) {
            self.ask("tz", json!({ "tz": v["tz"] }));
            if let Some(on) = v["signedIn"].as_bool() { self.app["signedIn"] = json!(on); }
            if let Some(version) = v["version"].as_str() { self.app["version"] = json!(version); }
            if let Some(t) = TABS.into_iter().find(|t| v["tab"] == *t) { self.tab = t; }
            for (k, value) in v["kept"].as_object().into_iter().flatten() { self.kept[k.as_str()] = value.clone(); }
            if let Some(id) = self.kept["nativeLook"]["palette"].as_str().map(String::from) { self.dress(ctx, &id); }
            if v["watches"].is_array() {
                self.core.load(&v);
                self.changes += 1;
                real::store(json!({ "loaded": true }).to_string());
            }
        }
        for w in real::watched() { if let Ok(w) = serde_json::from_str::<Value>(&w) { self.ask("put", json!({ "watch": w })); } }
        if let Some(words) = real::said() { self.painter.say(say(words, None)); }
        if real::sent() { self.ask("sent", json!({})); }
        if let Some((name, text)) = real::file() { self.take_file(ctx, name, text, ""); }
        // the page moved on without loading again: a video, a Short or back from one
        let on = real::video();
        if on != self.on_page {
            match on.as_deref() {
                Some(v) if v.starts_with("s:") => { self.tab = "shorts"; self.above.clear(); }
                Some(v) => { self.above.retain(|a| a.0 != "watch"); self.above.push(("watch".into(), v.into(), String::new())); }
                None => { self.above.retain(|a| a.0 != "watch"); if self.tab == "shorts" { self.tab = "home"; } }
            }
            self.on_page = on;
        }
    }
    /// A list takes the place of the video page: the video is left first, as its player is YouTube's own.
    fn list(&mut self, path: String, title: String) {
        if real::video().is_some() { self.above.retain(|a| a.0 != "watch"); real::go("/".into()); }
        self.above.push(("list".into(), path, title));
    }
    fn dress(&mut self, ctx: &Context, palette: &str) {
        if Palette::all().iter().any(|p| p.0 == palette && p.1.dark) { self.painter.k = Kit::new(palette); self.painter.k.dress(ctx); }
    }
}

impl Page for Try {
    fn palette(&self) -> &Palette { &self.painter.k.p }
    fn draw(&mut self, ui: &mut egui::Ui) -> Glass {
        if self.real { self.take_in(ui.ctx()); }
        let window = self.window();
        real::put(None);
        let (glass, sent) = self.painter.draw(ui, &window);
        // the real player is above this picture, so it makes way for a sheet
        real::reading(window.screen.sheet.is_some());
        if window.screen.sheet.is_some() { real::put(None); }
        if !sent.is_empty() { ui.ctx().request_repaint(); }
        for s in sent { self.hear(ui.ctx(), s); }
        glass
    }
}

/// The clock on youtube.com; the made-up history has its own fixed moment.
fn now(real: bool) -> f64 {
    #[cfg(target_arch = "wasm32")]
    if real { return web_time::SystemTime::now().duration_since(web_time::UNIX_EPOCH).map_or(0.0, |d| d.as_millis() as f64); }
    let _ = real;
    NOW as f64
}

/// Stand-ins for thumbnails and faces: two colours from the address, no network.
fn covers() -> impl FnMut(&Context, &str) -> Option<egui::load::SizedTexture> {
    let mut held: std::collections::HashMap<String, egui::TextureHandle> = Default::default();
    move |ctx, url| {
        if !url.starts_with("cover:") { return real::photo(ctx, url); }
        let n = url.bytes().fold(0usize, |a, b| a.wrapping_mul(31).wrapping_add(b as usize));
        let t = held.entry(url.into()).or_insert_with(|| {
            const W: usize = 160; const H: usize = 90;
            let inks = [[124u8, 92, 255], [255, 122, 89], [47, 191, 143], [240, 180, 40], [61, 139, 255], [232, 82, 140], [20, 184, 200], [160, 120, 230]];
            let (a, b) = (inks[n % 8], inks[(n / 8 + 3) % 8]);
            let pixels = (0..W * H).map(|i| { let t = ((i % W) as f32 + (i / W) as f32) / (W + H) as f32; let m = |j: usize| (a[j] as f32 * (1.0 - t) + b[j] as f32 * t * 0.6) as u8; egui::Color32::from_rgb(m(0), m(1), m(2)) }).collect();
            ctx.load_texture(url, egui::ColorImage::new([W, H], pixels), egui::TextureOptions::LINEAR)
        });
        Some(egui::load::SizedTexture::from_handle(t))
    }
}

/// Where the player goes. It stays each platform's own part; here a still box says where it would be and how large.
fn player(ui: &mut egui::Ui, at: egui::Rect, part: OwnPart) -> f32 {
    let high = match part { OwnPart::Video => at.width() * 9.0 / 16.0, OwnPart::Short => (ui.ctx().content_rect().height() - 190.0).clamp(280.0, 760.0).min(at.width() * 16.0 / 9.0), _ => return 0.0 };
    let wide = if part == OwnPart::Short { high * 9.0 / 16.0 } else { at.width() };
    let r = egui::Rect::from_min_size(egui::pos2(at.center().x - wide / 2.0, at.top()), egui::vec2(wide, high));
    if real::on() {
        let seen = ui.clip_rect();
        if seen.intersects(r) { real::put(Some([r.left(), r.top(), r.width(), r.height()])); }
        return high;
    }
    let p = ui.painter();
    p.rect_filled(r, 18.0, egui::Color32::from_rgb(16, 16, 18));
    let c = r.center();
    p.circle_filled(c, 34.0, egui::Color32::from_white_alpha(26));
    p.add(egui::Shape::convex_polygon(vec![c + egui::vec2(-9.0, -14.0), c + egui::vec2(15.0, 0.0), c + egui::vec2(-9.0, 14.0)], egui::Color32::WHITE, egui::Stroke::NONE));
    let line = egui::Rect::from_min_size(egui::pos2(r.left() + 18.0, r.bottom() - 22.0), egui::vec2(r.width() - 36.0, 4.0));
    p.rect_filled(line, 2.0, egui::Color32::from_white_alpha(40));
    p.rect_filled(egui::Rect::from_min_size(line.min, egui::vec2(line.width() * 0.3, 4.0)), 2.0, egui::Color32::from_rgb(230, 60, 60));
    high
}

fn start(ctx: &Context) -> Try {
    let palettes: Value = serde_json::from_str(include_str!("../../../native/android/kit/src/main/assets/palettes.json")).unwrap();
    let app = json!({ "version": "", "styles": [{ "id": "liquid", "label": "Liquid Glass" }], "palettes": palettes, "night": true, "signedIn": true, "ads": true, "pip": false, "doing": "", "error": "", "checking": "", "link": { "busy": "", "error": "", "code": "", "address": "" } });
    let mut core = tv_core::Core::default();
    // on youtube.com there is no made-up history: what it does not know it leaves empty
    let real = real::on();
    real::keep(ctx);
    let mut app = app;
    app["desk"] = json!(real);
    let watches: Value = if real { json!([]) } else { serde_json::from_str(HISTORY).unwrap() };
    core.call("load", &json!({ "watches": watches, "tz": [[0, 46_800_000]] }).to_string());
    let words = Words::of("TurboViewer");
    let painter = Painter::new(ctx, "red", Kitchen { icon: app_icon, photo: Box::new(covers()), own: Box::new(player), ..Kitchen::new(words) });
    let video = real::video();
    let short = video.as_deref().is_some_and(|v| v.starts_with("s:"));
    let on_page = video.clone();
    let above = video.filter(|_| !short).map(|id| ("watch".into(), id, String::new())).into_iter().collect();
    Try { made: None, changes: 0, based: false, on_page, waiting: None, painter, core, real, site: site::Site::default(), tab: if short { "shorts" } else { "home" }, above, kept: json!({ "nativeLook": { "style": "liquid", "palette": "red", "follow": false } }), app }
}

fn main() {
    #[cfg(not(target_arch = "wasm32"))]
    {
        let args: Vec<String> = std::env::args().skip(1).collect();
        let word = |w: &str| args.iter().position(|a| a == w).and_then(|i| args.get(i + 1)).cloned();
        if let Some(file) = word("--shot") {
            let size = word("--size").and_then(|s| s.split_once('x').and_then(|(w, h)| Some([w.parse().ok()?, h.parse().ok()?]))).unwrap_or([1280.0, 800.0]);
            let (tab, steps) = (word("--tab"), word("--steps").unwrap_or_default());
            let mut s = turbo_egui::shot::Shot::new(size, 1.0, move |ctx| {
                let mut t = start(ctx);
                if let Some(x) = tab.and_then(|w| TABS.into_iter().find(|x| *x == w)) { t.tab = x; }
                t
            });
            s.run(1.0);
            s.steps(&steps);
            s.png(&file);
            return;
        }
    }
    turbo_egui::window::run("TurboViewer", start);
}
