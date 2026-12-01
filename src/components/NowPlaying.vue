<script setup lang="ts">
// Barra de baixo: o que está a tocar, onde, posição, volume e "seguir automaticamente".

import { computed, ref } from "vue";
import { convertFileSrc } from "@tauri-apps/api/core";
import { SCREEN_NAME, type ScreenId } from "../lib/types";
import { formatTime } from "../lib/util";
import { canPlay, pauseResume, play, playNext, seek, setVolume, stop } from "../player";
import { itemById, state, ui } from "../store";

const item = computed(() => itemById(ui.now?.itemId));
const selected = computed(() => itemById(ui.selectedId));

const where = computed(() => {
  const now = ui.now;
  if (!now) return "";
  const video = (Object.keys(now.roles) as ScreenId[]).filter((id) => now.roles[id]?.showVideo);
  const img = video.length ? `Imagem: ${video.map((id) => SCREEN_NAME[id]).join(" + ")}` : "Só som (fundo nos ecrãs)";
  return `${img} · Som: ${SCREEN_NAME[now.master]}`;
});

// Enquanto se arrasta a barra, mostra a posição arrastada (o progresso não a puxa para trás).
const dragging = ref<number | null>(null);
const position = computed(() => dragging.value ?? ui.now?.currentTime ?? 0);

function onSeekInput(e: Event) {
  dragging.value = Number((e.target as HTMLInputElement).value);
}
function onSeek(e: Event) {
  seek(Number((e.target as HTMLInputElement).value));
  dragging.value = null;
}
</script>

<template>
  <footer class="now panel">
    <div class="thumb">
      <img v-if="item?.thumb" :src="convertFileSrc(item.thumb)" alt="" />
      <span v-else>{{ item ? (item.kind === "audio" ? "♪" : "🎬") : "■" }}</span>
    </div>

    <div class="meta">
      <template v-if="item && ui.now">
        <div class="title ellipsis">{{ item.title }}</div>
        <div class="muted small ellipsis">{{ where }}</div>
      </template>
      <template v-else>
        <div class="title muted">Nada a tocar</div>
        <div class="muted small">Os ecrãs mostram o fundo</div>
      </template>
    </div>

    <div class="controls">
      <button
        v-if="!ui.now"
        class="primary big"
        :disabled="!canPlay(selected)"
        title="Tocar o item selecionado (Enter)"
        @click="selected && play(selected)"
      >
        ▶
      </button>
      <button v-else class="primary big" title="Pausa / continuar (Espaço)" @click="pauseResume">
        {{ ui.now.paused ? "▶" : "❚❚" }}
      </button>
      <button class="big" :disabled="!ui.now" title="Parar e voltar ao fundo (Esc)" @click="stop()">■</button>
      <button class="big" title="Tocar o seguinte (N)" @click="playNext">⏭</button>
    </div>

    <div class="seek">
      <span class="time">{{ formatTime(position) }}</span>
      <input
        type="range"
        min="0"
        :max="ui.now?.duration || 0"
        step="0.1"
        :value="position"
        :disabled="!ui.now || !ui.now.duration"
        @input="onSeekInput"
        @change="onSeek"
      />
      <span class="time">{{ formatTime(ui.now?.duration ?? item?.duration ?? null) }}</span>
    </div>

    <div class="vol" title="Volume">
      <span>🔊</span>
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        :value="state.settings.volume"
        @input="setVolume(Number(($event.target as HTMLInputElement).value))"
      />
      <span class="pct">{{ Math.round(state.settings.volume * 100) }}%</span>
    </div>

    <label class="auto" title="Ao acabar um item, toca o seguinte da lista">
      <input v-model="state.settings.autoAdvance" type="checkbox" />
      <span>Seguir automaticamente</span>
    </label>
  </footer>
</template>

<style scoped>
.now {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 10px 14px;
  margin: 0 12px 12px;
}
.thumb {
  width: 96px;
  height: 54px;
  border-radius: 6px;
  overflow: hidden;
  background: #0b0c10;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--muted);
  font-size: 20px;
  flex-shrink: 0;
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.meta {
  width: 260px;
  min-width: 0;
}
.title {
  font-weight: 600;
  font-size: 15px;
}
.controls {
  display: flex;
  gap: 6px;
}
button.big {
  width: 44px;
  height: 40px;
  font-size: 16px;
  padding: 0;
}
.seek {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 160px;
}
.seek input {
  flex: 1;
}
.time {
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  font-size: 12px;
  min-width: 42px;
  text-align: center;
}
.vol {
  display: flex;
  align-items: center;
  gap: 6px;
}
.vol input {
  width: 100px;
}
.pct {
  width: 36px;
  font-size: 12px;
  color: var(--muted);
}
.auto {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  font-size: 13px;
}
</style>
