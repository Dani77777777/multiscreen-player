//! Downloads com o yt-dlp. Cada download corre num processo próprio; o progresso
//! chega à janela Controlo por eventos:
//!
//! - `download-info`     { id, title, duration, videoId }
//! - `download-progress` { id, percent, speed, eta, phase }   (phase: "download" | "process")
//! - `download-done`     { id, file, thumb }
//! - `download-error`    { id, message, cancelled }

use crate::tools::{self, hidden_command};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

#[derive(Default)]
pub struct Downloads {
    running: Mutex<HashMap<String, Child>>,
    cancelled: Mutex<HashSet<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequest {
    id: String,
    url: String,
    /// "video" | "audio"
    kind: String,
    folder: String,
    /// Altura máxima do vídeo (1080 por defeito).
    max_height: Option<u32>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct InfoEvent {
    id: String,
    title: String,
    duration: Option<f64>,
    video_id: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ProgressEvent {
    id: String,
    percent: Option<f64>,
    speed: String,
    eta: String,
    phase: &'static str,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DoneEvent {
    id: String,
    file: String,
    thumb: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ErrorEvent {
    id: String,
    message: String,
    cancelled: bool,
}

/// Valores do yt-dlp como "NA", "Unknown" ou "N/A" passam a vazio.
fn clean(v: &str) -> String {
    let v = v.trim();
    match v {
        "NA" | "N/A" | "Unknown" | "None" => String::new(),
        _ => v.to_string(),
    }
}

fn find_thumb(dir: &Path, video_id: &str) -> Option<String> {
    if video_id.is_empty() {
        return None;
    }
    ["jpg", "webp", "png", "jpeg"]
        .iter()
        .map(|ext| dir.join(format!("{video_id}.{ext}")))
        .find(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
}

/// Última linha "ERROR: ..." do yt-dlp, sem o prefixo técnico.
fn friendly_error(lines: &[String]) -> String {
    let err = lines
        .iter()
        .rev()
        .find(|l| l.starts_with("ERROR:"))
        .or_else(|| lines.last())
        .cloned()
        .unwrap_or_else(|| "O yt-dlp terminou com erro".into());
    let msg = err.trim_start_matches("ERROR:").trim();
    // "[youtube] abc123: Video unavailable" → "Video unavailable"
    let msg = if msg.starts_with('[') {
        msg.splitn(2, ": ").nth(1).unwrap_or(msg)
    } else {
        msg
    };
    msg.to_string()
}

fn build_args(req: &DownloadRequest, r: &tools::Resolved, thumbs: &Path) -> Vec<String> {
    let h = req.max_height.unwrap_or(1080);
    let has_ffmpeg = r.ffmpeg.is_some();
    let mut a: Vec<String> = vec![
        "--newline".into(),
        "--no-colors".into(),
        "--no-quiet".into(),
        "--progress".into(),
        "--no-simulate".into(),
        "--no-playlist".into(),
        "--playlist-items".into(),
        "1".into(),
        "--no-mtime".into(),
        "--windows-filenames".into(),
        "--encoding".into(),
        "utf-8".into(),
        "-P".into(),
        req.folder.clone(),
        "-P".into(),
        format!("thumbnail:{}", thumbs.to_string_lossy()),
        "-o".into(),
        "%(title).120B [%(id)s].%(ext)s".into(),
        "-o".into(),
        "thumbnail:%(id)s.%(ext)s".into(),
        "--write-thumbnail".into(),
        "--progress-template".into(),
        "download:MSP_PROGRESS %(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s".into(),
        "--print".into(),
        "before_dl:MSP_INFO %(id)s|%(duration)s|%(title)s".into(),
        "--print".into(),
        "after_move:MSP_FILE %(filepath)s".into(),
    ];
    if let Some((ffmpeg, _)) = &r.ffmpeg {
        if let Some(dir) = ffmpeg.parent() {
            a.push("--ffmpeg-location".into());
            a.push(dir.to_string_lossy().into_owned());
        }
        a.push("--convert-thumbnails".into());
        a.push("jpg".into());
    }
    if let Some((name, path, _)) = &r.js {
        a.push("--js-runtimes".into());
        a.push(format!("{name}:{}", path.to_string_lossy()));
    }
    // O yt-dlp.exe oficial (o que a app instala) já traz o script que resolve os
    // desafios do YouTube; um yt-dlp do sistema (ex.: pip) pode não trazer.
    if matches!(r.ytdlp, Some((_, tools::Source::System))) {
        a.push("--remote-components".into());
        a.push("ejs:github".into());
    }
    if req.kind == "audio" {
        if has_ffmpeg {
            a.extend(["-f", "ba[ext=m4a]/ba/b", "-x", "--audio-format", "m4a"].map(String::from));
        } else {
            a.extend(["-f", "ba[ext=m4a]/ba"].map(String::from));
        }
    } else if has_ffmpeg {
        // H.264 + AAC num mp4: é o que o WebView2 toca melhor (e sem gastar GPU com AV1).
        a.extend(["-f", "bv*+ba/b", "--merge-output-format", "mp4", "-S"].map(String::from));
        a.push(format!("res:{h},vcodec:h264,acodec:aac"));
    } else {
        // Sem ffmpeg não dá para juntar vídeo e áudio: só formatos já completos.
        a.extend(["-f", "b[ext=mp4]/b", "-S"].map(String::from));
        a.push(format!("res:{h}"));
    }
    a.push("--".into());
    a.push(req.url.clone());
    a
}

#[tauri::command]
pub fn start_download(app: AppHandle, state: State<'_, Arc<Downloads>>, req: DownloadRequest) -> Result<(), String> {
    let resolved = tools::resolve(&app);
    let Some((ytdlp, _)) = resolved.ytdlp.clone() else {
        return Err("O yt-dlp não está instalado. Abre as Definições e instala as ferramentas.".into());
    };
    let url = req.url.trim();
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("O link tem de começar por http:// ou https://".into());
    }
    std::fs::create_dir_all(&req.folder).map_err(|e| format!("Não consegui criar a pasta: {e}"))?;
    let thumbs = tools::thumbs_dir(&app)?;
    let args = build_args(&req, &resolved, &thumbs);

    let mut child = hidden_command(&ytdlp)
        .args(&args)
        .env("PYTHONIOENCODING", "utf-8")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Não consegui arrancar o yt-dlp: {e}"))?;
    let stdout = child.stdout.take().ok_or("sem stdout")?;
    let stderr = child.stderr.take().ok_or("sem stderr")?;

    let id = req.id.clone();
    let downloads: Arc<Downloads> = state.inner().clone();
    downloads.cancelled.lock().unwrap().remove(&id);
    downloads.running.lock().unwrap().insert(id.clone(), child);

    // O yt-dlp escreve umas coisas no stdout e outras no stderr (depende do
    // modo); as duas saídas passam pelo mesmo leitor.
    let lines = Arc::new(Mutex::new(LineState::default()));
    let reader = |pipe: Box<dyn std::io::Read + Send>| {
        let (app, id, lines) = (app.clone(), id.clone(), lines.clone());
        std::thread::spawn(move || {
            for raw in BufReader::new(pipe).split(b'\n').map_while(Result::ok) {
                let line = String::from_utf8_lossy(&raw).trim_end().to_string();
                handle_line(&app, &id, &line, &lines);
            }
        })
    };
    let t_out = reader(Box::new(stdout));
    let t_err = reader(Box::new(stderr));

    std::thread::spawn(move || {
        let _ = t_out.join();
        let _ = t_err.join();
        let child = downloads.running.lock().unwrap().remove(&id);
        let success = child
            .map(|mut c| c.wait().map(|s| s.success()).unwrap_or(false))
            .unwrap_or(false);
        let cancelled = downloads.cancelled.lock().unwrap().remove(&id);
        let st = std::mem::take(&mut *lines.lock().unwrap());

        match (success, st.file, cancelled) {
            (_, _, true) => {
                let _ = app.emit("download-error", ErrorEvent { id, message: "Cancelado".into(), cancelled: true });
            }
            (true, Some(file), false) if PathBuf::from(&file).is_file() => {
                let thumb = find_thumb(&thumbs, &st.video_id);
                let _ = app.emit("download-done", DoneEvent { id, file, thumb });
            }
            _ => {
                let _ = app.emit(
                    "download-error",
                    ErrorEvent { id, message: friendly_error(&st.other), cancelled: false },
                );
            }
        }
    });
    Ok(())
}

#[derive(Default)]
struct LineState {
    file: Option<String>,
    video_id: String,
    /// Últimas linhas que não são de progresso (para a mensagem de erro).
    other: Vec<String>,
}

fn handle_line(app: &AppHandle, id: &str, line: &str, state: &Mutex<LineState>) {
    let id = id.to_string();
    if let Some(rest) = line.strip_prefix("MSP_PROGRESS ") {
        let mut p = rest.split('|');
        let percent = p.next().and_then(|s| s.trim().trim_end_matches('%').parse::<f64>().ok());
        let speed = clean(p.next().unwrap_or(""));
        let eta = clean(p.next().unwrap_or(""));
        let _ = app.emit("download-progress", ProgressEvent { id, percent, speed, eta, phase: "download" });
    } else if let Some(rest) = line.strip_prefix("MSP_INFO ") {
        let mut p = rest.splitn(3, '|');
        let video_id = clean(p.next().unwrap_or(""));
        let duration = p.next().and_then(|s| s.trim().parse::<f64>().ok());
        let title = p.next().unwrap_or("").trim().to_string();
        state.lock().unwrap().video_id = video_id.clone();
        let _ = app.emit("download-info", InfoEvent { id, title, duration, video_id });
    } else if let Some(rest) = line.strip_prefix("MSP_FILE ") {
        state.lock().unwrap().file = Some(rest.trim().to_string());
    } else if line.starts_with("[Merger]")
        || line.starts_with("[ExtractAudio]")
        || line.starts_with("[VideoConvertor]")
        || line.starts_with("[FixupM3u8]")
    {
        let _ = app.emit(
            "download-progress",
            ProgressEvent { id, percent: Some(100.0), speed: String::new(), eta: String::new(), phase: "process" },
        );
    } else if !line.is_empty() && !line.starts_with("[download]") {
        let mut st = state.lock().unwrap();
        st.other.push(line.to_string());
        if st.other.len() > 40 {
            st.other.remove(0);
        }
    }
}

/// Pára um download (e o ffmpeg que ele tenha lançado).
#[tauri::command]
pub fn cancel_download(state: State<'_, Arc<Downloads>>, id: String) -> Result<(), String> {
    let mut running = state.running.lock().unwrap();
    let Some(child) = running.get_mut(&id) else {
        return Ok(());
    };
    state.cancelled.lock().unwrap().insert(id.clone());
    #[cfg(windows)]
    {
        let pid = child.id().to_string();
        let killed = hidden_command(Path::new("taskkill"))
            .args(["/T", "/F", "/PID", &pid])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if killed {
            return Ok(());
        }
    }
    child.kill().map_err(|e| e.to_string())
}

/// Ao fechar a app, não deixa downloads órfãos.
pub fn cancel_all(state: &Downloads) {
    let mut running = state.running.lock().unwrap();
    for (_, child) in running.iter_mut() {
        #[cfg(windows)]
        {
            let pid = child.id().to_string();
            let _ = hidden_command(Path::new("taskkill")).args(["/T", "/F", "/PID", &pid]).status();
        }
        let _ = child.kill();
    }
    running.clear();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_message_is_friendly() {
        let lines = vec![
            "WARNING: something".to_string(),
            "ERROR: [youtube] abc123: Video unavailable".to_string(),
        ];
        assert_eq!(friendly_error(&lines), "Video unavailable");
        assert_eq!(friendly_error(&["ERROR: Unsupported URL: x".into()]), "Unsupported URL: x");
    }

    #[test]
    fn clean_values() {
        assert_eq!(clean(" NA "), "");
        assert_eq!(clean("1.2MiB/s"), "1.2MiB/s");
    }
}
