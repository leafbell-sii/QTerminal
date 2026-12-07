#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Err(err) = qterminal_lib::run() {
        eprintln!("QTerminal exited with error: {err}");
        std::process::exit(1);
    }
}
