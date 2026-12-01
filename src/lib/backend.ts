// Chamadas ao backend Rust (comandos Tauri), com tipos.

import { invoke } from "@tauri-apps/api/core";
import type { MonitorInfo, ScreenId, ToolsStatus } from "./types";

export const backend = {
  loadState: () => invoke<string | null>("load_state"),
  saveState: (json: string) => invoke<void>("save_state", { json }),
  stateFilePath: () => invoke<string>("state_file_path"),
  defaultDownloadDir: () => invoke<string>("default_download_dir"),
  filesExist: (paths: string[]) => invoke<boolean[]>("files_exist", { paths }),
  revealPath: (path: string) => invoke<void>("reveal_path", { path }),

  toolsStatus: () => invoke<ToolsStatus>("tools_status"),
  installTools: (force = false) => invoke<void>("install_tools", { force }),
  updateYtdlp: () => invoke<string>("update_ytdlp"),

  startDownload: (req: { id: string; url: string; kind: string; folder: string; maxHeight: number }) =>
    invoke<void>("start_download", { req }),
  cancelDownload: (id: string) => invoke<void>("cancel_download", { id }),

  listMonitors: () => invoke<MonitorInfo[]>("list_monitors"),
  placeScreen: (label: ScreenId, monitor: number | null, fullscreen: boolean) =>
    invoke<{ monitor: MonitorInfo | null; fullscreen: boolean }>("place_screen", { label, monitor, fullscreen }),
  hideScreen: (label: ScreenId) => invoke<void>("hide_screen", { label }),
  setScreenFullscreen: (label: ScreenId, on: boolean | null) => invoke<boolean>("set_screen_fullscreen", { label, on }),
  screenState: (label: ScreenId) => invoke<{ visible: boolean; fullscreen: boolean }>("screen_state", { label }),
  focusMain: () => invoke<void>("focus_main"),
  keepAwake: (on: boolean) => invoke<boolean>("keep_awake", { on }),
};

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return String(e);
}
