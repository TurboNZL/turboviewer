//! The safety copy: the history as a plain backup file, with a copy a day, so that no fault in the browser or in the database can take it.
use crate::{files::{private_dir, write_atomic, Kind}, Res};
use serde_json::{json, Value};
use std::{fs, path::Path, time::UNIX_EPOCH};
use tv_core::model::{civil, DAY};

pub const LATEST: &str = "turboviewer-history.json";
fn count(p: &Path) -> usize { fs::read(p).ok().and_then(|t| serde_json::from_slice::<Value>(&t).ok()).and_then(|v| v["watches"].as_array().map(Vec::len)).unwrap_or(0) }
fn prune(dir: &Path, start: &str, keep: usize) {
    let mut l: Vec<_> = fs::read_dir(dir).into_iter().flatten().flatten().filter(|f| { let n = f.file_name(); let n = n.to_string_lossy(); n.starts_with(start) && n.ends_with(".json") }).map(|f| f.path()).collect();
    l.sort(); for p in l.iter().rev().skip(keep) { let _ = fs::remove_file(p); }
}
/// Never replaces a bigger copy with an empty one, nor with a much smaller one without keeping the old one aside.
pub fn mirror(text: &str, dir: &Path, now: f64) -> Res<Value> {
    let v: Value = serde_json::from_str(text).map_err(|_| "The safety copy is not valid JSON.")?;
    let n = v["watches"].as_array().filter(|_| v["format"] == "turboviewer-backup").ok_or("That is not a TurboViewer backup.")?.len();
    if n == 0 { return Ok(json!({ "saved": false, "reason": "empty" })); }
    private_dir(dir)?; let latest = dir.join(LATEST); let old = count(&latest);
    if (n as f64) < old as f64 * 0.8 { write_atomic(&dir.join(format!("turboviewer-history-shrunk-{}.json", (now / 1000.0) as i64)), &fs::read(&latest).map_err(|e| e.to_string())?, Kind::Private)?; prune(dir, "turboviewer-history-shrunk-", 3); }
    write_atomic(&latest, text.as_bytes(), Kind::Private)?;
    let (y, m, d) = civil((now / DAY).floor() as i64); let day = dir.join(format!("turboviewer-history-{y}-{m:02}-{d:02}.json"));
    if !day.exists() { write_atomic(&day, text.as_bytes(), Kind::Private)?; prune(dir, "turboviewer-history-2", 14); }
    Ok(json!({ "saved": true, "count": n }))
}
pub fn peek(dir: &Path) -> Value {
    let p = dir.join(LATEST); let at = fs::metadata(&p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64); let n = count(&p);
    json!({ "count": n, "at": if n > 0 { at } else { 0 }, "folder": dir.display().to_string() })
}
/// A browser takes at most 1 MB in one message: long texts go in parts. Counted in bytes, with room for the quotes that get a backslash.
pub fn parts(text: &str) -> Vec<&str> {
    const MOST: usize = 400_000; let (mut out, mut rest) = (vec![], text);
    while rest.len() > MOST { let mut i = MOST; while !rest.is_char_boundary(i) { i -= 1; } let (a, b) = rest.split_at(i); out.push(a); rest = b; }
    out.push(rest); out
}
