//! A made-up YouTube for the try-out: what the page scripts would hand over, and what pressing things does to it. Nothing is real and nothing is kept.

use serde_json::{Value, json};
use std::collections::HashSet;

const CHANNELS: [&str; 7] = ["Harbour Workshop", "Ada Bakes", "Night Signal", "Field Notes", "Copper & Pine", "Orbit Club", "Slow Kettle"];
const TOPICS: [&str; 16] = [
    "Restoring a 40-year-old radio", "Sourdough without a scale", "Why the night sky isn't black", "A week in the tide pools", "Building a desk from one board", "How compasses lie to you",
    "Soup for people who hate soup", "Rewiring a lamp safely", "The longest bridge walk", "Ferns, explained badly", "Sharpening with a flat stone", "What a comet smells like",
    "Cooking on one burner", "Mapping a forgotten railway", "Glue that holds wet wood", "Three knots worth knowing",
];
const SHORTS: [&str; 8] = ["One pan, no washing up", "The knot in ten seconds", "Watch this dovetail close", "Comet or plane?", "Crumb check", "Tiny radio, big sound", "Rock pool visitor", "Sawdust slow motion"];

#[derive(Default)]
pub struct Site { pub short: usize, queue: Vec<String>, liked: HashSet<String>, disliked: HashSet<String>, subscribed: HashSet<usize>, hidden: HashSet<String>, comments_liked: HashSet<String>, pages: usize }

fn video(i: usize) -> Value {
    let c = (i * 3 + 1) % CHANNELS.len();
    let part = if i >= TOPICS.len() { format!(", part {}", i / TOPICS.len() + 1) } else { String::new() };
    let views = 3 + (i * 137) % 940;
    json!({ "id": format!("video{i:06}"), "kind": "video", "title": format!("{}{part}", TOPICS[i % TOPICS.len()]), "channel": CHANNELS[c], "channelId": format!("channel{c}"), "length": format!("{}:{:02}", 3 + (i * 7) % 38, (i * 29) % 60),
        "views": if views > 700 { format!("{}.{}M views", views / 700, views % 10) } else { format!("{views}K views") }, "age": format!("{} days ago", 2 + (i * 5) % 27), "thumb": format!("cover:v{i}"), "avatar": format!("cover:c{c}") })
}
fn short(i: usize) -> Value {
    let c = (i * 5 + 2) % CHANNELS.len();
    json!({ "id": format!("short{i:06}"), "kind": "short", "title": SHORTS[i % SHORTS.len()], "channel": CHANNELS[c], "channelId": format!("channel{c}"), "views": format!("{}K views", 12 + i * 41 % 300), "thumb": format!("cover:s{i}"), "avatar": format!("cover:c{c}") })
}
fn number(id: &str) -> usize { id.trim_start_matches(|c: char| c.is_ascii_alphabetic()).parse().unwrap_or(0) }
fn card(id: &str) -> Value { if id.starts_with("short") { short(number(id)) } else { video(number(id)) } }

impl Site {
    fn cards(&self, l: impl Iterator<Item = Value>) -> Vec<Value> { l.filter(|c| !self.hidden.contains(c["id"].as_str().unwrap_or("")) && !self.hidden.contains(c["channelId"].as_str().unwrap_or(""))).collect() }
    fn about(&self, id: &str) -> Value {
        let c = card(id); let i = number(id); let channel = number(c["channelId"].as_str().unwrap_or(""));
        let mut a = c.clone();
        a["date"] = c["age"].clone();
        a["likes"] = json!(format!("{}K", 1 + i * 13 % 80));
        a["liked"] = json!(self.liked.contains(id)); a["disliked"] = json!(self.disliked.contains(id)); a["sub"] = json!(self.subscribed.contains(&channel));
        a["desc"] = json!("Everything used here is listed below, with the order it happens in.\n0:00 Where it starts\n2:15 The part that goes wrong\n7:40 How it ends\nNotes: https://example.com/notes\nThis video is made up for the try-out, and so is its channel.");
        a
    }
    fn talk(&self, id: &str) -> Value {
        let lines = ["I did this at the weekend and it worked first time.", "The bit at 2:15 saved me. Thank you.", "Could you do one on the bigger version?", "My grandfather did it exactly this way.", "Watched it twice, then watched it again with my hands full of glue.", "More of these, please."];
        let who = ["Robin", "Sam", "Alex", "Kit", "Noor", "Jo"];
        let items: Vec<Value> = (0..6).map(|i| { let j = (number(id) + i) % 6; let cid = format!("{id}-{i}");
            json!({ "cid": cid, "author": format!("@{}", who[j].to_lowercase()), "text": lines[j], "likes": (i * 17 % 90 + usize::from(self.comments_liked.contains(&cid))).to_string(), "when": if i == 0 { "1 day ago".to_string() } else { format!("{} days ago", 1 + i) }, "avatar": format!("cover:u{j}"), "replies": if i % 3 == 0 { "4" } else { "" }, "pinned": i == 0, "hearted": i == 1, "creator": i == 3, "liked": self.comments_liked.contains(&cid) }) }).collect();
        json!({ "id": id, "state": "done", "items": items, "count": "128", "next": "" })
    }
    /// What the core is given for one of the site's pages.
    pub fn args(&self, name: &str, id: &str) -> Value {
        match name {
            "home" => { let shorts = self.cards((0..8).map(short)); let videos = self.cards((0..24 + self.pages * 12).map(video)); json!({ "feed": videos.into_iter().chain(shorts).collect::<Vec<_>>() }) }
            "watch" => {
                let n = number(id);
                let related = self.cards((1..15).map(|i| video(n + i)).chain((0..6).map(short)));
                json!({ "opening": card(id), "about": self.about(id), "related": related, "queue": self.queue.iter().map(|q| card(q)).collect::<Vec<_>>(), "talk": self.talk(id) })
            }
            _ => { let id = format!("short{:06}", self.short); json!({ "about": self.about(&id), "talk": self.talk(&id), "back": self.short > 0 }) }
        }
    }
    /// What pressing something on the site does; words for what the try-out cannot do.
    pub fn tube(&mut self, what: &str, id: &str) -> Option<String> {
        let flip = |set: &mut HashSet<String>, id: &str| if !set.remove(id) { set.insert(id.to_string()); };
        match what {
            "like" => { flip(&mut self.liked, id); self.disliked.remove(id); }
            "dislike" => { flip(&mut self.disliked, id); self.liked.remove(id); }
            "subscribe" => { let c = number(id); if !self.subscribed.remove(&c) { self.subscribed.insert(c); } }
            "queue" => { if !self.queue.iter().any(|q| q == id) { self.queue.push(id.into()); } return Some("Added to the queue".into()); }
            "unqueue" => self.queue.retain(|q| q != id),
            "hide" => { self.hidden.insert(id.into()); return Some("You won't see that one again here".into()); }
            "hideChannel" => { let c = card(id)["channelId"].as_str().unwrap_or("").to_string(); self.hidden.insert(c); return Some("That channel is gone from the lists".into()); }
            "next" => self.short += 1,
            "previous" => self.short = self.short.saturating_sub(1),
            "more" => self.pages = (self.pages + 1).min(5),
            "likeComment" => flip(&mut self.comments_liked, id),
            "share" => return Some("In the app this copies the link".into()),
            "seek" => return Some(format!("In the app the video jumps to {}:{:02}", number(id) / 60, number(id) % 60)),
            _ => return Some("Not in this try-out".into()),
        }
        None
    }
}
