//! Small decisions that need nothing but what they are asked with: no history, so the screen's thread may ask without waiting for anyone (`rule.*`).
use serde_json::{json, Value};

/// Where a video goes when the Shorts that covered it are left, and whether it plays on. `was`: "page", "corner" or "none"; `back`: by going back, not by
/// opening something else. It carries on only if it was playing: one the person had paused stays paused.
pub fn after_shorts(was: &str, playing: bool, back: bool) -> (&'static str, bool) {
    let at = match was { "page" if back => "page", "page" | "corner" => "corner", _ => "none" };
    (at, playing && at != "none")
}

/// What YouTube's answer to /shorts/<id> says: a Short has that page, anything else is sent on to /watch. Any other answer (asked to slow down, to agree to
/// something, to prove one is a person) says nothing about the video, and is a reason to stop asking.
pub fn short_answer(code: u64, sent_to: &str) -> Option<bool> {
    match code { 200 => Some(true), 301..=308 if sent_to.contains("/watch?") && !sent_to.contains("consent.") && !sent_to.contains("/sorry") => Some(false), _ => None }
}

pub fn call(name: &str, args: &str) -> String {
    let a: Value = serde_json::from_str(args).unwrap_or_default(); let word = |k: &str| a[k].as_str().unwrap_or("");
    match name {
        "rule.afterShorts" => { let (at, play) = after_shorts(word("was"), a["playing"] == true, a["back"] == true); json!({ "at": at, "play": play }) }
        "rule.shortAnswer" => json!({ "short": short_answer(a["code"].as_u64().unwrap_or(0), word("to")) }),
        _ => json!({ "error": format!("the core has no \"{name}\"") }),
    }.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_video_carries_on_after_shorts() {
        assert_eq!(after_shorts("page", true, true), ("page", true)); assert_eq!(after_shorts("page", true, false), ("corner", true));
        assert_eq!(after_shorts("corner", true, true), ("corner", true)); assert_eq!(after_shorts("corner", false, true), ("corner", false));
        assert_eq!(after_shorts("none", true, true), ("none", false));
        assert_eq!(call("rule.afterShorts", r#"{"was":"page","playing":true,"back":true}"#), r#"{"at":"page","play":true}"#);
    }
    #[test]
    fn only_a_clear_answer_counts() {
        assert_eq!(short_answer(200, ""), Some(true)); assert_eq!(short_answer(303, "https://www.youtube.com/watch?v=aqz-KE-bpKQ"), Some(false));
        for (code, to) in [(302, "https://www.google.com/sorry/index?continue=https://www.youtube.com/watch?v=a"), (302, "https://consent.youtube.com/m?continue=/watch?v=a"), (429, ""), (303, "/"), (0, "")] { assert_eq!(short_answer(code, to), None, "{code} {to}"); }
    }
}
