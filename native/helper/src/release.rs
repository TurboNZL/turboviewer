//! Installing a release: the newest one of TurboNZL/turboviewer, checked, written into the extension's folder (same rules as src/core/update.ts).
use crate::{files::{self, write_atomic, Kind}, Res, HELPER_VERSION};
use base64::Engine;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{fs, io::{Cursor, Read}, path::Path, time::Duration};

pub const API: &str = "https://api.github.com/repos/TurboNZL/turboviewer/releases/latest";
const NAME: &str = "TurboViewer";
const MAX_BYTES: u64 = 40_000_000;
/// This program's name inside a release's native/ folder, and in the data folder.
pub const PROGRAM: &str = if cfg!(windows) { "turboviewer-helper.exe" } else { "turboviewer-helper" };

pub fn parse_version(v: &str) -> Option<Vec<u32>> {
    let l: Option<Vec<u32>> = { let v = v.trim(); v.strip_prefix('v').unwrap_or(v) }.split('.').map(|p| if p.bytes().all(|b| b.is_ascii_digit()) { p.parse().ok() } else { None }).collect();
    l.filter(|l| l.len() <= 4)
}
pub fn is_newer(candidate: &str, current: &str) -> bool {
    let (Some(mut a), Some(mut b)) = (parse_version(candidate), parse_version(current)) else { return false };
    let n = a.len().max(b.len()); a.resize(n, 0); b.resize(n, 0); a > b
}
/// (version, the zip's address)
pub fn parse_release(j: &Value) -> Option<(String, Option<String>)> {
    let tag = j["tag_name"].as_str()?; if j["draft"] == true || j["prerelease"] == true { return None; } parse_version(tag)?;
    let v = tag.trim().trim_start_matches('v').to_string(); let want = format!("turboviewer-{v}-extension.zip");
    let url = j["assets"].as_array().and_then(|l| l.iter().filter(|a| a["name"] == want.as_str()).filter_map(|a| a["browser_download_url"].as_str()).find(|u| u.starts_with("https://github.com/"))).map(Into::into);
    Some((v, url))
}

pub type Get<'a> = &'a dyn Fn(&str, u64) -> Res<Vec<u8>>;
pub fn get(url: &str, limit: u64) -> Res<Vec<u8>> {
    let agent = ureq::AgentBuilder::new().https_only(true).timeout_connect(Duration::from_secs(20)).timeout_read(Duration::from_secs(60)).user_agent(&format!("turboviewer-updater/{HELPER_VERSION}")).build();
    let r = agent.get(url).set("Accept", if url.contains("api.github.com") { "application/vnd.github+json" } else { "*/*" }).call().map_err(|e| match e { ureq::Error::Status(c, _) => format!("GitHub answered {c}."), e => format!("The download failed: {e}") })?;
    let mut b = vec![]; r.into_reader().take(limit + 1).read_to_end(&mut b).map_err(|e| format!("The download stopped: {e}"))?;
    if b.len() as u64 > limit { return Err("The download is larger than expected.".into()); } Ok(b)
}

fn safe(p: &str) -> bool { !p.is_empty() && !p.starts_with('/') && !p.contains(['\\', ':']) && !p.split('/').any(|s| matches!(s, "" | "." | "..")) }
/// Opens the zip and checks it is TurboViewer at the expected version with the files its manifest needs.
pub fn plan(zip: &[u8], version: &str) -> Res<Vec<(String, Vec<u8>)>> {
    let mut z = zip::ZipArchive::new(Cursor::new(zip)).map_err(|_| "The download is not a zip.")?; let (mut out, mut total) = (vec![], 0u64);
    for i in 0..z.len() {
        let mut f = z.by_index(i).map_err(|_| "The download is damaged.")?; if f.is_dir() { continue; }
        let p = f.name().to_string(); if !safe(&p) { return Err(format!("The download holds a file name that is not allowed ({p:?}).")); }
        let mut b = vec![]; (&mut f).take(4 * MAX_BYTES - total + 1).read_to_end(&mut b).map_err(|_| "The download is damaged.")?;
        total += b.len() as u64; if total > 4 * MAX_BYTES { return Err("The download unpacks to more than expected.".into()); } out.push((p, b));
    }
    let man = out.iter().find(|f| f.0 == "manifest.json").ok_or("The download is not a TurboViewer release (no manifest.json).")?;
    let m: Value = serde_json::from_slice(&man.1).map_err(|_| "The downloaded manifest.json is damaged.")?;
    if m["name"] != NAME { return Err(format!("The download is for {}, not {NAME}.", m["name"])); }
    if m["version"] != version { return Err(format!("Expected version {version} but the download is {}.", m["version"])); }
    let mut need: Vec<&str> = vec!["stats.html", "stats.js"]; need.extend(m["background"]["service_worker"].as_str());
    for c in m["content_scripts"].as_array().into_iter().flatten() { need.extend(c["js"].as_array().into_iter().flatten().filter_map(Value::as_str)); }
    need.retain(|n| !out.iter().any(|f| f.0 == *n)); if !need.is_empty() { return Err(format!("The download is incomplete (missing {}).", need.join(", "))); }
    Ok(out)
}
/// The folder must be empty (a first install) or hold this extension. Its version, or "" when empty.
pub fn folder_version(folder: &Path) -> Res<String> {
    let Ok(t) = fs::read(folder.join("manifest.json")) else {
        return if fs::read_dir(folder).is_ok_and(|mut d| d.next().is_some()) { Err(format!("{} has files but no manifest.json; not touching it.", folder.display())) } else { Ok(String::new()) };
    };
    let m: Value = serde_json::from_slice(&t).map_err(|_| format!("The manifest.json in {} is damaged.", folder.display()))?;
    if m["name"] != NAME { return Err(format!("{} holds {}, not {NAME}.", folder.display(), m["name"])); }
    Ok(m["version"].as_str().unwrap_or("").into())
}
/// The latest release into `folder`: (version, was anything installed). The manifest is written last, so a failure half way leaves the old version in place.
pub fn install(folder: &Path, get: Get, step: &mut dyn FnMut(String)) -> Res<(String, bool)> {
    step("Checking the extension folder…".into()); let current = folder_version(folder)?;
    step("Asking GitHub for the latest release…".into());
    let (v, url) = parse_release(&serde_json::from_slice(&get(API, 1_000_000)?).map_err(|_| "GitHub's answer could not be read.")?).ok_or("GitHub has no usable TurboViewer release right now.")?;
    if !current.is_empty() && !is_newer(&v, &current) { return Ok((current, false)); }
    let url = url.ok_or_else(|| format!("Release {v} has no extension zip."))?;
    step(format!("Downloading {v}…")); let zip = get(&url, MAX_BYTES)?;
    step("Checking the download…".into()); let mut l = plan(&zip, &v)?;
    step(format!("Writing {} files…", l.len())); l.sort_by_key(|f| f.0 == "manifest.json");
    for (p, b) in &l { let program = p.ends_with(".py") || p.ends_with(".sh") || p == &format!("native/{PROGRAM}"); write_atomic(&p.split('/').fold(folder.to_path_buf(), |a, s| a.join(s)), b, if program { Kind::Program } else { Kind::Plain })?; }
    Ok((v, true))
}
/// A release can carry a newer copy of this program: it takes this one's place. Windows does not overwrite a running program but lets it be renamed.
pub fn update_self(folder: &Path) -> Res<bool> {
    let new = fs::read(folder.join("native").join(PROGRAM)).map_err(|e| e.to_string())?; let me = files::data_dir().join(PROGRAM);
    let old = fs::read(&me).unwrap_or_default(); if new.is_empty() || new == old { return Ok(false); }
    if cfg!(windows) && !old.is_empty() { let aside = me.with_extension("old"); let _ = fs::remove_file(&aside); fs::rename(&me, &aside).map_err(|e| e.to_string())?; if let Err(e) = write_atomic(&me, &new, Kind::Program) { let _ = fs::rename(&aside, &me); return Err(e); } return Ok(true); }
    write_atomic(&me, &new, Kind::Program)?; Ok(true)
}
/// Chromium's ID for a manifest "key": the first 128 bits of SHA-256 of the public key, as letters a to p.
pub fn extension_id(key: &str) -> Option<String> {
    let h = Sha256::digest(base64::engine::general_purpose::STANDARD.decode(key).ok()?);
    Some(h[..16].iter().flat_map(|b| [b >> 4, b & 15]).map(|n| (b'a' + n) as char).collect())
}
