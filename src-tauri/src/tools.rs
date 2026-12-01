//! Ferramentas externas: yt-dlp (descarrega do YouTube), ffmpeg (junta vídeo +
//! áudio em 1080p e extrai só a música) e deno (runtime JavaScript de que o
//! yt-dlp precisa para resolver os desafios do YouTube).
//!
//! A app guarda as suas próprias cópias em `<dados locais da app>/bin` e
//! descarrega-as na primeira utilização. Enquanto não as tiver, usa as do
//! sistema (PATH), se existirem.

use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager};

const YTDLP_URL: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";
const FFMPEG_URL: &str =
    "https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip";
const DENO_URL: &str =
    "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip";

#[cfg(windows)]
pub const EXE: &str = ".exe";
#[cfg(not(windows))]
pub const EXE: &str = "";

/// Comando sem janela de consola (no Windows cada processo abriria uma).
pub fn hidden_command(program: &Path) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub fn bin_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("bin");
    Ok(dir)
}

pub fn thumbs_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("thumbs");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn find_in_path(file: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|d| d.join(file))
        .find(|p| p.is_file())
}

#[derive(Serialize, Clone, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    App,
    System,
}

pub struct Resolved {
    pub ytdlp: Option<(PathBuf, Source)>,
    /// Caminho do ffmpeg.exe (o ffprobe está na mesma pasta).
    pub ffmpeg: Option<(PathBuf, Source)>,
    /// Runtime JavaScript para o yt-dlp: ("deno" | "node", caminho).
    pub js: Option<(&'static str, PathBuf, Source)>,
}

pub fn resolve(app: &AppHandle) -> Resolved {
    let bin = bin_dir(app).ok();
    let pick = |name: &str| -> Option<(PathBuf, Source)> {
        let file = format!("{name}{EXE}");
        if let Some(p) = bin.as_ref().map(|b| b.join(&file)).filter(|p| p.is_file()) {
            return Some((p, Source::App));
        }
        find_in_path(&file).map(|p| (p, Source::System))
    };
    let js = pick("deno")
        .map(|(p, s)| ("deno", p, s))
        .or_else(|| find_in_path(&format!("node{EXE}")).map(|p| ("node", p, Source::System)));
    Resolved {
        ytdlp: pick("yt-dlp"),
        ffmpeg: pick("ffmpeg"),
        js,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolInfo {
    path: String,
    source: Source,
    version: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolsStatus {
    ytdlp: Option<ToolInfo>,
    ffmpeg: Option<ToolInfo>,
    js: Option<ToolInfo>,
    bin_dir: String,
}

fn version_of(program: &Path, arg: &str) -> Option<String> {
    let out = hidden_command(program).arg(arg).output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    text.lines().next().map(|l| l.trim().to_string()).filter(|l| !l.is_empty())
}

#[tauri::command]
pub async fn tools_status(app: AppHandle) -> Result<ToolsStatus, String> {
    let r = resolve(&app);
    let ytdlp = r.ytdlp.map(|(p, source)| ToolInfo {
        version: version_of(&p, "--version"),
        path: p.to_string_lossy().into_owned(),
        source,
    });
    let ffmpeg = r.ffmpeg.map(|(p, source)| ToolInfo {
        // "ffmpeg version N-12345-g... Copyright ..." → fica só com a versão.
        version: version_of(&p, "-version")
            .map(|l| l.split_whitespace().nth(2).unwrap_or("").to_string()),
        path: p.to_string_lossy().into_owned(),
        source,
    });
    let js = r.js.map(|(name, p, source)| ToolInfo {
        version: version_of(&p, "--version").map(|v| {
            let v = v.trim_start_matches("deno ").trim_start_matches('v');
            let v = v.split_whitespace().next().unwrap_or(v);
            format!("{name} {v}")
        }),
        path: p.to_string_lossy().into_owned(),
        source,
    });
    Ok(ToolsStatus {
        ytdlp,
        ffmpeg,
        js,
        bin_dir: bin_dir(&app)?.to_string_lossy().into_owned(),
    })
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ToolsProgress {
    tool: &'static str,
    /// "download" | "extract" | "done"
    phase: &'static str,
    received: u64,
    total: Option<u64>,
}

async fn download_to(
    app: &AppHandle,
    tool: &'static str,
    url: &str,
    dest: &Path,
) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .user_agent("multiscreen-player")
        .build()
        .map_err(|e| e.to_string())?;
    let mut res = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Sem ligação para descarregar o {tool}: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("O {tool} não foi descarregado (HTTP {})", res.status()));
    }
    let total = res.content_length();
    let tmp = dest.with_extension("part");
    let mut file = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
    let mut received: u64 = 0;
    let mut last_emit = std::time::Instant::now();
    while let Some(chunk) = res.chunk().await.map_err(|e| format!("Falhou a descarregar o {tool}: {e}"))? {
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        received += chunk.len() as u64;
        if last_emit.elapsed().as_millis() > 150 {
            last_emit = std::time::Instant::now();
            let _ = app.emit("tools-progress", ToolsProgress { tool, phase: "download", received, total });
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);
    let _ = std::fs::remove_file(dest);
    std::fs::rename(&tmp, dest).map_err(|e| e.to_string())?;
    Ok(())
}

/// Tira do zip só os executáveis pedidos (procura-os em qualquer subpasta).
fn extract_exes(zip_path: &Path, bin: &Path, wanted: &[String]) -> Result<(), String> {
    let file = std::fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
    let mut found = 0;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().replace('\\', "/");
        let base = name.rsplit('/').next().unwrap_or("").to_string();
        if wanted.contains(&base) {
            let dest = bin.join(&base);
            let tmp = dest.with_extension("part");
            let mut out = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
            drop(out);
            let _ = std::fs::remove_file(&dest);
            std::fs::rename(&tmp, &dest).map_err(|e| e.to_string())?;
            found += 1;
        }
    }
    if found < wanted.len() {
        return Err(format!("O zip descarregado não tem {}", wanted.join(" e ")));
    }
    Ok(())
}

/// Descarrega um zip e tira dele os executáveis pedidos para a pasta `bin`.
async fn install_zip(
    app: &AppHandle,
    tool: &'static str,
    url: &str,
    bin: &Path,
    exes: &[&str],
) -> Result<(), String> {
    let zip_path = bin.join(format!("{tool}-download.zip"));
    download_to(app, tool, url, &zip_path).await?;
    let _ = app.emit("tools-progress", ToolsProgress { tool, phase: "extract", received: 0, total: None });
    let wanted: Vec<String> = exes.iter().map(|e| format!("{e}{EXE}")).collect();
    let (zp, b) = (zip_path.clone(), bin.to_path_buf());
    let res = tauri::async_runtime::spawn_blocking(move || extract_exes(&zp, &b, &wanted))
        .await
        .map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&zip_path);
    res
}

/// Descarrega para a pasta da app o que faltar (ou tudo, com `force`).
#[tauri::command]
pub async fn install_tools(app: AppHandle, force: Option<bool>) -> Result<(), String> {
    let force = force.unwrap_or(false);
    let bin = bin_dir(&app)?;
    std::fs::create_dir_all(&bin).map_err(|e| e.to_string())?;

    let ytdlp = bin.join(format!("yt-dlp{EXE}"));
    if force || !ytdlp.is_file() {
        download_to(&app, "yt-dlp", YTDLP_URL, &ytdlp).await?;
    }
    let _ = app.emit("tools-progress", ToolsProgress { tool: "yt-dlp", phase: "done", received: 0, total: None });

    if force || !bin.join(format!("ffmpeg{EXE}")).is_file() {
        install_zip(&app, "ffmpeg", FFMPEG_URL, &bin, &["ffmpeg", "ffprobe"]).await?;
    }
    let _ = app.emit("tools-progress", ToolsProgress { tool: "ffmpeg", phase: "done", received: 0, total: None });

    if force || !bin.join(format!("deno{EXE}")).is_file() {
        install_zip(&app, "deno", DENO_URL, &bin, &["deno"]).await?;
    }
    let _ = app.emit("tools-progress", ToolsProgress { tool: "deno", phase: "done", received: 0, total: None });
    Ok(())
}

/// Atualiza o yt-dlp (`yt-dlp -U`). Devolve o que ele escreveu.
#[tauri::command]
pub async fn update_ytdlp(app: AppHandle) -> Result<String, String> {
    let r = resolve(&app);
    let Some((path, source)) = r.ytdlp else {
        return Err("O yt-dlp não está instalado".into());
    };
    if source == Source::System {
        return Err("A app está a usar o yt-dlp do sistema. Instala a cópia da app para a poder atualizar daqui.".into());
    }
    let out = tauri::async_runtime::spawn_blocking(move || hidden_command(&path).arg("-U").output())
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    if out.status.success() {
        Ok(text.trim().to_string())
    } else {
        Err(text.trim().to_string())
    }
}
