//! What the stats and the history list are narrowed by (src/core/filter.ts, accounts.ts).
use crate::{model::*, stats::{select, Range}};
use serde::{Deserialize, Serialize};

pub const NO_ACCOUNT: &str = "~none";
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Filter { pub range: String, pub from: String, pub to: String, pub min_ms: N, pub kind: String, pub platform: String, pub source: String, pub day_part: String, pub days: String, pub account: String, pub text: String }
impl Default for Filter {
    fn default() -> Self { let s = |x: &str| x.to_string(); Filter { range: s("all"), from: s(""), to: s(""), min_ms: N(30_000.0), kind: s("all"), platform: s("youtube"), source: s("all"), day_part: s("any"), days: s("all"), account: s("all"), text: s("") } }
}

fn day_of(s: &str) -> Option<Day> { let p: Vec<&str> = s.split('-').collect(); if s.len() != 10 || p.len() != 3 { return None; } Some(from_civil(p[0].parse().ok()?, p[1].parse().ok()?, p[2].parse().ok()?)) }

impl Filter {
    /// A word this code does not know would quietly match nothing, so it is refused.
    pub fn check(&self) -> Result<(), String> {
        for (name, now, all) in [("range", &self.range, &["all", "4w", "6m", "1y", "ytd", "custom"][..]), ("kind", &self.kind, &["all", "video", "short", "live", "unchecked", "gone"]), ("platform", &self.platform, &["all", "youtube", "twitch"]), ("dayPart", &self.day_part, &["any", "morning", "afternoon", "evening", "night"]), ("days", &self.days, &["all", "weekdays", "weekends"])] {
            if !all.contains(&now.as_str()) { return Err(format!("The filter has no {name} \"{now}\"")); }
        }
        Ok(())
    }
    pub fn range(&self, now: f64, tz: &Tz) -> Range {
        let back = |d: f64| Range { from: Some(now - d * DAY), to: None };
        match self.range.as_str() {
            "4w" => back(28.0), "6m" => back(183.0), "1y" => back(365.0),
            "ytd" => Range { from: Some(tz.start(from_civil(civil(tz.day(now)).0, 1, 1))), to: None },
            "custom" => Range { from: day_of(&self.from).map(|d| tz.start(d)), to: day_of(&self.to).map(|d| tz.start(d) + DAY) },
            _ => Range::default(),
        }
    }
    pub fn active(&self) -> usize {
        [self.kind != "all", self.platform != "youtube", self.source != "all", self.day_part != "any", self.days != "all", self.account != "all", !self.text.trim().is_empty()].iter().filter(|x| **x).count()
    }
    /// Every filter but the range and the shortest watch.
    pub fn apply<'a>(&self, all: &[&'a Watch], tz: &Tz) -> Vec<&'a Watch> {
        let needle = self.text.trim().to_lowercase();
        all.iter().copied().filter(|w| {
            if self.kind != "all" && w.known_kind() != self.kind { return false; }
            if self.platform != "all" && w.platform.as_deref().unwrap_or("youtube") != self.platform { return false; }
            if self.source != "all" && w.source != self.source { return false; }
            let acc = w.account.as_deref().unwrap_or("");
            if self.account != "all" && !(if self.account == NO_ACCOUNT { acc.is_empty() } else { acc == self.account }) { return false; }
            if self.day_part != "any" || self.days != "all" {
                let (d, h) = tz.local(w.ts.0); let part = match h { 5..=11 => "morning", 12..=16 => "afternoon", 17..=21 => "evening", _ => "night" };
                if self.day_part != "any" && part != self.day_part { return false; }
                let weekend = matches!(weekday(d), 0 | 6);
                if (self.days == "weekends" && !weekend) || (self.days == "weekdays" && weekend) { return false; }
            }
            needle.is_empty() || format!("{} {}", w.title, w.channel).to_lowercase().contains(&needle)
        }).collect()
    }
    pub fn all<'a>(&self, all: &[&'a Watch], now: f64, tz: &Tz) -> Vec<&'a Watch> { select(&self.apply(all, tz), self.range(now, tz), self.min_ms.0) }
}
