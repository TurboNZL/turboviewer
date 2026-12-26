//! A screen as data. The core says which parts a screen has, every label, and what each part does when it is used; a painter (Compose on the phone, the web page
//! on the computer) draws each kind of part once and sends back what the person did. Nothing here knows an app or a platform. See README.md.
use serde::Serialize;
use serde_json::Value;
use strum::VariantNames;

fn is_false(b: &bool) -> bool { !*b }

#[derive(Clone, Debug, Default, Serialize)]
pub struct Screen {
    pub title: String,
    /// The places within the screen; using one sends `go` with its id.
    #[serde(skip_serializing_if = "Vec::is_empty")] pub tabs: Vec<Choice>,
    pub tab: String,
    #[serde(skip_serializing_if = "Option::is_none")] pub go: Option<Act>,
    /// Small keys beside the title.
    #[serde(skip_serializing_if = "Vec::is_empty")] pub tools: Vec<MenuItem>,
    /// Under the tabs, on every tab.
    #[serde(skip_serializing_if = "Vec::is_empty")] pub top: Vec<Part>,
    pub sections: Vec<Section>,
    /// Sent when the person comes to the end: there is more.
    #[serde(skip_serializing_if = "Option::is_none")] pub more: Option<Act>,
    #[serde(skip_serializing_if = "Option::is_none")] pub sheet: Option<Sheet>,
    /// A question that is open now, whatever the person was doing.
    #[serde(skip_serializing_if = "Option::is_none")] pub asking: Option<Asking>,
}
/// A card with a title. `bare`: no card, and each part is a line of the page by itself (long lists). `wide`: over the whole width where cards stand side by side.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Section { pub id: String, pub title: String, pub parts: Vec<Part>, #[serde(skip_serializing_if = "is_false")] pub bare: bool, #[serde(skip_serializing_if = "is_false")] pub wide: bool }
/// Slides up over the screen; `close` is sent when the person puts it away.
#[derive(Clone, Debug, Serialize)]
pub struct Sheet { pub title: String, #[serde(skip_serializing_if = "Option::is_none")] pub button: Option<Button>, pub parts: Vec<Part>, pub close: Act }
#[derive(Clone, Debug, Serialize)]
pub struct Link { pub title: String, pub note: String, pub icon: Icon, pub act: Act }
#[derive(Clone, Debug, Serialize)]
pub struct Tile { pub title: String, pub note: String, pub picture: Picture, #[serde(skip_serializing_if = "Option::is_none")] pub act: Option<Act> }
#[derive(Clone, Debug, Serialize)]
pub struct Number { pub big: String, pub small: String }
/// `said`: what a touch on it tells.
#[derive(Clone, Debug, Serialize)]
pub struct Bar { pub label: String, pub said: String, pub value: f64, /** the height of the line over it; none where it was not measured */ #[serde(skip_serializing_if = "Option::is_none")] pub line: Option<f64> }
/// What a height means: its name and what the highest one stands for.
#[derive(Clone, Debug, Serialize)]
pub struct Scale { pub name: String, pub most: String }
#[derive(Clone, Debug, Default, Serialize)]
pub struct Picture { pub url: String, /** what stands in for a picture that is not there */ pub name: String, #[serde(skip_serializing_if = "is_false")] pub round: bool }

/// What using a part does. The painter sends `{act, of, value, fields}`: `of` as it stands here, `value` what the part gives (a switch: true or false, a choice:
/// the id, a slider: the number, a field: its text), `fields` the text of every field on the screen by id.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Act {
    pub act: String,
    #[serde(skip_serializing_if = "Value::is_null")] pub of: Value,
    /// Asked first; the action goes only after a yes.
    #[serde(skip_serializing_if = "Option::is_none")] pub ask: Option<Ask>,
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct Ask {
    pub title: String,
    #[serde(skip_serializing_if = "String::is_empty")] pub text: String,
    pub yes: String,
    pub no: String,
    #[serde(skip_serializing_if = "is_false")] pub bad: bool,
    #[serde(skip_serializing_if = "Option::is_none")] pub icon: Option<Icon>,
    /// Something to type; yes works only once there is text, which goes along in `fields`.
    #[serde(skip_serializing_if = "Option::is_none")] pub field: Option<Input>,
}
#[derive(Clone, Debug, Serialize)]
pub struct Asking { pub ask: Ask, pub yes: Act, pub no: Act }
#[derive(Clone, Debug, Default, Serialize)]
pub struct Input { pub id: String, pub label: String, pub text: String, #[serde(skip_serializing_if = "is_false")] pub secret: bool }

#[derive(Clone, Debug, Default, Serialize)]
pub struct Choice { pub id: String, pub label: String }
/// A round sample of a colour; with `inner`, half of it is a second colour.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Swatch { pub id: String, pub label: String, pub colour: String, #[serde(skip_serializing_if = "String::is_empty")] pub inner: String }
#[derive(Clone, Debug, Serialize)]
pub struct Button { pub label: String, pub tone: Tone, #[serde(skip_serializing_if = "is_false")] pub wide: bool, pub enabled: bool, pub act: Act }
#[derive(Clone, Debug, Serialize)]
pub struct MenuItem { pub label: String, pub act: Act, #[serde(skip_serializing_if = "Option::is_none")] pub icon: Option<Icon>, #[serde(skip_serializing_if = "is_false")] pub on: bool, #[serde(skip_serializing_if = "is_false")] pub bad: bool, /** a line above it */ #[serde(skip_serializing_if = "is_false")] pub group: bool }

macro_rules! names { ($($(#[$m:meta])* $n:ident { $($v:ident),* $(,)? })*) => { $($(#[$m])* #[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, VariantNames)] #[serde(rename_all = "camelCase")] #[strum(serialize_all = "camelCase")] pub enum $n { $($v),* })* } }
names! {
    /// How words or a button look: `Strong` is the one thing to do here, `Figure` the number a card is about, `Bad` an error or something that cannot be undone.
    Tone { Plain, Quiet, Title, Big, Figure, Strong, Bad }
    /// How a few choices stand: beside each other on as many lines as it takes, in one line that scrolls sideways, two and two with a tick, or joined in one pill.
    Spread { Chips, Line, Tiles, Pill }
    Lettering { Default, Smallcaps, Mono }
    Edge { None, Shadow, Outline }
    /// Lucide's names.
    Icon { ChartColumn, Clock, EyeOff, Filter, Heart, History, Link2, ListVideo, Plus, Rss, Shield, Trash2, Tv, UserRound }
}

#[derive(Clone, Debug, Serialize, VariantNames)]
#[serde(tag = "part", rename_all = "camelCase")]
#[strum(serialize_all = "camelCase")]
pub enum Part {
    Text { text: String, tone: Tone },
    Switch { label: String, on: bool, act: Act },
    /// One of a few.
    /// `beside`: a key in the same line that belongs with them.
    Choices { options: Vec<Choice>, on: String, act: Act, set: Spread, #[serde(skip_serializing_if = "Option::is_none")] beside: Option<Button> },
    Swatches { options: Vec<Swatch>, on: String, act: Act },
    /// Sends its number when it is let go.
    Slider { label: String, value: f64, min: f64, max: f64, act: Act },
    /// A number between a "less" and a "more"; a side with no action is at its end.
    Stepper { text: String, #[serde(skip_serializing_if = "Option::is_none")] less: Option<Act>, #[serde(skip_serializing_if = "Option::is_none")] more: Option<Act> },
    Buttons { buttons: Vec<Button> },
    /// Something to type. With `save`, a button by that name shows while the text differs from `text`; `live` is sent with every change.
    Field { field: Input, #[serde(skip_serializing_if = "Option::is_none")] save: Option<Button>, #[serde(skip_serializing_if = "Option::is_none")] live: Option<Act> },
    /// One line of a list, with a menu and buttons of its own.
    Row { title: String, note: String, #[serde(skip_serializing_if = "Vec::is_empty")] buttons: Vec<Button>, #[serde(skip_serializing_if = "Vec::is_empty")] menu: Vec<MenuItem> },
    /// Something is being done.
    Busy { text: String },
    /// A square code for a camera.
    Code { text: String, label: String },
    /// Figures side by side; `tiles`: each on a card of its own.
    Numbers { numbers: Vec<Number>, #[serde(skip_serializing_if = "is_false")] tiles: bool },
    /// Bars over time; `most` is the one told until another is touched.
    /// With a line over them, `scales` says what the bars and the line are, each with a scale of its own.
    Bars { bars: Vec<Bar>, most: usize, #[serde(skip_serializing_if = "Vec::is_empty")] scales: Vec<Scale> },
    /// A table of strengths, 0 to 1, with what a touch on each tells; `most` is (row, column). `columns` stand at equal distances.
    Heat { rows: Vec<String>, columns: Vec<String>, cells: Vec<Vec<f64>>, said: Vec<Vec<String>>, most: (usize, usize) },
    /// A name, a note and a line filled for `share` (0 to 1).
    Meter { label: String, note: String, share: f64 },
    /// Something watched or someone followed, with its picture: a line of a list.
    Media { title: String, note: String, #[serde(skip_serializing_if = "String::is_empty")] rank: String, #[serde(skip_serializing_if = "Option::is_none")] picture: Option<Picture>, #[serde(skip_serializing_if = "Option::is_none")] share: Option<f64>, #[serde(skip_serializing_if = "Option::is_none")] act: Option<Act>, #[serde(skip_serializing_if = "Vec::is_empty")] menu: Vec<MenuItem> },
    /// Places to go, as a table of cards.
    Links { links: Vec<Link> },
    /// Things with their pictures in one line that scrolls sideways.
    Shelf { items: Vec<Tile> },
    /// The look being worn, in small: a search field with a key, a title, a few lines with a word beside them, and a menu.
    LookSample { search: String, button: String, title: String, lines: Vec<(String, String)>, menu: Vec<String> },
    /// Words over a picture, as captions are drawn: `size` in per cent of the usual, `strength` of the background from 0 to 100.
    TextSample { text: String, size: f64, font: Lettering, edge: Edge, colour: String, back: String, strength: f64 },
    /// Something the platform has a whole part of its own for, by its name (the engine's look picker on a web page); it draws itself.
    Own { name: String },
    /// There is nothing here, and why.
    Blank { icon: Icon, text: String },
}

// ---------- short ways to write them ----------
pub fn act(name: &str) -> Act { Act { act: name.into(), ..Act::default() } }
impl Act {
    pub fn of(mut self, v: Value) -> Act { self.of = v; self }
    pub fn after(mut self, a: Ask) -> Act { self.ask = Some(a); self }
}
pub fn button(label: &str, a: Act) -> Button { Button { label: label.into(), tone: Tone::Plain, wide: false, enabled: true, act: a } }
impl Button {
    pub fn tone(mut self, t: Tone) -> Button { self.tone = t; self }
    pub fn wide(mut self) -> Button { self.wide = true; self }
    pub fn when(mut self, on: bool) -> Button { self.enabled = on; self }
    pub fn part(self) -> Part { Part::Buttons { buttons: vec![self] } }
}
pub fn item(label: impl Into<String>, a: Act) -> MenuItem { MenuItem { label: label.into(), act: a, icon: None, on: false, bad: false, group: false } }
pub fn quiet(text: impl Into<String>) -> Part { Part::Text { text: text.into(), tone: Tone::Quiet } }
/// A place the platform fills with a part of its own.
pub fn own(name: &str) -> Part { Part::Own { name: name.into() } }
pub fn text(tone: Tone, text: impl Into<String>) -> Part { Part::Text { text: text.into(), tone } }
pub fn switch(label: &str, on: bool, a: Act) -> Part { Part::Switch { label: label.into(), on, act: a } }
pub fn choices(all: &[(&str, &str)], on: &str, a: Act) -> Part { Part::Choices { options: all.iter().map(|(i, l)| Choice { id: (*i).into(), label: (*l).into() }).collect(), on: on.into(), act: a, set: Spread::Chips, beside: None } }
pub fn section(id: &str, title: &str, parts: Vec<Part>) -> Section { Section { id: id.into(), title: title.into(), parts, ..Section::default() } }
impl Section { pub fn bare(mut self) -> Section { self.bare = true; self } pub fn wide(mut self) -> Section { self.wide = true; self } }
/// The place of the highest number.
pub fn highest(v: impl IntoIterator<Item = f64>) -> usize { v.into_iter().enumerate().fold((0, f64::MIN), |b, (i, x)| if x > b.1 { (i, x) } else { b }).0 }
pub fn bars(all: Vec<Bar>) -> Part { let most = highest(all.iter().map(|b| b.value)); Part::Bars { bars: all, most, scales: vec![] } }

/// A Kotlin enum of the names, for a painter whose `when` then has to know every one of them, or it does not compile.
pub fn kotlin(name: &str, names: &[&str]) -> String { format!("enum class {name} {{ {} }}\n", names.join(", ")) }
