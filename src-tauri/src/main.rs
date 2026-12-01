// Evita a janela de consola extra no Windows em release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    multiscreen_lib::run()
}
