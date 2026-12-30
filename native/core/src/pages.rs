//! Home, the video page and Shorts: YouTube's lists and pages as the host got them from the site, described as screens. The player is the host's own part.
use crate::screens::*;
use serde::Deserialize;
use serde_json::{json, Value};
use turbo_screens::*;

/// Which way the Shorts' comments are.
#[derive(Default)]
pub struct State { comments: bool }

/// A video, Short or playlist in one of YouTube's lists, as the page scripts hand it over.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Card { id: String, kind: String, title: String, channel: String, channel_id: String, length: String, views: String, age: String, thumb: String, avatar: String }
/// The video or Short that is on.
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct About { id: String, title: String, channel: String, channel_id: String, avatar: String, views: String, likes: String, date: String, desc: String, liked: bool, disliked: bool, sub: Option<bool> }
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Comment { author: String, text: String, likes: String, when: String, avatar: String, replies: String, pinned: bool, hearted: bool, creator: bool, cid: String, liked: bool }

/// How many videos stand before the row of Shorts.
const FIRST: usize = 8;

/// A page script says null where it found nothing: that leaves the field empty and keeps the rest.
fn clean(v: &Value) -> Value { match v { Value::Object(o) => Value::Object(o.iter().filter(|(_, x)| !x.is_null()).map(|(k, x)| (k.clone(), clean(x))).collect()), Value::Array(l) => Value::Array(l.iter().map(clean).collect()), x => x.clone() } }
fn read<T: serde::de::DeserializeOwned + Default>(v: &Value) -> T { serde_json::from_value(clean(v)).unwrap_or_default() }
impl Card {
    fn path(&self) -> String { match self.kind.as_str() { "short" => format!("/shorts/{}", self.id), "playlist" => format!("/playlist?list={}", self.id), _ => format!("/watch?v={}", self.id) } }
    fn facts(&self) -> String { [&self.views, &self.age].iter().filter(|x| !x.is_empty() && x.as_str() != "0").map(|x| x.as_str()).collect::<Vec<_>>().join(" · ") }
    fn picture(&self) -> Picture { Picture { url: or(&self.thumb, &thumb(&self.id)).into(), shape: Cut::Wide, ..Picture::default() } }
}

fn tube(what: &str, id: &str) -> Act { act("tube").of(json!({ "what": what, "id": id })) }
fn face(url: &str, name: &str) -> Picture { Picture { url: url.into(), name: name.into(), round: true, ..Picture::default() } }
fn channel_act(id: &str, name: &str, pic: &str) -> Act { act("channel").of(json!({ "path": format!("/channel/{id}"), "name": name, "pic": pic })) }
/// Nothing for a channel that cannot be opened.
fn by(id: &str, name: &str, pic: &str) -> Option<By> { (!id.is_empty()).then(|| By { picture: face(pic, name), label: name.into(), act: channel_act(id, name, pic) }) }

fn menu(c: &Card) -> Vec<MenuItem> {
    let mut m = vec![item("Add to queue", tube("queue", &c.id)).icon(Icon::ListPlus), item("Share", tube("share", &c.id)).icon(Icon::Share2), item("Not interested", tube("hide", &c.id)).icon(Icon::EyeOff).apart()];
    if !c.channel.is_empty() { m.push(item("Hide this channel", tube("hideChannel", &c.id)).icon(Icon::Ban)); }
    m
}
fn tile(c: &Card) -> Tile {
    let note = [c.channel.as_str(), &c.facts()].iter().filter(|x| !x.is_empty()).copied().collect::<Vec<_>>().join("\n");
    Tile { id: c.id.clone(), title: c.title.clone(), note, picture: c.picture(), badge: c.length.clone(), by: by(&c.channel_id, &c.channel, &c.avatar), act: Some(act("play").of(c.path())), menu: menu(c), ..Tile::default() }
}
fn short_tile(c: &Card) -> Tile { Tile { by: None, badge: String::new(), note: c.views.clone(), picture: Picture { shape: Cut::Tall, ..c.picture() }, ..tile(c) } }
fn row(c: &Card) -> Part {
    Line { id: c.id.clone(), picture: Some(c.picture()), title: c.title.clone(), note: [c.channel.clone(), c.facts(), c.length.clone()].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" · "), long: true, act: Some(act("play").of(c.path())), menu: menu(c), ..Line::default() }.into()
}
fn grid(id: &str, title: &str, l: &[&Card]) -> Section { section(id, title, Set::Grid, l.iter().map(|c| tile(c).into()).collect()) }
fn shelf(l: &[&Card]) -> Section { section("shorts", "Shorts", Set::Bare, vec![Part::Shelf { items: l.iter().map(|c| short_tile(c)).collect() }]) }

/// Home: videos in a grid, the Shorts in their row after the first few. `a.feed`: the cards; `a.busy`: more are on their way.
pub fn home(a: &Value) -> Screen {
    let all: Vec<Card> = list(&clean(&a["feed"]));
    let (shorts, videos): (Vec<&Card>, Vec<&Card>) = all.iter().partition(|c| c.kind == "short");
    let mut out = vec![];
    if all.is_empty() {
        let part = if a["busy"] == true { Part::Busy { text: "Loading".into() } } else { Part::Blank { icon: Icon::House, text: "Nothing to show yet.".into() } };
        out.push(section("none", "", Set::Bare, vec![part]));
    }
    let first = videos.len().min(FIRST);
    if first > 0 { out.push(grid("first", "", &videos[..first])); }
    if !shorts.is_empty() { out.push(shelf(&shorts)); }
    if videos.len() > first { out.push(grid("rest", if shorts.is_empty() { "" } else { "More videos" }, &videos[first..])); }
    Screen { title: "Home".into(), sections: out, more: (!videos.is_empty()).then(|| act("more")), ..Screen::default() }
}

/// The like, dislike, comments and share keys under a video or beside a Short.
fn deeds(a: &About, comments: Option<&str>) -> Part {
    let mut l = vec![
        button(or(&a.likes, "Like"), tube("like", &a.id)).icon(Icon::ThumbsUp).tone(if a.liked { Tone::Strong } else { Tone::Plain }),
        button("Dislike", tube("dislike", &a.id)).icon(Icon::ThumbsDown).tone(if a.disliked { Tone::Strong } else { Tone::Plain }),
    ];
    if let Some(n) = comments { l.push(button(if n.is_empty() { "Comments".into() } else { format!("Comments {n}") }, act("comments")).icon(Icon::MessageCircle)); }
    l.push(button("Share", tube("share", &a.id)).icon(Icon::Share2));
    Part::Buttons { buttons: l }
}
fn channel_line(a: &About) -> Part {
    let buttons = match a.sub { Some(true) => vec![button("Subscribed", tube("subscribe", &a.channel_id))], Some(false) => vec![button("Subscribe", tube("subscribe", &a.channel_id)).strong()], None => vec![] };
    Line { id: "channel".into(), picture: Some(face(&a.avatar, &a.channel)), title: a.channel.clone(), act: (!a.channel_id.is_empty()).then(|| channel_act(&a.channel_id, &a.channel, &a.avatar)), buttons, ..Line::default() }.into()
}

/// Running text with its links and times to press.
fn spans(text: &str) -> Vec<Span> {
    let mut out: Vec<Span> = vec![]; let mut plain = String::new();
    for word in text.split_inclusive(char::is_whitespace) {
        let core = word.trim_end().trim_end_matches(['.', ',', ')', ';']);
        let act = if core.starts_with("https://") || core.starts_with("http://") { Some(act("link").of(core)) } else { seconds(core).map(|s| act("tube").of(json!({ "what": "seek", "id": s.to_string() }))) };
        match act {
            Some(act) => { if !plain.is_empty() { out.push(Span { text: std::mem::take(&mut plain), ..Span::default() }); } out.push(Span { text: core.into(), act: Some(act), ..Span::default() }); plain.push_str(&word[core.len()..]); }
            None => plain.push_str(word),
        }
    }
    if !plain.is_empty() { out.push(Span { text: plain, ..Span::default() }); }
    out
}
/// "4:05" or "1:02:03" in seconds.
fn seconds(s: &str) -> Option<u64> {
    let p: Vec<&str> = s.split(':').collect();
    if !(2..=3).contains(&p.len()) || !p.iter().enumerate().all(|(i, x)| !x.is_empty() && x.len() <= 2 && (i == 0 || x.len() == 2) && x.bytes().all(|b| b.is_ascii_digit())) { return None; }
    Some(p.iter().fold(0, |n, x| n * 60 + x.parse::<u64>().unwrap_or(0)))
}

fn comments(talk: &Value) -> Vec<Part> {
    let l: Vec<Comment> = list(&clean(&talk["items"]));
    let mut out: Vec<Part> = l.into_iter().map(|c| {
        let mut signs = vec![]; if c.hearted { signs.push(Sign { icon: Icon::Heart, label: "Loved by the creator".into(), mark: Mark::Bad, shown: false }); }
        let like = Key { word: if c.likes == "0" { String::new() } else { c.likes.clone() }, ..key(Icon::ThumbsUp, "Like", tube("likeComment", &c.cid)).lit(c.liked) };
        Remark {
            id: if c.cid.is_empty() { format!("{}{}", c.author, c.text) } else { c.cid.clone() }, by: By { picture: face(&c.avatar, &c.author), label: c.author.clone(), act: act("tube").of(json!({ "what": "author", "id": c.author })) }, name: c.author.clone(), strong: c.creator, note: c.when.clone(),
            above: c.pinned.then(|| Sign { icon: Icon::Pin, label: "Pinned".into(), mark: Mark::None, shown: true }), spans: spans(&c.text), keys: vec![like, key(Icon::Reply, "Reply", tube("reply", &c.cid))], signs,
            fold: (!c.replies.is_empty() && c.replies != "0").then(|| Fold { label: if c.replies == "1" { "1 reply".into() } else { format!("{} replies", c.replies) }, open: None, act: tube("replies", &c.cid) }), inset: false, menu: vec![],
        }.into()
    }).collect();
    if out.is_empty() { out.push(if talk["state"] == "off" { quiet("Comments are turned off.") } else if talk["state"] == "done" { quiet("No comments yet.") } else { Part::Busy { text: "Loading".into() } }); }
    else if s(talk, "next") != "" { out.push(button("More comments", act("moreComments")).wide().part()); }
    out
}
fn count(talk: &Value) -> String { s(talk, "count").to_string() }

/// The video page. `a.about`, `a.queue`, `a.related`, `a.talk`; `a.opening`: the card that was pressed, for until the page says.
pub fn watch(a: &Value) -> Screen {
    let opening: Card = read(&a["opening"]); let mut about: About = read(&a["about"]);
    if about.title.is_empty() { about = About { id: opening.id.clone(), title: opening.title.clone(), channel: opening.channel.clone(), channel_id: opening.channel_id.clone(), avatar: opening.avatar.clone(), views: opening.views.clone(), date: opening.age.clone(), ..About::default() }; }
    let mut under = vec![text(Tone::Title, about.title.clone())];
    let facts = [&about.views, &about.date].iter().filter(|x| !x.is_empty()).map(|x| x.as_str()).collect::<Vec<_>>().join(" · ");
    if !facts.is_empty() { under.push(quiet(facts)); }
    if !about.channel.is_empty() { under.push(channel_line(&about)); }
    under.push(deeds(&about, None));
    if !about.desc.is_empty() { under.push(Part::Prose { spans: spans(&about.desc), lines: 3 }); }
    let mut next: Vec<Part> = vec![];
    let queue: Vec<Card> = list(&clean(&a["queue"])); let related: Vec<Card> = list(&clean(&a["related"]));
    let mut out = vec![section("player", "", Set::Bare, vec![own(OwnPart::Video)]), section("about", "", Set::Bare, under)];
    if !queue.is_empty() {
        let mut q = section("queue", "Playing next", Set::Lines, queue.iter().map(|c| { let Part::Line(mut l) = row(c) else { unreachable!() }; l.menu = vec![item("Remove from queue", tube("unqueue", &c.id)).icon(Icon::Trash2)]; Part::Line(l) }).collect());
        q.area = Area::Side; out.push(q);
    }
    let (shorts, videos): (Vec<&Card>, Vec<&Card>) = related.iter().partition(|c| c.kind == "short");
    next.extend(videos.iter().map(|c| row(c)));
    if next.is_empty() { next.push(Part::Busy { text: "Loading".into() }); }
    let mut n = section("next", "Up next", Set::Lines, next); n.area = Area::Side; out.push(n);
    if !shorts.is_empty() { let mut x = shelf(&shorts); x.area = Area::Side; out.push(x); }
    let n = count(&a["talk"]);
    out.push(section("talk", if n.is_empty() { "Comments".into() } else { format!("Comments {n}") }, Set::Bare, comments(&a["talk"])));
    Screen { sections: out, ..Screen::default() }
}

/// One Short at a time: the player, and beside it whose it is and what can be done. `a.about`, `a.talk`, `a.back`: there is one before this.
pub fn shorts(state: &State, a: &Value) -> Screen {
    let about: About = read(&a["about"]);
    let mut beside = vec![];
    if about.id.is_empty() { beside.push(Part::Busy { text: "Loading".into() }); }
    else {
        if !about.channel.is_empty() { beside.push(channel_line(&about)); }
        beside.push(text(Tone::Plain, about.title.clone()));
        beside.push(deeds(&about, Some(&count(&a["talk"]))));
        beside.push(Part::Buttons { buttons: vec![button("Previous", tube("previous", &about.id)).icon(Icon::ChevronUp).when(a["back"] == true), button("Next", tube("next", &about.id)).icon(Icon::ChevronDown)] });
    }
    let mut side = section("short", "", Set::Card, beside); side.area = Area::Side;
    let sheet = state.comments.then(|| { let n = count(&a["talk"]); Sheet { key: format!("comments {}", about.id), title: if n.is_empty() { "Comments".into() } else { format!("Comments {n}") }, button: None, parts: comments(&a["talk"]), foot: vec![], close: act("comments") } });
    Screen { title: "Shorts".into(), sections: vec![section("player", "", Set::Bare, vec![own(OwnPart::Short)]), side], sheet, ..Screen::default() }
}

impl State {
    pub fn act(&mut self, u: &Value) -> Result<Vec<Deed>, String> {
        let of = &u["of"]; let word = |k: &str| s(of, k).to_string();
        Ok(match s(u, "act") {
            "comments" => { self.comments = !self.comments; vec![] }
            "play" => { self.comments = false; vec![Deed::Play { path: of.as_str().unwrap_or("").into() }] }
            "channel" => vec![Deed::Channel { path: word("path"), name: word("name"), pic: word("pic") }],
            "link" => vec![Deed::Play { path: of.as_str().unwrap_or("").into() }],
            "more" => vec![Deed::Tube { what: "more".into(), id: String::new() }],
            "moreComments" => vec![Deed::Tube { what: "moreComments".into(), id: String::new() }],
            "tube" => { let what = word("what"); if what == "next" || what == "previous" { self.comments = false; } vec![Deed::Tube { what, id: word("id") }] }
            x => return Err(format!("This page has no \"{x}\"")),
        })
    }
}
