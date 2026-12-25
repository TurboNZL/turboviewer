//! Asks the core from a terminal: one `name<TAB>arguments` per line in, one answer per line out.
use std::io::{BufRead, Write};
fn main() { let mut c = tv_core::Core::default(); for l in std::io::stdin().lock().lines() { let l = l.unwrap(); let (n, a) = l.split_once('\t').unwrap_or((&l, "")); println!("{}", c.call(n, a)); std::io::stdout().flush().unwrap(); } }
