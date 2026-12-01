// yt-dlp, ffmpeg e deno: ver o estado, instalar e atualizar.

import { listen } from "@tauri-apps/api/event";
import { backend, errorText } from "./lib/backend";
import { toast, ui } from "./store";

export async function refreshTools() {
  try {
    ui.tools = await backend.toolsStatus();
  } catch (e) {
    ui.toolsError = errorText(e);
  }
}

/** A app tem as suas próprias cópias das três ferramentas. */
export function toolsInstalled(): boolean {
  const t = ui.tools;
  return !!t && t.ytdlp?.source === "app" && t.ffmpeg?.source === "app" && t.js?.source === "app";
}

/** Dá para descarregar (com as cópias da app ou as do sistema). */
export function canDownload(): boolean {
  return !!ui.tools?.ytdlp;
}

export async function installTools(force = false) {
  if (ui.toolsBusy) return;
  ui.toolsError = "";
  ui.toolsBusy = { tool: "yt-dlp", phase: "download", received: 0, total: null };
  try {
    await backend.installTools(force);
    toast("Ferramentas instaladas", "ok");
  } catch (e) {
    ui.toolsError = errorText(e);
    toast(`Não consegui instalar: ${ui.toolsError}`, "error", 8000);
  } finally {
    ui.toolsBusy = null;
    await refreshTools();
  }
}

export async function updateYtdlp() {
  if (ui.toolsBusy) return;
  ui.toolsBusy = { tool: "yt-dlp", phase: "update", received: 0, total: null };
  try {
    const out = await backend.updateYtdlp();
    const line = out.split("\n").filter(Boolean).pop() ?? "Atualizado";
    toast(line, "ok", 6000);
  } catch (e) {
    toast(errorText(e), "error", 8000);
  } finally {
    ui.toolsBusy = null;
    await refreshTools();
  }
}

export async function initTools() {
  await listen<{ tool: string; phase: string; received: number; total: number | null }>("tools-progress", (e) => {
    if (e.payload.phase === "done") return;
    ui.toolsBusy = e.payload;
  });
  await refreshTools();
}
