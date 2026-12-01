//! Janelas de saída ("ecrãs"): `audience` (público) e `stage` (retorno).
//! O Controlo decide em que monitor fica cada uma; aqui só se executa.

use serde::Serialize;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Position, Size, WebviewWindow};

/// Etiquetas das janelas de saída (têm de bater com o tauri.conf.json).
pub const SCREENS: [&str; 2] = ["audience", "stage"];

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    index: usize,
    name: String,
    width: u32,
    height: u32,
    x: i32,
    y: i32,
    scale: f64,
    primary: bool,
}

fn screen(app: &AppHandle, label: &str) -> Result<WebviewWindow, String> {
    if !SCREENS.contains(&label) {
        return Err(format!("Ecrã desconhecido: {label}"));
    }
    app.get_webview_window(label)
        .ok_or_else(|| format!("Janela \"{label}\" não encontrada"))
}

fn monitors(app: &AppHandle) -> Result<Vec<MonitorInfo>, String> {
    let primary = app.primary_monitor().ok().flatten();
    let list = app.available_monitors().map_err(|e| e.to_string())?;
    Ok(list
        .iter()
        .enumerate()
        .map(|(i, m)| {
            let is_primary = primary
                .as_ref()
                .map(|p| p.position() == m.position() && p.size() == m.size())
                .unwrap_or(i == 0);
            MonitorInfo {
                index: i,
                name: m.name().cloned().unwrap_or_else(|| format!("Monitor {}", i + 1)),
                width: m.size().width,
                height: m.size().height,
                x: m.position().x,
                y: m.position().y,
                scale: m.scale_factor(),
                primary: is_primary,
            }
        })
        .collect())
}

fn focus_main_window(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.set_focus();
    }
}

#[tauri::command]
pub fn list_monitors(app: AppHandle) -> Result<Vec<MonitorInfo>, String> {
    monitors(&app)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceResult {
    monitor: Option<MonitorInfo>,
    fullscreen: bool,
}

/// Mostra um ecrã de saída.
///
/// - `monitor = Some(i)`: vai para esse monitor (em ecrã inteiro se `fullscreen`).
/// - `monitor = None`: janela normal, centrada, para testes.
///
/// É async (fora da thread principal) para poder esperar um instante entre sair
/// do ecrã inteiro e mover: no Windows, mover uma janela que ainda está em ecrã
/// inteiro deixa-a no monitor antigo.
#[tauri::command]
pub async fn place_screen(
    app: AppHandle,
    label: String,
    monitor: Option<usize>,
    fullscreen: bool,
) -> Result<PlaceResult, String> {
    let pause = || std::thread::sleep(std::time::Duration::from_millis(120));
    let win = screen(&app, &label)?;
    let list = monitors(&app)?;
    let chosen = monitor.and_then(|i| list.iter().find(|m| m.index == i).cloned());

    if win.is_fullscreen().unwrap_or(false) {
        let _ = win.set_fullscreen(false);
        pause();
    }
    win.show().map_err(|e| e.to_string())?;

    let result = match chosen {
        Some(m) => {
            // 1) Janela pequena dentro do monitor de destino. Se os monitores tiverem
            //    escalas diferentes (ex.: 125% e 100%), o Windows muda a escala da janela
            //    aqui; é preciso esperar que isso assente antes do ecrã inteiro, senão o
            //    WebView fica com o tamanho do monitor antigo (só uma parte do ecrã).
            let w = ((m.width as f64 * 0.5) as u32).max(480);
            let h = ((w as f64 * 9.0 / 16.0) as u32).max(270);
            let _ = win.set_size(Size::Physical(PhysicalSize::new(w, h)));
            win.set_position(Position::Physical(PhysicalPosition::new(m.x + 40, m.y + 40)))
                .map_err(|e| e.to_string())?;
            pause();
            pause();
            if fullscreen {
                // 2) Ecrã inteiro: muda de tamanho, por isso o WebView acompanha.
                win.set_fullscreen(true).map_err(|e| e.to_string())?;
                pause();
                // Se o ecrã inteiro falhar, pelo menos ocupa o monitor todo.
                if !win.is_fullscreen().unwrap_or(false) {
                    let _ = win.set_position(Position::Physical(PhysicalPosition::new(m.x, m.y)));
                    let _ = win.set_size(Size::Physical(PhysicalSize::new(m.width, m.height)));
                }
            }
            PlaceResult { monitor: Some(m), fullscreen }
        }
        None => {
            let _ = win.set_size(Size::Physical(PhysicalSize::new(640, 360)));
            let _ = win.center();
            PlaceResult { monitor: None, fullscreen: false }
        }
    };
    // O foco (e o teclado) ficam no Controlo.
    focus_main_window(&app);
    Ok(result)
}

#[tauri::command]
pub fn hide_screen(app: AppHandle, label: String) -> Result<(), String> {
    let win = screen(&app, &label)?;
    let _ = win.set_fullscreen(false);
    win.hide().map_err(|e| e.to_string())
}

/// Liga/desliga o ecrã inteiro de um ecrã de saída. `on = None` alterna.
#[tauri::command]
pub fn set_screen_fullscreen(app: AppHandle, label: String, on: Option<bool>) -> Result<bool, String> {
    let win = screen(&app, &label)?;
    let now = win.is_fullscreen().unwrap_or(false);
    let target = on.unwrap_or(!now);
    win.show().map_err(|e| e.to_string())?;
    win.set_fullscreen(target).map_err(|e| e.to_string())?;
    focus_main_window(&app);
    Ok(target)
}

/// Estado atual de um ecrã: visível e em ecrã inteiro.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenState {
    visible: bool,
    fullscreen: bool,
}

#[tauri::command]
pub fn screen_state(app: AppHandle, label: String) -> Result<ScreenState, String> {
    let win = screen(&app, &label)?;
    Ok(ScreenState {
        visible: win.is_visible().unwrap_or(false),
        fullscreen: win.is_fullscreen().unwrap_or(false),
    })
}

#[tauri::command]
pub fn focus_main(app: AppHandle) {
    focus_main_window(&app);
}
