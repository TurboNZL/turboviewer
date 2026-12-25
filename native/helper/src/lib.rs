//! TurboViewer's helper on the computer: what a browser extension cannot do by itself. The browser starts it (native messaging) and it installs releases, keeps
//! the history in a file of its own, and is there on the home network for the person's phone. It answers every message the Python and PowerShell helpers
//! answered (helper 6), so it can take their place. It never takes a web address or a path from the browser.
pub mod copy;
pub mod files;
pub mod history;
pub mod lan;
pub mod link;
pub mod plugins;
pub mod release;
pub mod serve;

/// 7: the Rust helper. History in history.db, `stay`, `sync`, long answers in parts.
pub const HELPER_VERSION: u32 = 7;
pub type Res<T> = Result<T, String>;
pub fn now() -> f64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0.0, |d| d.as_millis() as f64) }
