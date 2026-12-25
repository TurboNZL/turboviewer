fn main() { std::process::exit(tv_helper::serve::main(&std::env::args().skip(1).collect::<Vec<_>>())) }
