//! One watch of one video, and local time. The records are the JSON the extension and the app have always stored (src/core/model.ts): every field is kept,
//! also the ones this code does not know, so a record goes through here unchanged.
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::{Map, Value};

/// A JavaScript number: written back as a whole number when it is one.
#[derive(Clone, Copy, Debug, Default, PartialEq, PartialOrd)]
pub struct N(pub f64);
impl Serialize for N {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        if self.0.fract() == 0.0 && self.0.abs() < 9e15 { s.serialize_i64(self.0 as i64) } else { s.serialize_f64(self.0) }
    }
}
impl<'de> Deserialize<'de> for N {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> { Ok(N(f64::deserialize(d)?)) }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Watch {
    pub id: String,
    pub ts: N,
    pub ms: N,
    #[serde(default)]
    pub exact: bool,
    pub video_id: String,
    pub title: String,
    pub channel: String,
    #[serde(default)]
    pub channel_id: Option<String>,
    #[serde(default = "video")]
    pub kind: String,
    #[serde(default)]
    pub length: Option<N>,
    #[serde(default)]
    pub reached: Option<N>,
    #[serde(default = "extension")]
    pub source: String,
    #[serde(default)]
    pub device: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub import_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    /// What YouTube said this video is, when it was asked: video, short, live or gone. An imported "video" without it is not checked yet.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asked: Option<String>,
    #[serde(flatten)]
    pub more: Map<String, Value>,
}
fn video() -> String { "video".into() }
fn extension() -> String { "extension".into() }

pub const DAY: f64 = 86_400_000.0;
pub const UNKNOWN_CHANNEL: &str = "Unknown channel";
pub fn unknown_channel(name: &str) -> bool { name.trim().is_empty() || name == UNKNOWN_CHANNEL }

impl Watch {
    /// What it is known to be. Google's file links a Short and a stream as a plain video, so an imported one is `unchecked` until YouTube was asked, and `gone` when the video is no longer there to ask about.
    pub fn known_kind(&self) -> &str { if self.kind != "video" || self.source != "takeout" { return &self.kind; } match self.asked.as_deref() { None => "unchecked", Some("gone") => "gone", Some(_) => "video" } }
    pub fn channel_key(&self) -> String { match &self.channel_id { Some(c) if !c.is_empty() => format!("c:{c}"), _ => format!("n:{}", self.channel.to_lowercase()) } }
    /// Share of the video that was watched (0..1), when it can be told.
    pub fn completion(&self) -> Option<f64> {
        let l = self.length?.0;
        if !self.exact || l <= 0.0 || self.kind == "live" { return None; }
        Some((self.reached.map_or(self.ms.0 / 1000.0, |r| r.0) / l).clamp(0.0, 1.0))
    }
    pub fn twitch(&self) -> bool { self.platform.as_deref() == Some("twitch") || self.video_id.starts_with("tw:") }
}

/// Math.round
pub fn round(x: f64) -> f64 { (x + 0.5).floor() }

/// Local time as a table of (from this moment, this many ms ahead of UTC). The host makes it (it knows the time zone); so the same table gives the same answer
/// on a phone, on a computer and in a test.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct Tz(pub Vec<(f64, f64)>);
pub const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/// A local calendar day, counted from 1 Jan 1970.
pub type Day = i64;
impl Tz {
    pub fn offset(&self, ts: f64) -> f64 { let i = self.0.partition_point(|x| x.0 <= ts); self.0.get(i.saturating_sub(1)).map_or(0.0, |x| x.1) }
    /// (day, hour)
    pub fn local(&self, ts: f64) -> (Day, usize) { let l = ts + self.offset(ts); ((l / DAY).floor() as Day, (l.rem_euclid(DAY) / 3_600_000.0) as usize) }
    pub fn day(&self, ts: f64) -> Day { self.local(ts).0 }
    /// The moment a local day starts.
    pub fn start(&self, d: Day) -> f64 { let l = d as f64 * DAY; let t = l - self.offset(l); l - self.offset(t) }
}
pub fn civil(d: Day) -> (i64, i64, i64) {
    let z = d + 719_468; let era = z.div_euclid(146_097); let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365; let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, doy - (153 * mp + 2) / 5 + 1)
}
pub fn from_civil(y: i64, m: i64, d: i64) -> Day {
    let y = if m <= 2 { y - 1 } else { y }; let era = y.div_euclid(400); let yoe = y.rem_euclid(400);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}
/// 0 = Sunday
pub fn weekday(d: Day) -> usize { (d + 4).rem_euclid(7) as usize }
/// "2026/03/01"
pub fn day_key(d: Day) -> String { let (y, m, d) = civil(d); format!("{y}/{m:02}/{d:02}") }
/// "Sun Mar 01 2026"
pub fn date_string(day: Day) -> String { let (y, m, d) = civil(day); format!("{} {} {d:02} {y:04}", DAYS[weekday(day)], MONTHS[m as usize - 1]) }
/// "2026/03" -> "Mar 2026"
pub fn month_label(k: &str) -> String { let (y, m) = (&k[..4], k[5..7].parse::<usize>().unwrap_or(1)); format!("{} {y}", MONTHS[m.clamp(1, 12) - 1]) }

pub fn hour_label(h: usize) -> String { format!("{}{}", if h % 12 == 0 { 12 } else { h % 12 }, if h < 12 { "am" } else { "pm" }) }
pub fn duration(ms: f64) -> String {
    let m = round(ms / 60_000.0);
    if m < 1.0 { return format!("{} s", round(ms / 1000.0)); }
    if m < 60.0 { return format!("{m} min"); }
    let (h, r) = ((m / 60.0).floor(), m % 60.0);
    if h < 48.0 { if r > 0.0 { format!("{h} h {r} min") } else { format!("{h} h") } } else { format!("{} days", round(h / 24.0 * 10.0) / 10.0) }
}
