//! The app's own icons (native/screens.json) from the drawings the phone uses, and a made-up history.
use std::{env, fs, path::Path};

fn main() {
    let res = Path::new("../../native/android/app/src/main/res/drawable");
    let list: serde_json::Value = serde_json::from_str(&fs::read_to_string("../screens.json").unwrap()).unwrap();
    let mut out = String::from("pub fn app_icon(name: &str) -> Option<&'static str> {\n    Some(match name {\n");
    for n in list["icons"].as_array().unwrap() {
        let n = n.as_str().unwrap();
        let mut snake = String::new();
        for c in n.chars() { if (c.is_uppercase() || c.is_ascii_digit()) && !snake.is_empty() { snake.push('_'); } snake.extend(c.to_lowercase()); }
        let name = format!("ic_l_{snake}.xml");
        let mut file = res.join(&name);
        if !file.exists() {
            file = Path::new("../icons").join(&name);
        }
        println!("cargo:rerun-if-changed={}", file.display());
        let Ok(xml) = fs::read_to_string(&file) else { continue }; // the kit has its own for it
        let paths: Vec<&str> = xml.split("android:pathData=\"").skip(1).map(|p| p.split('"').next().unwrap()).collect();
        let name = n.char_indices().map(|(i, c)| if i == 0 { c.to_ascii_lowercase() } else { c }).collect::<String>();
        out += &format!("        {name:?} => {:?},\n", paths.join("|"));
    }
    out += "        _ => return None,\n    })\n}\n";
    fs::write(Path::new(&env::var("OUT_DIR").unwrap()).join("icons.rs"), out).unwrap();
}
