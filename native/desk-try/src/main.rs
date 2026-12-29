//! The computer's pages on the engine's egui painter, to try by hand: what the core describes, drawn in a browser. The history is made up and nothing is kept.
//! `cargo run --release` for a window, `-- --shot out.png [--tab stats] [--size 1280x800]` for a picture, `build.sh` for the browser page.

use egui::Context;
use serde_json::{Value, json};
use turbo_egui::{Page, kit::{Glass, Kit, Palette}};
use turbo_egui_paint::{Kitchen, Painter, Sent};
use turbo_screens::{Icon, Screen, Tab, Window, Words, say};

include!(concat!(env!("OUT_DIR"), "/icons.rs"));

const HISTORY: &str = include_str!("../history.json");
/// The made-up history ends here, so "today" has something in it.
const NOW: u64 = 1_798_534_800_000;

struct Try { painter: Painter, core: tv_core::Core, tab: &'static str, above: Vec<(String, String, String)>, kept: Value, app: Value }

impl Try {
    fn ask(&mut self, name: &str, args: Value) -> Value { serde_json::from_str(&self.core.call(name, &args.to_string())).unwrap_or_default() }
    fn at(&self) -> (String, String) { self.above.last().map_or_else(|| (self.tab.to_string(), String::new()), |(n, id, _)| (n.clone(), id.clone())) }
    fn window(&mut self) -> Window {
        let (name, id) = self.at();
        let args = json!({ "id": id, "now": NOW, "kept": self.kept, "app": self.app });
        let mut screen: Screen = self.core.screen(&name, &args).unwrap_or_else(|e| Screen { title: e, ..Screen::default() });
        if !self.above.is_empty() {
            if screen.title.is_empty() { screen.title = self.above.last().unwrap().2.clone(); }
            screen.back = Some(turbo_screens::act("close"));
        }
        let tab = |id: &str, label: &str, icon| Tab { id: id.into(), label: label.into(), icon, count: String::new() };
        Window { key: format!("{name} {id}"), depth: self.above.len() as i32 as _, tab: self.tab.into(), tabs: vec![tab("you", "You", Icon::UserRound), tab("stats", "Stats", Icon::ChartColumn), tab("settings", "Settings", Icon::Settings)], screen, running: Vec::new(), again: None }
    }
    fn hear(&mut self, ctx: &Context, s: Sent) {
        if s.act == "close" { self.above.pop(); return; }
        let word = s.value.as_str().unwrap_or("");
        if s.act == "tab" { if let Some(t) = ["you", "stats", "settings"].into_iter().find(|t| *t == word) { self.tab = t; self.above.clear(); return; } }
        let (name, id) = self.at();
        let answer = self.ask("act", json!({ "name": name, "id": id, "act": s.act, "of": s.of, "value": s.value, "fields": s.fields, "now": NOW, "kept": self.kept, "app": self.app }));
        if let Some(e) = answer["error"].as_str() { self.painter.say(say(e, None)); return; }
        for d in answer["deeds"].as_array().cloned().unwrap_or_default() {
            let text = |k: &str| d[k].as_str().unwrap_or("").to_string();
            match d["do"].as_str().unwrap_or("") {
                "keep" => {
                    self.kept[text("key")] = d["value"].clone();
                    if let Some(id) = self.kept["nativeLook"]["palette"].as_str() { let id = id.to_string(); self.dress(ctx, &id); }
                }
                "switch" => self.app[text("name")] = d["on"].clone(),
                "say" => self.painter.say(say(text("text"), None)),
                "screen" => self.above.push((text("name"), text("id"), text("title"))),
                other => self.painter.say(say(format!("Not in this try-out: {other}"), None)),
            }
        }
    }
    fn dress(&mut self, ctx: &Context, palette: &str) {
        if Palette::all().iter().any(|p| p.0 == palette && p.1.dark) { self.painter.k = Kit::new(palette); self.painter.k.dress(ctx); }
    }
}

impl Page for Try {
    fn palette(&self) -> &Palette { &self.painter.k.p }
    fn draw(&mut self, ui: &mut egui::Ui) -> Glass {
        let window = self.window();
        let (glass, sent) = self.painter.draw(ui, &window);
        if !sent.is_empty() { ui.ctx().request_repaint(); }
        for s in sent { self.hear(ui.ctx(), s); }
        glass
    }
}

/// Stand-ins for thumbnails and faces: two colours from the address, no network.
fn covers() -> impl FnMut(&Context, &str) -> Option<egui::load::SizedTexture> {
    let mut held: std::collections::HashMap<String, egui::TextureHandle> = Default::default();
    move |ctx, url| {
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

fn start(ctx: &Context) -> Try {
    let palettes: Value = serde_json::from_str(include_str!("../../android/kit/src/main/assets/palettes.json")).unwrap();
    let app = json!({ "version": "try-out", "styles": [{ "id": "liquid", "label": "Liquid Glass" }], "palettes": palettes, "night": true, "signedIn": true, "ads": true, "pip": false, "doing": "", "error": "", "checking": "", "link": { "busy": "", "error": "", "code": "", "address": "" } });
    let mut core = tv_core::Core::default();
    let watches: Value = serde_json::from_str(HISTORY).unwrap();
    core.call("load", &json!({ "watches": watches, "tz": [[0, 46_800_000]] }).to_string());
    let words = Words::of("TurboViewer");
    let painter = Painter::new(ctx, "red", Kitchen { icon: app_icon, photo: Box::new(covers()), ..Kitchen::new(words) });
    Try { painter, core, tab: "you", above: Vec::new(), kept: json!({ "nativeLook": { "style": "liquid", "palette": "red", "follow": false } }), app }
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
                if let Some(x) = tab.and_then(|w| ["you", "stats", "settings"].into_iter().find(|x| *x == w)) { t.tab = x; }
                t
            });
            s.run(1.0);
            s.steps(&steps);
            s.png(&file);
            return;
        }
    }
    turbo_egui::window::run("TurboViewer try-out", start);
}
