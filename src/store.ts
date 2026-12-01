// Estado da janela Controlo.
// - `state`: o que se grava em multiscreen.json (definições + lista).
// - `ui`: o que só existe enquanto a app está aberta.

import { reactive, watch } from "vue";
import { backend, errorText } from "./lib/backend";
import {
  SCREEN_IDS,
  type AppState,
  type DownloadProgress,
  type Item,
  type MonitorInfo,
  type ScreenId,
  type Settings,
  type ToolsStatus,
} from "./lib/types";
import type { ScreenRole } from "./lib/playback";

export function defaultSettings(downloadDir: string): Settings {
  return {
    downloadDir,
    background: null,
    backgroundFit: "cover",
    backgroundColor: "#000000",
    videoFit: "contain",
    soundFrom: "audience",
    crossfadeMs: 600,
    volume: 1,
    maxHeight: 1080,
    autoAdvance: false,
    addKind: "video",
    addTarget: "both",
    addAutoplay: false,
    screens: {
      audience: { monitor: null, monitorName: null, enabled: false, fullscreen: true },
      stage: { monitor: null, monitorName: null, enabled: false, fullscreen: true },
    },
  };
}

export const state = reactive<AppState>({ version: 1, settings: defaultSettings(""), items: [] });

export type NowPlaying = {
  itemId: string;
  token: number;
  master: ScreenId;
  roles: Partial<Record<ScreenId, ScreenRole>>;
  currentTime: number;
  duration: number;
  paused: boolean;
  stopping: boolean;
};

export type Toast = { id: number; text: string; kind: "info" | "error" | "ok" };

export const ui = reactive({
  loaded: false,
  /** true na primeira vez que a app abre (sem multiscreen.json). */
  firstRun: false,
  stateFile: "",
  monitors: [] as MonitorInfo[],
  screens: {
    audience: { visible: false, fullscreen: false, ready: false },
    stage: { visible: false, fullscreen: false, ready: false },
  } as Record<ScreenId, { visible: boolean; fullscreen: boolean; ready: boolean }>,
  blackout: false,
  tools: null as ToolsStatus | null,
  toolsBusy: null as null | { tool: string; phase: string; received: number; total: number | null },
  toolsError: "",
  dl: {} as Record<string, DownloadProgress>,
  now: null as NowPlaying | null,
  /** Itens à espera para tocar logo a seguir (os "tocar logo que acabe"). */
  upNext: [] as string[],
  selectedId: null as string | null,
  showSettings: false,
  toasts: [] as Toast[],
});

let toastId = 0;
export function toast(text: string, kind: Toast["kind"] = "info", ms = 4500) {
  const id = ++toastId;
  ui.toasts.push({ id, text, kind });
  window.setTimeout(() => {
    const i = ui.toasts.findIndex((t) => t.id === id);
    if (i >= 0) ui.toasts.splice(i, 1);
  }, ms);
}

export function itemById(id: string | null | undefined): Item | undefined {
  return id ? state.items.find((i) => i.id === id) : undefined;
}

/** Junta o que veio do ficheiro com as predefinições (campos em falta ou inválidos). */
function normalize(raw: unknown, downloadDir: string): AppState {
  const base = defaultSettings(downloadDir);
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<AppState>;
  const s = { ...base, ...(r.settings ?? {}) } as Settings;
  s.screens = {
    audience: { ...base.screens.audience, ...(r.settings?.screens?.audience ?? {}) },
    stage: { ...base.screens.stage, ...(r.settings?.screens?.stage ?? {}) },
  };
  if (!s.downloadDir) s.downloadDir = downloadDir;
  if (!SCREEN_IDS.includes(s.soundFrom)) s.soundFrom = "audience";
  s.volume = Math.min(1, Math.max(0, Number(s.volume) || 0));
  const items = Array.isArray(r.items) ? r.items.filter((i) => i && typeof i.id === "string") : [];
  for (const it of items) {
    // Um download que estava a meio quando a app fechou fica para repetir.
    if (it.status === "downloading" || it.status === "queued") {
      it.status = "error";
      it.error = "Interrompido quando a app fechou — clica em ↻ para continuar";
    }
    it.target ??= "both";
    it.kind ??= "video";
    it.audioOnlyFile ??= false;
    it.autoplay = false;
  }
  return { version: 1, settings: s, items };
}

export async function loadState() {
  let downloadDir = "";
  try {
    downloadDir = await backend.defaultDownloadDir();
  } catch {
    /* fica vazio e o utilizador escolhe */
  }
  let raw: unknown = null;
  try {
    const text = await backend.loadState();
    ui.firstRun = !text;
    raw = text ? JSON.parse(text) : null;
  } catch (e) {
    toast(`Não consegui ler o ficheiro da app: ${errorText(e)}`, "error", 8000);
  }
  const s = normalize(raw, downloadDir);
  state.settings = s.settings;
  state.items = s.items;
  ui.stateFile = await backend.stateFilePath().catch(() => "");
  await checkFiles();
  ui.loaded = true;
}

/** Marca como "em falta" os itens cujo ficheiro já não existe (e repõe os que voltaram). */
export async function checkFiles() {
  const withFile = state.items.filter((i) => i.file && (i.status === "ready" || i.status === "missing"));
  if (!withFile.length) return;
  const exists = await backend.filesExist(withFile.map((i) => i.file!)).catch(() => null);
  if (!exists) return;
  withFile.forEach((it, n) => (it.status = exists[n] ? "ready" : "missing"));
}

// Gravação automática (com um pequeno atraso para juntar alterações seguidas).
let saveTimer: number | undefined;
watch(
  state,
  () => {
    if (!ui.loaded) return;
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      backend.saveState(JSON.stringify(state, null, 2)).catch((e) => toast(`Não consegui gravar: ${errorText(e)}`, "error"));
    }, 500);
  },
  { deep: true },
);
