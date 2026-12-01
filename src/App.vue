<script setup lang="ts">
// Janela Controlo: ecrãs em cima, adicionar + lista ao centro, "a tocar" em baixo.

import { onMounted } from "vue";
import { listen } from "@tauri-apps/api/event";
import AddPanel from "./components/AddPanel.vue";
import NowPlaying from "./components/NowPlaying.vue";
import PlaylistView from "./components/PlaylistView.vue";
import ScreensBar from "./components/ScreensBar.vue";
import SettingsPanel from "./components/SettingsPanel.vue";
import { initDownloads } from "./downloads";
import { backend } from "./lib/backend";
import { FROM_SCREEN, type KeyPayload } from "./lib/protocol";
import { canPlay, initPlayer, pauseResume, play, playNext, seek, stop } from "./player";
import { initScreens, setBlackout } from "./screens";
import { itemById, loadState, state, ui } from "./store";
import { initTools } from "./tools";
import { initUpdater, upd } from "./updater";
import { formatBytes } from "./lib/util";

function moveSelection(delta: number, moveItem: boolean) {
  const list = state.items;
  if (!list.length) return;
  const i = list.findIndex((x) => x.id === ui.selectedId);
  if (moveItem && i >= 0) {
    const j = i + delta;
    if (j < 0 || j >= list.length) return;
    const [it] = list.splice(i, 1);
    list.splice(j, 0, it);
    return;
  }
  const j = i < 0 ? (delta > 0 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, i + delta));
  ui.selectedId = list[j].id;
  document.querySelector(".item.sel")?.scrollIntoView({ block: "nearest" });
  requestAnimationFrame(() => document.querySelector(".item.sel")?.scrollIntoView({ block: "nearest" }));
}

/** Teclas do Controlo (e as que chegam dos ecrãs). Devolve true se tratou a tecla. */
function handleKey(k: KeyPayload): boolean {
  if (ui.showSettings) {
    if (k.key === "Escape") {
      ui.showSettings = false;
      return true;
    }
    return false;
  }
  const selected = itemById(ui.selectedId);
  switch (k.key) {
    case "Enter":
      if (canPlay(selected)) play(selected);
      return true;
    case " ":
      if (ui.now) pauseResume();
      else if (canPlay(selected)) play(selected);
      return true;
    case "Escape":
      stop();
      return true;
    case "n":
    case "N":
      playNext();
      return true;
    case "b":
    case "B":
      setBlackout(!ui.blackout);
      return true;
    case "ArrowUp":
      moveSelection(-1, k.altKey);
      return true;
    case "ArrowDown":
      moveSelection(1, k.altKey);
      return true;
    case "ArrowLeft":
      if (ui.now) seek(Math.max(0, ui.now.currentTime - 5));
      return true;
    case "ArrowRight":
      if (ui.now) seek(Math.min(ui.now.duration || Infinity, ui.now.currentTime + 5));
      return true;
  }
  return false;
}

function onKeyDown(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (t && t.closest("input:not([type=range]):not([type=checkbox]), textarea, select")) return;
  if (e.ctrlKey || e.metaKey) {
    if (e.key === "r" || e.key === "R") e.preventDefault(); // nada de recarregar
    return;
  }
  if (e.key === "F5") {
    e.preventDefault();
    return;
  }
  if (handleKey(e)) e.preventDefault();
}

onMounted(async () => {
  window.addEventListener("keydown", onKeyDown);
  await loadState();
  // Atualização primeiro: se houver versão nova instala já, antes de abrir os ecrãs.
  if (await initUpdater()) return;
  await Promise.all([initTools(), initDownloads(), initPlayer()]);
  await initScreens();
  await listen<KeyPayload>(FROM_SCREEN.key, (e) => {
    handleKey(e.payload);
    backend.focusMain().catch(() => {});
  });
  backend.keepAwake(true).catch(() => {});
});
</script>

<template>
  <div class="app">
    <ScreensBar />
    <main v-if="ui.loaded">
      <AddPanel />
      <PlaylistView />
    </main>
    <main v-else class="loading muted">A abrir…</main>
    <NowPlaying v-if="ui.loaded" />

    <SettingsPanel v-if="ui.showSettings" />

    <div v-if="upd.status === 'downloading' || upd.status === 'installing'" class="updating">
      <div class="box panel">
        <div class="big">A atualizar para a versão {{ upd.newVersion }}…</div>
        <div class="muted small">
          {{
            upd.status === "installing"
              ? "A instalar — a app volta a abrir sozinha"
              : upd.total
                ? `${formatBytes(upd.received)} de ${formatBytes(upd.total)}`
                : formatBytes(upd.received)
          }}
        </div>
        <div class="ubar">
          <div class="ufill" :style="{ width: upd.total ? `${Math.min(100, (upd.received / upd.total) * 100)}%` : '100%' }" />
        </div>
      </div>
    </div>

    <div class="toasts">
      <div v-for="t in ui.toasts" :key="t.id" class="toast" :class="t.kind">{{ t.text }}</div>
    </div>
  </div>
</template>

<style scoped>
.app {
  height: 100%;
  display: flex;
  flex-direction: column;
}
main {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
}
.loading {
  align-items: center;
  justify-content: center;
}
.updating {
  position: fixed;
  inset: 0;
  background: rgba(8, 9, 12, 0.92);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
}
.updating .box {
  padding: 24px 28px;
  width: min(460px, 90vw);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.updating .big {
  font-size: 17px;
  font-weight: 600;
}
.ubar {
  height: 6px;
  background: #262a34;
  border-radius: 3px;
  overflow: hidden;
}
.ufill {
  height: 100%;
  background: var(--accent);
  transition: width 0.2s linear;
}
.toasts {
  position: fixed;
  right: 16px;
  bottom: 96px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 60;
  max-width: 440px;
}
.toast {
  padding: 10px 14px;
  border-radius: 8px;
  background: #232733;
  border: 1px solid var(--line);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
}
.toast.error {
  border-color: var(--danger);
  background: #2b1717;
}
.toast.ok {
  border-color: var(--ok);
}
</style>
