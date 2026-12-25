//! Backups, encrypted backups and linked devices (src/core/backup.ts, link.ts), byte for byte the formats the extension writes and reads.
use crate::{books::ImportInfo, model::*};
use aes_gcm::{aead::Aead, Aes256Gcm, KeyInit, Nonce};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const VERSION: u64 = 2;
pub fn backup(watches: &[&Watch], imports: &[ImportInfo], now: f64) -> Value { json!({ "format": "turboviewer-backup", "version": VERSION, "exportedAt": N(now), "watches": watches, "imports": imports }) }
/// Entries that are not watches are dropped; a backup from a newer version is refused, because nobody knows what changed.
pub fn read_backup(v: &Value) -> Result<(Vec<Watch>, Vec<ImportInfo>), String> {
    let list = v["watches"].as_array().filter(|_| v["format"] == "turboviewer-backup").ok_or("This is not a TurboViewer backup.")?;
    match v["version"].as_u64() { Some(n) if n <= VERSION => {} _ => return Err(format!("This backup is from a newer TurboViewer (format {}); update TurboViewer first.", v["version"])) }
    Ok((list.iter().filter_map(|w| Watch::deserialize(w).ok()).collect(), v["imports"].as_array().map_or(vec![], |l| l.iter().filter_map(|i| ImportInfo::deserialize(i).ok()).collect())))
}

const ITER: u32 = 250_000;
fn key(pass: &str, salt: &[u8], iter: u32) -> Aes256Gcm { let mut k = [0u8; 32]; pbkdf2::pbkdf2_hmac::<sha2::Sha256>(pass.as_bytes(), salt, iter, &mut k); Aes256Gcm::new(&k.into()) }
fn random<const L: usize>() -> [u8; L] { let mut b = [0u8; L]; getrandom::getrandom(&mut b).expect("random numbers"); b }
pub fn seal(v: &Value, pass: &str) -> Value {
    let (salt, iv) = (random::<16>(), random::<12>());
    let data = key(pass, &salt, ITER).encrypt(Nonce::from_slice(&iv), v.to_string().as_bytes()).expect("sealing");
    json!({ "format": "turboviewer-sealed", "version": 1, "iter": ITER, "salt": B64.encode(salt), "iv": B64.encode(iv), "data": B64.encode(data) })
}
pub fn unseal(s: &Value, pass: &str) -> Result<Value, String> {
    if s["format"] != "turboviewer-sealed" { return Err("This is not an encrypted TurboViewer backup.".into()); }
    let part = |k: &str| s[k].as_str().and_then(|x| B64.decode(x).ok());
    (|| { let (salt, iv, data) = (part("salt")?, part("iv")?, part("data")?); if iv.len() != 12 { return None; } serde_json::from_slice(&key(pass, &salt, ITER).decrypt(Nonce::from_slice(&iv), data.as_slice()).ok()?).ok() })().ok_or_else(|| "Wrong passphrase, or the file is damaged.".into())
}

// ---------- linked devices ----------
const ALPHABET: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
pub fn code() -> String { let mut s = String::new(); while s.len() < 12 { for b in random::<16>() { if b < 248 && s.len() < 12 { s.push(ALPHABET[b as usize % 31] as char); } } } format!("{}-{}-{}", &s[..4], &s[4..8], &s[8..]) }
pub fn device_id() -> String { random::<16>().iter().map(|b| b"abcdefghijklmnopqrstuvwxyz012345"[*b as usize % 32] as char).collect() }

/// What a device says about itself inside a sealed part; `key` comes from the side that showed the code.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Link { pub id: String, pub name: String, pub kind: String, #[serde(default)] pub address: String, #[serde(default, skip_serializing_if = "Option::is_none")] pub key: Option<String> }
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Peer { pub name: String, #[serde(default)] pub address: String, #[serde(default)] pub last: N, #[serde(default, skip_serializing_if = "Option::is_none")] pub id: Option<String>, #[serde(default, skip_serializing_if = "Option::is_none")] pub key: Option<String>, #[serde(default, skip_serializing_if = "Option::is_none")] pub kind: Option<String>, #[serde(default)] pub fails: u32 }

/// "192.168.1.20", with or without http:// and a port, as the sync address; "" for anything not on a home network.
pub fn address(v: &str) -> String {
    let s = v.trim().trim_start_matches("http://").trim_end_matches('/'); let (h, p) = s.split_once(':').unwrap_or((s, "8765"));
    let n: Vec<u8> = h.split('.').filter_map(|x| x.parse().ok()).collect(); let Ok(port) = p.parse::<u16>() else { return String::new() };
    if h.split('.').count() == 4 && n.len() == 4 && (n[0] == 10 || (n[0] == 172 && (16..=31).contains(&n[1])) || (n[0] == 192 && n[1] == 168)) { format!("http://{h}:{port}") } else { String::new() }
}
pub fn read_link(v: &Value) -> Option<Link> {
    let l = Link::deserialize(&v["link"]).ok()?; if l.id.len() != 16 || !l.id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()) { return None; }
    let name: String = l.name.chars().filter(|c| !c.is_control() && *c != '<' && *c != '>').collect::<String>().trim().chars().take(40).collect();
    let ok = |k: &str| k.len() == 29 && k.split('-').count() == 6 && k.split('-').all(|p| p.len() == 4 && p.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit()));
    Some(Link { name: if name.is_empty() { "A device".into() } else { name }, kind: if l.kind == "phone" { "phone".into() } else { "computer".into() }, address: address(&l.address), key: l.key.filter(|k| ok(k)), id: l.id })
}
/// The list with this device in it, newest first: found by its id, else by the name or address an older pairing kept.
pub fn with_peer(list: &[Peer], p: Peer) -> Vec<Peer> {
    let same = |o: &Peer| if p.id.is_some() && o.id.is_some() { o.id == p.id } else { (!p.address.is_empty() && o.address == p.address) || o.name == p.name };
    let old = list.iter().find(|o| same(o)).cloned().unwrap_or_default();
    let mut out = vec![Peer { address: if p.address.is_empty() { old.address } else { p.address.clone() }, id: p.id.clone().or(old.id), key: p.key.clone().or(old.key), kind: p.kind.clone().or(old.kind), fails: 0, name: p.name.clone(), last: p.last }];
    out.extend(list.iter().filter(|o| !same(o)).cloned()); out.truncate(12); out
}
