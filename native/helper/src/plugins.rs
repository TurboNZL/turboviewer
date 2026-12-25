//! A browser extension may only run code inside its own folder, so the page downloads a plugin and the helper writes it into <extension>/plugins/dl/<id>/.
//! Release updates never touch that folder.
use crate::{files::{write_atomic, Kind}, Res};
use serde_json::Value;
use std::{fs, path::{Path, PathBuf}};

fn dir(folder: &Path, id: &Value) -> Res<PathBuf> {
    let id = id.as_str().filter(|s| (1..=40).contains(&s.len()) && !s.starts_with('-') && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')).ok_or("That plugin name is not allowed.")?;
    Ok(folder.join("plugins").join("dl").join(id))
}
pub fn put(folder: &Path, id: &Value, manifest: &Value, code: &Value) -> Res<PathBuf> {
    let at = dir(folder, id)?; if !folder.join("manifest.json").exists() { return Err(format!("TurboViewer is not installed in {} yet. Install it with the one-command installer first.", folder.display())); }
    let m = manifest.as_str().filter(|m| m.len() <= 100_000).ok_or("The plugin's description is missing or too large.")?;
    if serde_json::from_str::<Value>(m).map_err(|_| "The plugin's description is not JSON.")?["id"] != *id { return Err("The plugin's description names another plugin.".into()); }
    let c = code.as_str().filter(|c| !c.is_empty() && c.len() <= 5 * 1024 * 1024).ok_or("The plugin's code is missing or larger than 5 MB.")?;
    write_atomic(&at.join("index.js"), c.as_bytes(), Kind::Plain)?; write_atomic(&at.join("plugin.json"), m.as_bytes(), Kind::Plain)?; Ok(at)
}
pub fn drop(folder: &Path, id: &Value) -> Res<()> { let at = dir(folder, id)?; for f in ["index.js", "plugin.json"] { let _ = fs::remove_file(at.join(f)); } let _ = fs::remove_dir(at); Ok(()) }
