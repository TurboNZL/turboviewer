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
    pub sections: Vec<Section>,
    /// A question that is open now, whatever the person was doing.
    #[serde(skip_serializing_if = "Option::is_none")] pub asking: Option<Asking>,
}
#[derive(Clone, Debug, Serialize)]
pub struct Section { pub id: String, pub title: String, pub parts: Vec<Part> }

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
/// A round sample of a colour; with `inner`, a dot of a second colour in it.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Swatch { pub id: String, pub label: String, pub colour: String, #[serde(skip_serializing_if = "String::is_empty")] pub inner: String }
#[derive(Clone, Debug, Serialize)]
pub struct Button { pub label: String, pub tone: Tone, #[serde(skip_serializing_if = "is_false")] pub wide: bool, pub enabled: bool, pub act: Act }
#[derive(Clone, Debug, Serialize)]
pub struct MenuItem { pub label: String, pub act: Act, #[serde(skip_serializing_if = "Option::is_none")] pub icon: Option<Icon>, #[serde(skip_serializing_if = "is_false")] pub on: bool, #[serde(skip_serializing_if = "is_false")] pub bad: bool, /** a line above it */ #[serde(skip_serializing_if = "is_false")] pub group: bool }

macro_rules! names { ($($(#[$m:meta])* $n:ident { $($v:ident),* $(,)? })*) => { $($(#[$m])* #[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, VariantNames)] #[serde(rename_all = "camelCase")] #[strum(serialize_all = "camelCase")] pub enum $n { $($v),* })* } }
names! {
    /// How words or a button look: `Strong` is the one thing to do here, `Bad` an error or something that cannot be undone.
    Tone { Plain, Quiet, Title, Big, Strong, Bad }
    /// Lucide's names.
    Icon { EyeOff, Link2, Plus, Shield, Trash2, UserRound }
}

#[derive(Clone, Debug, Serialize, VariantNames)]
#[serde(tag = "part", rename_all = "camelCase")]
#[strum(serialize_all = "camelCase")]
pub enum Part {
    Text { text: String, tone: Tone },
    Switch { label: String, on: bool, act: Act },
    /// One of a few.
    Choices { options: Vec<Choice>, on: String, act: Act },
    Swatches { options: Vec<Swatch>, on: String, act: Act },
    /// Sends its number when it is let go.
    Slider { label: String, value: f64, min: f64, max: f64, act: Act },
    /// A number between a "less" and a "more"; a side with no action is at its end.
    Stepper { text: String, #[serde(skip_serializing_if = "Option::is_none")] less: Option<Act>, #[serde(skip_serializing_if = "Option::is_none")] more: Option<Act> },
    Buttons { buttons: Vec<Button> },
    /// Something to type. With `save`, a button by that name shows while the text differs from `text`.
    Field { field: Input, #[serde(skip_serializing_if = "Option::is_none")] save: Option<Button> },
    /// One line of a list, with a menu and buttons of its own.
    Row { title: String, note: String, #[serde(skip_serializing_if = "Vec::is_empty")] buttons: Vec<Button>, #[serde(skip_serializing_if = "Vec::is_empty")] menu: Vec<MenuItem> },
    /// Something is being done.
    Busy { text: String },
    /// A square code for a camera.
    Code { text: String, label: String },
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
pub fn text(tone: Tone, text: impl Into<String>) -> Part { Part::Text { text: text.into(), tone } }
pub fn switch(label: &str, on: bool, a: Act) -> Part { Part::Switch { label: label.into(), on, act: a } }
pub fn choices(all: &[(&str, &str)], on: &str, a: Act) -> Part { Part::Choices { options: all.iter().map(|(i, l)| Choice { id: (*i).into(), label: (*l).into() }).collect(), on: on.into(), act: a } }
pub fn section(id: &str, title: &str, parts: Vec<Part>) -> Section { Section { id: id.into(), title: title.into(), parts } }

/// A Kotlin enum of the names, for a painter whose `when` then has to know every one of them, or it does not compile.
pub fn kotlin(name: &str, names: &[&str]) -> String { format!("enum class {name} {{ {} }}\n", names.join(", ")) }
