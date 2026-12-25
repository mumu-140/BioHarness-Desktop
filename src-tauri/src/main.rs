//! Desktop entrypoint. All logic lives in the library so it is testable.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    bioharness_desktop_lib::run();
}
