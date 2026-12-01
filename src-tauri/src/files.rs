//! Estado da app (lista + definições) num ficheiro JSON e utilitários de ficheiros.
//!
//! O estado fica em `multiscreen.json`: se existir um ao lado do executável usa
//! esse (modo portátil, para levar na pen); senão na pasta de configuração da app.

use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const STATE_FILE: &str = "multiscreen.json";

fn portable_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let p = exe.parent()?.join(STATE_FILE);
    p.is_file().then_some(p)
}

fn state_path(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(p) = portable_path() {
        return Ok(p);
    }
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(STATE_FILE))
}

#[tauri::command]
pub fn load_state(app: AppHandle) -> Result<Option<String>, String> {
    let p = state_path(&app)?;
    if !p.is_file() {
        return Ok(None);
    }
    std::fs::read_to_string(&p).map(Some).map_err(|e| e.to_string())
}

/// Grava de forma atómica (ficheiro temporário + rename), para um corte de
/// energia nunca deixar o JSON a meio.
#[tauri::command]
pub fn save_state(app: AppHandle, json: String) -> Result<(), String> {
    let p = state_path(&app)?;
    let tmp = p.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &p).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn state_file_path(app: AppHandle) -> Result<String, String> {
    Ok(state_path(&app)?.to_string_lossy().into_owned())
}

/// Pasta por defeito para os downloads: `Vídeos\Multiscreen Player`.
#[tauri::command]
pub fn default_download_dir(app: AppHandle) -> Result<String, String> {
    let base = app
        .path()
        .video_dir()
        .or_else(|_| app.path().download_dir())
        .map_err(|e| e.to_string())?;
    Ok(base.join("Multiscreen Player").to_string_lossy().into_owned())
}

#[tauri::command]
pub fn files_exist(paths: Vec<String>) -> Vec<bool> {
    paths.iter().map(|p| Path::new(p).is_file()).collect()
}

/// Abre o Explorador com o ficheiro selecionado (ou a pasta).
#[tauri::command]
pub fn reveal_path(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    #[cfg(windows)]
    {
        let mut cmd = std::process::Command::new("explorer");
        if p.is_file() {
            cmd.arg(format!("/select,{}", p.to_string_lossy()));
        } else {
            std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
            cmd.arg(p);
        }
        cmd.spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        let dir = if p.is_file() { p.parent().unwrap_or(p) } else { p };
        std::process::Command::new("xdg-open").arg(dir).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}
