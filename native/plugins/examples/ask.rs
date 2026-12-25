//! ask <plugin.js>                      what the plugin says about itself
//! ask <plugin.js> <what> '<json>'      ask it something, over the real network
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let mut p = match turbo_plugins::Plugin::load(&std::fs::read_to_string(&a[0]).expect("the file")) { Ok(p) => p, Err(e) => { eprintln!("{e}"); std::process::exit(1) } };
    if a.len() < 3 { println!("{}", serde_json::to_string_pretty(&p.manifest).unwrap()); return }
    match p.call(&a[1], &serde_json::from_str(&a[2]).expect("json"), &serde_json::json!({ "name": "ask" }), &mut turbo_plugins::Net::new("TurboSuite")) {
        Ok(v) => println!("{}", serde_json::to_string_pretty(&v).unwrap()), Err(e) => { eprintln!("{e}"); std::process::exit(1) }
    }
}
