// Gestão das janelas Público e Retorno a partir do Controlo:
// em que monitor ficam, mostrar/esconder, ecrã inteiro e a configuração (fundo, etc.).

import { emitTo, listen } from "@tauri-apps/api/event";
import { watch } from "vue";
import { backend, errorText } from "./lib/backend";
import { FROM_SCREEN, TO_SCREEN, type ConfigPayload, type FromScreenBase, type RequestPayload } from "./lib/protocol";
import { SCREEN_IDS, SCREEN_NAME, type ScreenId } from "./lib/types";
import { isVideoFile } from "./lib/util";
import { state, toast, ui } from "./store";

function isScreen(label: string): label is ScreenId {
  return (SCREEN_IDS as readonly string[]).includes(label);
}

export async function refreshMonitors() {
  try {
    ui.monitors = await backend.listMonitors();
  } catch (e) {
    toast(`Não consegui ler os monitores: ${errorText(e)}`, "error");
  }
}

/** Índice do monitor guardado: primeiro pelo nome (a ordem pode mudar), depois pelo índice. */
function resolveMonitor(id: ScreenId): number | null {
  const s = state.settings.screens[id];
  if (s.monitor == null) return null;
  const byName = s.monitorName ? ui.monitors.filter((m) => m.name === s.monitorName) : [];
  if (byName.length === 1) return byName[0].index;
  return ui.monitors.some((m) => m.index === s.monitor) ? s.monitor : null;
}

export async function syncScreenState() {
  for (const id of SCREEN_IDS) {
    try {
      const st = await backend.screenState(id);
      ui.screens[id].visible = st.visible;
      ui.screens[id].fullscreen = st.fullscreen;
    } catch {
      /* janela ainda a abrir */
    }
  }
}

export async function showScreen(id: ScreenId) {
  const s = state.settings.screens[id];
  const monitor = resolveMonitor(id);
  try {
    const r = await backend.placeScreen(id, monitor, monitor != null && s.fullscreen);
    s.enabled = true;
    ui.screens[id].visible = true;
    ui.screens[id].fullscreen = r.fullscreen;
    sendConfig(id);
  } catch (e) {
    toast(`${SCREEN_NAME[id]}: ${errorText(e)}`, "error");
  }
}

export async function hideScreen(id: ScreenId) {
  try {
    await backend.hideScreen(id);
  } catch (e) {
    toast(errorText(e), "error");
  }
  state.settings.screens[id].enabled = false;
  ui.screens[id].visible = false;
  ui.screens[id].fullscreen = false;
}

export async function toggleScreen(id: ScreenId) {
  if (ui.screens[id].visible) await hideScreen(id);
  else await showScreen(id);
}

export async function setMonitor(id: ScreenId, index: number | null) {
  const s = state.settings.screens[id];
  s.monitor = index;
  s.monitorName = index == null ? null : (ui.monitors.find((m) => m.index === index)?.name ?? null);
  if (ui.screens[id].visible) await showScreen(id);
}

export async function toggleFullscreen(id: ScreenId) {
  try {
    const on = await backend.setScreenFullscreen(id, null);
    ui.screens[id].fullscreen = on;
    ui.screens[id].visible = true;
    state.settings.screens[id].fullscreen = on;
  } catch (e) {
    toast(errorText(e), "error");
  }
}

export function configPayload(): ConfigPayload {
  const s = state.settings;
  return {
    background: s.background,
    backgroundIsVideo: !!s.background && isVideoFile(s.background),
    backgroundFit: s.backgroundFit,
    backgroundColor: s.backgroundColor,
    videoFit: s.videoFit,
    crossfadeMs: s.crossfadeMs,
    blackout: ui.blackout,
  };
}

export function sendConfig(id?: ScreenId) {
  const payload = configPayload();
  for (const sid of id ? [id] : SCREEN_IDS) emitTo(sid, TO_SCREEN.config, payload).catch(() => {});
}

export function setBlackout(on: boolean) {
  ui.blackout = on;
  sendConfig();
}

/** Mostra durante uns segundos o nome de cada ecrã e o monitor onde está. */
export function identifyScreens() {
  for (const id of SCREEN_IDS) {
    const idx = resolveMonitor(id);
    const m = ui.monitors.find((x) => x.index === idx);
    const detail = m ? `Monitor ${m.index + 1} · ${m.width}×${m.height}` : "Janela";
    emitTo(id, TO_SCREEN.identify, { name: SCREEN_NAME[id], detail }).catch(() => {});
  }
}

/**
 * Ao arrancar: lê os monitores, escolhe monitores na primeira vez (público no 1.º
 * externo, retorno no 2.º) e abre os ecrãs que estavam ligados.
 */
export async function initScreens() {
  await refreshMonitors();
  await listen<FromScreenBase>(FROM_SCREEN.ready, (e) => {
    const id = e.payload.screen;
    if (!isScreen(id)) return;
    ui.screens[id].ready = true;
    sendConfig(id);
  });
  await listen<RequestPayload>(FROM_SCREEN.request, (e) => {
    const id = e.payload.screen;
    if (isScreen(id) && e.payload.action === "toggleFullscreen") toggleFullscreen(id);
  });

  if (ui.firstRun) {
    const external = ui.monitors.filter((m) => !m.primary);
    SCREEN_IDS.forEach((id, n) => {
      const m = external[n];
      const s = state.settings.screens[id];
      s.monitor = m ? m.index : null;
      s.monitorName = m ? m.name : null;
      s.enabled = !!m;
    });
  }
  for (const id of SCREEN_IDS) {
    // Um ecrã que estava num monitor que já não existe não abre sozinho por cima do Controlo.
    const s = state.settings.screens[id];
    if (s.enabled && (s.monitor == null || resolveMonitor(id) != null)) await showScreen(id);
  }
  // Os ecrãs podem ser escondidos por fora (Alt+F4): vê o estado de vez em quando.
  window.setInterval(syncScreenState, 2000);

  watch(
    () => [state.settings.background, state.settings.backgroundFit, state.settings.backgroundColor, state.settings.videoFit, state.settings.crossfadeMs],
    () => sendConfig(),
  );
}
