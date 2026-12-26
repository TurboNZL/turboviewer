//! The history on this computer: one SQLite file, outside every browser. Several browsers may each have a helper running on it at once, so before the rules
//! (tv-core) are asked anything it is read again if another one wrote. A record is kept as the JSON it came as, also one this version cannot read.
use crate::{copy, files, now, Res};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::{collections::HashSet, path::Path, time::Duration};
use tv_core::Core;

pub struct History { db: Connection, core: Core, seen: Option<(i64, u64)>, writes: u64, tz: Value }
fn sql(e: rusqlite::Error) -> String { format!("The history file could not be used: {e}") }
fn ts(w: &Value) -> f64 { w["ts"].as_f64().unwrap_or(0.0) }
fn ms(w: &Value) -> f64 { w["ms"].as_f64().unwrap_or(0.0) }
/// Room for one answer to the browser (1 MB at most, and quotes grow).
const PAGE: usize = 400_000;

impl History {
    pub fn open(dir: &Path) -> Res<History> {
        files::private_dir(dir)?; let file = dir.join("history.db"); let db = Connection::open(&file).map_err(sql)?;
        #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; let _ = std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o600)); }
        db.busy_timeout(Duration::from_secs(10)).map_err(sql)?;
        let v: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0)).map_err(sql)?; if v > 1 { return Err("The history was written by a newer TurboViewer; update this one first.".into()); }
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS watches(id TEXT PRIMARY KEY, ts REAL NOT NULL, ms REAL NOT NULL, json TEXT NOT NULL); CREATE INDEX IF NOT EXISTS by_ts ON watches(ts, id); CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, json TEXT NOT NULL); PRAGMA user_version=1;").map_err(sql)?;
        Ok(History { db, core: Core::default(), seen: None, writes: 0, tz: json!([]) })
    }

    pub fn meta(&self, key: &str) -> Res<Option<Value>> { Ok(self.db.query_row("SELECT json FROM meta WHERE key=?", [key], |r| r.get::<_, String>(0)).optional().map_err(sql)?.and_then(|t| serde_json::from_str(&t).ok())) }
    pub fn set_meta(&mut self, key: &str, v: &Value) -> Res<()> { self.writes += u64::from(key == "imports"); self.db.execute("INSERT INTO meta VALUES(?,?) ON CONFLICT(key) DO UPDATE SET json=excluded.json", params![key, v.to_string()]).map(|_| ()).map_err(sql) }
    pub fn count(&self) -> Res<usize> { self.db.query_row("SELECT count(*) FROM watches", [], |r| r.get::<_, i64>(0)).map(|n| n as usize).map_err(sql) }

    /// `longest`: a record already here is only replaced by one that was watched longer (moving a history in); else the newest word wins (recording). All or nothing.
    pub fn put(&mut self, l: &[Value], longest: bool) -> Res<usize> {
        if l.iter().any(|w| w["id"].as_str().is_none_or(str::is_empty)) { return Err("A watch without an id cannot be kept.".into()); }
        self.writes += 1; let t = self.db.transaction().map_err(sql)?; let mut n = 0;
        { let mut q = t.prepare_cached(if longest { "INSERT INTO watches VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET ts=excluded.ts, ms=excluded.ms, json=excluded.json WHERE excluded.ms>watches.ms" } else { "INSERT INTO watches VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET ts=excluded.ts, ms=excluded.ms, json=excluded.json" }).map_err(sql)?;
          for w in l { n += q.execute(params![w["id"].as_str(), ts(w), ms(w), w.to_string()]).map_err(sql)?; } }
        t.commit().map_err(sql)?; Ok(n)
    }
    /// What a recorder sends every few seconds: the rules are told the few new ones instead of reading everything again.
    fn record(&mut self, l: &[Value]) -> Res<usize> {
        let v: i64 = self.db.query_row("PRAGMA data_version", [], |r| r.get(0)).map_err(sql)?; let fits = l.len() <= 20 && self.seen == Some((v, self.writes)); let n = self.put(l, false)?;
        if fits && l.iter().all(|w| serde_json::from_str::<Value>(&self.core.call("put", &json!({ "watch": w }).to_string())).is_ok_and(|r| r["error"].is_null())) { self.seen = Some((v, self.writes)); } Ok(n)
    }
    pub fn remove(&mut self, ids: &[&str]) -> Res<()> {
        self.writes += 1; let t = self.db.transaction().map_err(sql)?;
        { let mut q = t.prepare_cached("DELETE FROM watches WHERE id=?").map_err(sql)?; for i in ids { q.execute([i]).map_err(sql)?; } } t.commit().map_err(sql)
    }
    /// Of these [id, ms], the ids that are not here, or shorter here. Empty means everything arrived.
    pub fn missing(&self, l: &[Value]) -> Res<Vec<String>> {
        let mut q = self.db.prepare_cached("SELECT ms FROM watches WHERE id=?").map_err(sql)?; let mut out = vec![];
        for x in l { let id = x[0].as_str().unwrap_or(""); let have: Option<f64> = q.query_row([id], |r| r.get(0)).optional().map_err(sql)?; if have.is_none_or(|h| h < x[1].as_f64().unwrap_or(0.0)) { out.push(id.into()); } } Ok(out)
    }
    /// Oldest first, from after `[ts, id]`, as many as fit in one message; `next` is where to go on (null at the end).
    pub fn page(&self, after: &Value) -> Res<Value> {
        let (t, i) = (after[0].as_f64().unwrap_or(f64::MIN), after[1].as_str().unwrap_or(""));
        let mut q = self.db.prepare_cached("SELECT ts, id, json FROM watches WHERE (ts, id) > (?, ?) ORDER BY ts, id").map_err(sql)?; let mut rows = q.query(params![t, i]).map_err(sql)?;
        let (mut items, mut size, mut next): (Vec<Value>, usize, Value) = (vec![], 0, Value::Null);
        while let Some(r) = rows.next().map_err(sql)? {
            let text: String = r.get(2).map_err(sql)?; if size + text.len() > PAGE && !items.is_empty() { let w: &Value = &items[items.len() - 1]; next = json!([ts(w), w["id"]]); break; }
            size += text.len(); items.push(serde_json::from_str(&text).map_err(|e| format!("A record in the history file is damaged: {e}"))?);
        }
        Ok(json!({ "items": items, "next": next, "total": self.count()? }))
    }

    fn fresh(&mut self) -> Res<()> {
        let v: i64 = self.db.query_row("PRAGMA data_version", [], |r| r.get(0)).map_err(sql)?; if self.seen == Some((v, self.writes)) { return Ok(()); }
        let all: Vec<Value> = { let mut q = self.db.prepare_cached("SELECT json FROM watches ORDER BY ts, id").map_err(sql)?; let l = q.query_map([], |r| r.get::<_, String>(0)).map_err(sql)?.filter_map(|t| serde_json::from_str(&t.ok()?).ok()).collect(); l };
        let mut a = json!({ "watches": all, "tz": self.tz }); if let Some(i) = self.meta("imports")? { a["imports"] = i; }
        let r: Value = serde_json::from_str(&self.core.call("load", &a.to_string())).unwrap_or_default(); if let Some(e) = r["error"].as_str() { return Err(e.into()); }
        self.seen = Some((v, self.writes)); Ok(())
    }
    /// Asks the rules something and writes down what they changed.
    pub fn ask(&mut self, name: &str, mut a: Value) -> Res<Value> {
        if matches!(name, "load" | "put" | "clear") { return Err("The history is changed through its own calls.".into()); }
        if name == "tz" { self.tz = a["tz"].clone(); } self.fresh()?; if a.is_null() { a = json!({}); } if a.get("now").is_none() { a["now"] = json!(now()); }
        let r: Value = serde_json::from_str(&self.core.call(name, &a.to_string())).map_err(|e| e.to_string())?; if let Some(e) = r["error"].as_str() { return Err(e.into()); }
        let l = |k: &str| r[k].as_array().cloned().unwrap_or_default(); let (put, gone) = (l("changed"), l("removed"));
        if !put.is_empty() || !gone.is_empty() || r["imports"].is_array() {
            let was = self.writes; let done = (|| { if !put.is_empty() { self.put(&put, false)?; } if !gone.is_empty() { self.remove(&gone.iter().filter_map(Value::as_str).collect::<Vec<_>>())?; } if r["imports"].is_array() { self.set_meta("imports", &r["imports"])?; } Ok::<_, String>(()) })();
            // the rules already hold this; if writing failed they are read again from the file
            self.seen = if done.is_ok() { self.seen.map(|s| (s.0, s.1 + self.writes - was)) } else { None }; done?;
        }
        Ok(r)
    }
    pub fn backup(&mut self) -> Res<String> {
        // every record as stored, also the ones the rules cannot read
        let mut l = vec![]; let mut at = Value::Null; loop { let mut p = self.page(&at)?; l.append(p["items"].as_array_mut().ok_or("no page")?); at = p["next"].take(); if at.is_null() { break; } }
        Ok(json!({ "format": "turboviewer-backup", "version": 2, "exportedAt": now() as i64, "watches": l, "imports": self.meta("imports")?.unwrap_or(json!([])) }).to_string())
    }
    pub fn safety_copy(&mut self, dir: &Path) -> Res<Value> { copy::mirror(&self.backup()?, dir, now()) }

    /// The calls the extension's db.ts makes.
    pub fn call(&mut self, op: &str, a: &Value) -> Res<Value> {
        let list = |v: &Value| v.as_array().cloned().ok_or("A list was expected.".to_string());
        Ok(match op {
            "putWatches" => json!(self.record(&list(&a[0])?)?),
            "moveIn" => json!(self.put(&list(&a[0])?, true)?),
            "missing" => json!(self.missing(&list(&a[0])?)?),
            "watchesPage" => self.page(&a[0])?,
            "removeWatches" => { let l = list(&a[0])?; let l: HashSet<&str> = l.iter().filter_map(Value::as_str).collect(); self.remove(&l.into_iter().collect::<Vec<_>>())?; Value::Null }
            // [changes by other programs, changes on this line]: the same two numbers mean the same watches
            "stamp" => json!([self.db.query_row("PRAGMA data_version", [], |r| r.get::<_, i64>(0)).map_err(sql)?, self.writes]),
            "address" => json!(crate::link::address()),
            "clearWatches" => { self.writes += 1; self.db.execute("DELETE FROM watches", []).map_err(sql)?; Value::Null }
            "getMeta" => { let k = a[0].as_str().unwrap_or(""); json!({ "value": self.meta(k)? }) }
            "setMeta" => { let k = a[0].as_str().filter(|k| !k.is_empty() && !k.starts_with('~')).ok_or("That cannot be set.")?.to_string(); self.set_meta(&k, &a[1])?; Value::Null }
            "core" => self.ask(a[0].as_str().unwrap_or(""), a[1].clone())?,
            _ => return Err(format!("The history has no call \"{op}\".")),
        })
    }
}
