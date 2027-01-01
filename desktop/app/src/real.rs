//! The try-out on youtube.com: the page hands over what YouTube showed it (`ext/host.js`), and takes back where to go. Outside a browser all of it is empty.

use egui::{Context, load::SizedTexture};
use serde_json::Value;
use std::{cell::RefCell, collections::HashMap};

#[derive(Default)]
struct Held { here: String, listing: String, list: Value, sent: bool, act: Option<String>, said: Option<String>, ctx: Option<Context>, feed: Value, go: Option<String>, more: bool, step: i32, reading: bool, choose: bool, file: Option<(String, String)>, watched: Vec<String>, save: String, store: Vec<String>, stored: Option<String>, watch: Value, at: Option<[f32; 4]>, wanted: Vec<String>, pictures: HashMap<String, Option<egui::TextureHandle>> }
thread_local!(static HELD: RefCell<Held> = Default::default());
fn held<T>(f: impl FnOnce(&mut Held) -> T) -> T { HELD.with_borrow_mut(f) }

/// The video the page is on, when it is a video page.
pub fn video() -> Option<String> {
    #[cfg(target_arch = "wasm32")]
    return web_sys::window().and_then(|w| w.document()).and_then(|d| d.document_element()).and_then(|e| e.get_attribute("data-tv-try")).filter(|v| !v.is_empty());
    #[cfg(not(target_arch = "wasm32"))]
    None
}
/// What is known of that video: `opening`, `about`, `related`, `talk`.
pub fn watch() -> Value { held(|h| h.watch.clone()) }
/// Where the real player goes in this picture, if it shows at all.
pub fn put(at: Option<[f32; 4]>) { held(|h| h.at = at) }
/// Whether the page asked for YouTube's own data.
pub fn on() -> bool {
    #[cfg(target_arch = "wasm32")]
    return web_sys::window().and_then(|w| w.document()).and_then(|d| d.document_element()).is_some_and(|e| e.has_attribute("data-tv-try"));
    #[cfg(not(target_arch = "wasm32"))]
    false
}
pub fn keep(ctx: &Context) { held(|h| h.ctx = Some(ctx.clone())) }
pub fn feed() -> Value { held(|h| if h.feed.is_array() { h.feed.clone() } else { Value::Array(Vec::new()) }) }
/// The screen now shown, by name: the speed meter counts each by itself.
pub fn here(name: &str) { held(|h| if h.here != name { h.here = name.into(); }) }
/// Which of YouTube's lists is on screen, nothing for none.
pub fn listing(path: &str) { held(|h| if h.listing != path { h.listing = path.into(); }) }
/// What the page last answered about a list: `{path, cards, busy, more, failed}`.
pub fn listed() -> Value { held(|h| h.list.clone()) }
pub fn go(path: String) { held(|h| h.go = Some(path)) }
pub fn more() { held(|h| h.more = true) }
/// A press the page carries out on YouTube: `{what, id}`.
pub fn act(press: String) { held(|h| h.act = Some(press)) }
/// Whether something written got to YouTube, once.
pub fn sent() -> bool { held(|h| std::mem::take(&mut h.sent)) }
/// What the page has to tell the person, once.
pub fn said() -> Option<String> { held(|h| h.said.take()) }
/// The next Short, or the one before.
pub fn step(by: i32) { held(|h| h.step = by) }
/// Whether a Short's comments are open.
pub fn reading(is: bool) { held(|h| h.reading = is) }
/// A picture, once the page has fetched it; asked for the first time it is on screen.
pub fn photo(_: &Context, url: &str) -> Option<SizedTexture> {
    held(|h| match h.pictures.get(url) {
        Some(t) => t.as_ref().map(SizedTexture::from_handle),
        None => { h.pictures.insert(url.into(), None); h.wanted.push(url.into()); None }
    })
}

/// The person asked to choose a file; the page opens its chooser.
pub fn choose() { held(|h| h.choose = true) }
/// A chosen file, name and text.
pub fn file() -> Option<(String, String)> { held(|h| h.file.take()) }
/// Watches the recorder made since the last picture.
pub fn watched() -> Vec<String> { held(|h| std::mem::take(&mut h.watched)) }
/// A backup for the page to save as a file.
pub fn save(text: String) { held(|h| h.save = text) }
/// What the page keeps between visits: `{history, kept}`, either may be left out.
pub fn store(json: String) { held(|h| h.store.push(json)) }
/// What it kept, with the time zone: `{history, kept, tz}`.
pub fn stored() -> Option<String> { held(|h| h.stored.take()) }

#[cfg(target_arch = "wasm32")]
mod page {
    use super::held;
    use wasm_bindgen::prelude::wasm_bindgen;

    /// The Home feed as the page scripts collected it: `{cards: [...]}`.
    #[wasm_bindgen]
    pub fn give_home(json: &str) {
        let Ok(mut v) = serde_json::from_str::<serde_json::Value>(json) else { return };
        held(|h| { h.feed = v["cards"].take(); if let Some(c) = &h.ctx { c.request_repaint(); } });
    }
    #[wasm_bindgen]
    pub fn give_watch(json: &str) {
        let Ok(v) = serde_json::from_str::<serde_json::Value>(json) else { return };
        held(|h| { h.watch = v; if let Some(c) = &h.ctx { c.request_repaint(); } });
    }
    #[wasm_bindgen]
    pub fn here() -> String { held(|h| h.here.clone()) }
    #[wasm_bindgen]
    pub fn listing() -> String { held(|h| h.listing.clone()) }
    #[wasm_bindgen]
    pub fn give_list(json: &str) {
        let Ok(v) = serde_json::from_str::<serde_json::Value>(json) else { return };
        held(|h| { h.list = v; wake(h); });
    }
    /// Where the player goes: left, top, width and height, or nothing.
    #[wasm_bindgen]
    pub fn player_at() -> Vec<f32> { held(|h| h.at.map_or_else(Vec::new, |a| a.to_vec())) }
    #[wasm_bindgen]
    pub fn stepped() -> i32 { held(|h| std::mem::take(&mut h.step)) }
    #[wasm_bindgen]
    pub fn reading_talk() -> bool { held(|h| h.reading) }
    fn wake(h: &mut super::Held) { if let Some(c) = &h.ctx { c.request_repaint(); } }
    #[wasm_bindgen]
    pub fn acting() -> String { held(|h| h.act.take().unwrap_or_default()) }
    #[wasm_bindgen]
    pub fn give_say(text: &str) { held(|h| { h.said = Some(text.into()); wake(h); }) }
    #[wasm_bindgen]
    pub fn give_sent() { held(|h| { h.sent = true; wake(h); }) }
    #[wasm_bindgen]
    pub fn wants_file() -> bool { held(|h| std::mem::take(&mut h.choose)) }
    #[wasm_bindgen]
    pub fn give_file(name: &str, text: &str) { held(|h| { h.file = Some((name.into(), text.into())); wake(h); }) }
    #[wasm_bindgen]
    pub fn give_watched(json: &str) { held(|h| { h.watched.push(json.into()); wake(h); }) }
    #[wasm_bindgen]
    pub fn saving() -> String { held(|h| std::mem::take(&mut h.save)) }
    #[wasm_bindgen]
    pub fn storing() -> String { held(|h| if h.store.is_empty() { String::new() } else { format!("[{}]", std::mem::take(&mut h.store).join(",")) }) }
    #[wasm_bindgen]
    pub fn give_stored(json: &str) { held(|h| { h.stored = Some(json.into()); wake(h); }) }
    #[wasm_bindgen]
    pub fn give_picture(url: &str, width: usize, height: usize, rgba: &[u8]) {
        if width == 0 || height == 0 || rgba.len() != width * height * 4 { return; }
        held(|h| {
            let Some(c) = h.ctx.clone() else { return };
            let t = c.load_texture(url, egui::ColorImage::from_rgba_unmultiplied([width, height], rgba), egui::TextureOptions::LINEAR);
            h.pictures.insert(url.into(), Some(t));
            c.request_repaint();
        });
    }
    /// The pictures asked for since the last call, one address to a line.
    #[wasm_bindgen]
    pub fn wanted() -> String { held(|h| std::mem::take(&mut h.wanted).join("\n")) }
    /// Whether the list was read to its end, once.
    #[wasm_bindgen]
    pub fn wants_more() -> bool { held(|h| std::mem::take(&mut h.more)) }
    /// Where the person asked to go, once.
    #[wasm_bindgen]
    pub fn going() -> String { held(|h| h.go.take().unwrap_or_default()) }
}
