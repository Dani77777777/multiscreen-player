<script setup lang="ts">
// Barra de cima: os dois ecrãs (monitor, mostrar/esconder, ecrã inteiro) e ações gerais.

import { SCREEN_IDS, SCREEN_NAME, type ScreenId } from "../lib/types";
import { state, ui } from "../store";
import {
  identifyScreens,
  refreshMonitors,
  setBlackout,
  setMonitor,
  toggleFullscreen,
  toggleScreen,
} from "../screens";

function monitorValue(id: ScreenId): string {
  const m = state.settings.screens[id].monitor;
  return m == null ? "window" : String(m);
}

function onMonitor(id: ScreenId, ev: Event) {
  const v = (ev.target as HTMLSelectElement).value;
  setMonitor(id, v === "window" ? null : Number(v));
}
</script>

<template>
  <header class="bar">
    <div class="brand">
      <span class="logo">▶</span>
      <span>Multiscreen Player</span>
    </div>

    <div v-for="id in SCREEN_IDS" :key="id" class="screen-card panel">
      <span class="dot" :class="{ on: ui.screens[id].visible }" :title="ui.screens[id].visible ? 'Visível' : 'Escondido'" />
      <strong>{{ SCREEN_NAME[id] }}</strong>
      <select :value="monitorValue(id)" title="Monitor deste ecrã" @change="onMonitor(id, $event)">
        <option value="window">Janela (teste)</option>
        <option v-for="m in ui.monitors" :key="m.index" :value="String(m.index)">
          Monitor {{ m.index + 1 }} · {{ m.width }}×{{ m.height }}{{ m.primary ? " (principal)" : "" }}
        </option>
      </select>
      <button :class="{ on: ui.screens[id].visible }" @click="toggleScreen(id)">
        {{ ui.screens[id].visible ? "Esconder" : "Mostrar" }}
      </button>
      <button
        class="icon"
        :class="{ on: ui.screens[id].fullscreen }"
        :disabled="!ui.screens[id].visible"
        title="Ecrã inteiro (ou duplo clique no ecrã)"
        @click="toggleFullscreen(id)"
      >
        ⛶
      </button>
    </div>

    <div class="actions">
      <button class="icon" title="Voltar a ler os monitores" @click="refreshMonitors">⟳</button>
      <button title="Mostra o nome de cada ecrã durante uns segundos" @click="identifyScreens">Identificar</button>
      <button :class="{ on: ui.blackout }" title="Tudo a preto (tecla B)" @click="setBlackout(!ui.blackout)">
        ■ Preto
      </button>
      <button class="icon" title="Definições" @click="ui.showSettings = true">⚙</button>
    </div>
  </header>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--line);
  background: #12141a;
  flex-wrap: wrap;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  margin-right: 6px;
}
.logo {
  color: var(--accent);
}
.screen-card {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px 6px 10px;
}
.screen-card select {
  max-width: 230px;
  padding: 5px 8px;
}
.dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #444955;
}
.dot.on {
  background: var(--ok);
  box-shadow: 0 0 8px var(--ok);
}
.actions {
  margin-left: auto;
  display: flex;
  gap: 6px;
}
</style>
