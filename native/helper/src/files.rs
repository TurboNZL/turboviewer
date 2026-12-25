//! Where things are kept, and writing a file so that a failure half way leaves the old one.
use crate::Res;
use std::{env, fs, io::Write, path::{Path, PathBuf}, sync::atomic::{AtomicU32, Ordering}};

/// ~/.local/share/turboviewer, or %LOCALAPPDATA%\TurboViewer
pub fn data_dir() -> PathBuf {
    let var = |k: &str| env::var_os(k).filter(|v| !v.is_empty()).map(PathBuf::from);
    if cfg!(windows) { return var("LOCALAPPDATA").unwrap_or_else(env::temp_dir).join("TurboViewer"); }
    var("XDG_DATA_HOME").unwrap_or_else(|| var("HOME").unwrap_or_else(env::temp_dir).join(".local/share")).join("turboviewer")
}
pub fn ext_dir() -> PathBuf { data_dir().join("extension") }
pub fn hist_dir() -> PathBuf { data_dir().join("history") }

/// `private`: only this account may read it. `program`: may be started.
#[derive(Clone, Copy, PartialEq)]
pub enum Kind { Plain, Private, Program }

pub fn write_atomic(path: &Path, data: &[u8], kind: Kind) -> Res<()> {
    static N: AtomicU32 = AtomicU32::new(0);
    let dir = path.parent().ok_or("no folder")?; let say = |e: std::io::Error| format!("Could not write {}: {e}", path.display());
    fs::create_dir_all(dir).map_err(say)?;
    let tmp = dir.join(format!(".tv-{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
    let go = || -> std::io::Result<()> {
        let mut o = fs::OpenOptions::new(); o.write(true).create_new(true);
        #[cfg(unix)] { use std::os::unix::fs::OpenOptionsExt; o.mode(match kind { Kind::Plain => 0o644, Kind::Private => 0o600, Kind::Program => 0o755 }); }
        let _ = kind; let mut f = o.open(&tmp)?; f.write_all(data)?; f.sync_all()?; drop(f); fs::rename(&tmp, path)
    };
    go().map_err(|e| { let _ = fs::remove_file(&tmp); say(e) })
}
pub fn private_dir(dir: &Path) -> Res<()> {
    fs::create_dir_all(dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; let _ = fs::set_permissions(dir, fs::Permissions::from_mode(0o700)); }
    Ok(())
}
