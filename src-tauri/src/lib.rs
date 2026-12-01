//! Multiscreen Player — backend Tauri.
//!
//! - `screens`: janelas Público e Retorno (monitores, ecrã inteiro)
//! - `tools`: instalar/atualizar yt-dlp, ffmpeg e deno
//! - `download`: downloads com o yt-dlp, com progresso por eventos
//! - `files`: estado da app em JSON e utilitários de ficheiros
//! - `power`: impedir que o PC adormeça
//!
//! Atualizações: plugin `updater` (lê o latest.json das Releases do GitHub) e
//! `process` (reiniciar depois de instalar). A lógica está em `src/updater.ts`.

mod download;
mod files;
mod power;
mod screens;
mod tools;

use std::sync::Arc;
use tauri::{Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(Arc::new(download::Downloads::default()))
        .invoke_handler(tauri::generate_handler![
            files::load_state,
            files::save_state,
            files::state_file_path,
            files::default_download_dir,
            files::files_exist,
            files::reveal_path,
            tools::tools_status,
            tools::install_tools,
            tools::update_ytdlp,
            download::start_download,
            download::cancel_download,
            screens::list_monitors,
            screens::place_screen,
            screens::hide_screen,
            screens::set_screen_fullscreen,
            screens::screen_state,
            screens::focus_main,
            power::keep_awake,
        ])
        .on_window_event(|window, event| match (window.label(), event) {
            // Os ecrãs nunca fecham sozinhos (Alt+F4 por engano): só escondem.
            ("audience" | "stage", WindowEvent::CloseRequested { api, .. }) => {
                api.prevent_close();
                let _ = window.hide();
            }
            // Fechar o Controlo termina a app (e os ecrãs e downloads com ela).
            ("main", WindowEvent::Destroyed) => {
                power::release();
                let app = window.app_handle();
                if let Some(d) = app.try_state::<Arc<download::Downloads>>() {
                    download::cancel_all(&d);
                }
                app.exit(0);
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("erro ao arrancar o Multiscreen Player");
}
