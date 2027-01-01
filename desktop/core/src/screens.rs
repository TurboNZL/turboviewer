//! What the described screens share: the deeds a host does, and words.
use crate::model::*;
use serde::Serialize;
use serde_json::{json, Value};
use strum::VariantNames;

/// What the host has to do after an action.
#[derive(Clone, Debug, Serialize, VariantNames)]
#[serde(tag = "do", rename_all = "camelCase")]
#[strum(serialize_all = "camelCase")]
pub enum Deed {
    /// Write a setting down, and use it from now on.
    Keep { key: String, value: Value },
    /// A switch the platform keeps for itself: ads, pip, alerts, entryYouTube, entryTwitch.
    Switch { name: String, on: bool },
    Say { text: String },
    /// Ask the core `name` with `args`, showing `doing` meanwhile and `said` after.
    Change { name: String, args: Value, doing: String, said: String },
    Clear {},
    /// Look for a newer version of the app; with `get`, fetch it and hand it to the phone's installer.
    Update { get: bool },
    ChooseFile {},
    SaveBackup { pass: String },
    /// The password for the backup that waits for one; without it, forget that backup.
    Unlock { pass: Option<String> },
    /// Ask YouTube: what the imported watches were (`kinds`), or the channels' pictures. Told to stop, it goes on later from where it was.
    LookUp { kinds: bool },
    StopLookUp { kinds: bool },
    /// A place outside Settings: twitch, twitchSite, twitchSignIn, signIn, switchAccount, switchChannel.
    Visit { place: String },
    /// A video or Short to play; a channel, list or search of YouTube's; a channel on Twitch by its name.
    Play { path: String },
    /// One of YouTube's lists.
    List { path: String, title: String },
    Channel { path: String, name: String, pic: String },
    Twitch { login: String },
    /// A screen of the core on top of this one, about `id`.
    Screen { name: String, id: String, title: String },
    Scan {},
    ShowCode {},
    HideCode {},
    Answer { yes: bool },
    FindDevices {},
    AskDevice { address: String },
    Sync { id: String },
    /// Something done on YouTube or in its player: like, dislike, subscribe, share, queue, unqueue, hide, hideChannel, next, previous, seek, more, moreComments,
    /// likeComment, reply, replies, author.
    Tube { what: String, id: String },
}

pub fn s<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("") }
pub fn or<'a>(v: &'a str, otherwise: &'a str) -> &'a str { if v.is_empty() { otherwise } else { v } }
pub fn list<T: serde::de::DeserializeOwned>(v: &Value) -> Vec<T> { v.as_array().map_or(vec![], |l| l.iter().filter_map(|x| serde_json::from_value(x.clone()).ok()).collect()) }
pub fn thousands(n: usize) -> String { let d = n.to_string(); let mut o = String::new(); for (i, c) in d.chars().enumerate() { if i > 0 && (d.len() - i) % 3 == 0 { o.push(','); } o.push(c); } o }
pub fn many(n: usize, one: &str, more: &str) -> String { format!("{} {}", thousands(n), if n == 1 { one } else { more }) }
pub fn watches(n: usize) -> String { many(n, "watch", "watches") }
/// "1 Mar 2026, 09:05"
pub fn moment(ts: f64, tz: &Tz) -> String { let (d, h) = tz.local(ts); let (y, m, day) = civil(d); let min = ((ts + tz.offset(ts)).rem_euclid(3_600_000.0) / 60_000.0) as u32; format!("{day} {} {y}, {h:02}:{min:02}", MONTHS[m as usize - 1]) }

/// "Today", "Yesterday" or "Friday 25 Dec 2026"
pub fn day_name(d: Day, today: Day) -> String { if d == today { "Today".into() } else if d == today - 1 { "Yesterday".into() } else { let (y, m, day) = civil(d); format!("{} {day} {} {y}", WEEKDAYS[(weekday(d) + 6) % 7], MONTHS[m as usize - 1]) } }
pub const WEEKDAYS: [&str; 7] = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
pub fn thumb(video: &str) -> String { if video.len() == 11 && video.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') { format!("https://i.ytimg.com/vi/{video}/mqdefault.jpg") } else { String::new() } }
/// Where a tap on something watched goes; nothing for what cannot be opened.
pub fn open_video(id: &str, kind: &str) -> Option<Value> { (!thumb(id).is_empty()).then(|| json!(if kind == "short" { format!("/shorts/{id}") } else { format!("/watch?v={id}") })) }
