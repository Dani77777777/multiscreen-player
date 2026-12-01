<script setup lang="ts">
// A lista: cada item com o estado do download, tipo (vídeo/música), onde aparece e ações.
// Clique seleciona, duplo clique toca, arrastar muda a ordem.

import { computed, ref } from "vue";
import { convertFileSrc } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { cancel, redownload, retry } from "../downloads";
import { backend } from "../lib/backend";
import { TARGET_LABEL, type Item, type MediaKind, type Target } from "../lib/types";
import { formatTime } from "../lib/util";
import { canPlay, play, stop } from "../player";
import { state, ui } from "../store";

const targets: Target[] = ["both", "audience", "stage"];

const counts = computed(() => ({
  total: state.items.length,
  ready: state.items.filter((i) => i.status === "ready").length,
  busy: state.items.filter((i) => i.status === "downloading" || i.status === "queued").length,
}));

function thumbSrc(it: Item) {
  return it.thumb ? convertFileSrc(it.thumb) : null;
}

function statusLine(it: Item): string {
  const d = ui.dl[it.id];
  switch (it.status) {
    case "queued":
      return "Na fila…";
    case "downloading":
      if (!d || d.phase === "starting") return "A obter informação…";
      if (d.phase === "process") return it.kind === "audio" ? "A extrair a música…" : "A juntar vídeo e áudio…";
      return [d.percent != null ? `${d.percent.toFixed(1)}%` : "", d.speed, d.eta ? `faltam ${d.eta}` : ""]
        .filter(Boolean)
        .join(" · ");
    case "error":
      return it.error ?? "Erro";
    case "missing":
      return "O ficheiro já não existe nesta pasta";
    default:
      return [formatTime(it.duration), it.url ? "YouTube" : "Ficheiro do PC"].join(" · ");
  }
}

function setKind(it: Item, k: MediaKind) {
  if (it.audioOnlyFile && k === "video") return;
  it.kind = k;
}

async function remove(it: Item) {
  if (it.status === "downloading" || it.status === "queued") {
    const ok = await ask(`Cancelar o download de "${it.title}" e tirá-lo da lista?`, { title: "Tirar da lista", kind: "warning" });
    if (!ok) return;
    cancel(it);
  }
  if (ui.now?.itemId === it.id) stop();
  ui.upNext = ui.upNext.filter((id) => id !== it.id);
  const i = state.items.indexOf(it);
  if (i >= 0) state.items.splice(i, 1);
  if (ui.selectedId === it.id) ui.selectedId = null;
}

async function clearList() {
  const ok = await ask("Tirar todos os itens prontos e com erro da lista? Os ficheiros ficam no disco.", {
    title: "Limpar lista",
    kind: "warning",
  });
  if (!ok) return;
  state.items = state.items.filter((i) => i.status === "downloading" || i.status === "queued" || ui.now?.itemId === i.id);
}

// --- Arrastar para mudar a ordem -----------------------------------------
const dragId = ref<string | null>(null);
const overId = ref<string | null>(null);

function onDragStart(it: Item, e: DragEvent) {
  dragId.value = it.id;
  e.dataTransfer?.setData("text/plain", it.id);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
}
function onDragOver(it: Item, e: DragEvent) {
  if (!dragId.value) return;
  e.preventDefault();
  overId.value = it.id;
}
function onDrop(it: Item) {
  const from = state.items.findIndex((i) => i.id === dragId.value);
  const to = state.items.findIndex((i) => i.id === it.id);
  if (from >= 0 && to >= 0 && from !== to) {
    const [moved] = state.items.splice(from, 1);
    state.items.splice(to, 0, moved);
  }
  dragId.value = overId.value = null;
}
</script>

<template>
  <section class="list panel">
    <div class="head row">
      <h2>Lista</h2>
      <span class="muted small">
        {{ counts.total }} {{ counts.total === 1 ? "item" : "itens" }} · {{ counts.ready }} prontos
        <template v-if="counts.busy"> · {{ counts.busy }} a descarregar</template>
      </span>
      <span class="grow" />
      <span class="muted small hide-narrow"><kbd>Enter</kbd> tocar · <kbd>Espaço</kbd> pausa · <kbd>Esc</kbd> parar · <kbd>N</kbd> seguinte</span>
      <button class="ghost small" :disabled="!counts.total" @click="clearList">Limpar</button>
    </div>

    <div v-if="!state.items.length" class="empty">
      <div class="big">Ainda não há nada na lista</div>
      <div class="muted">Cola um link do YouTube em cima, ou adiciona um ficheiro do PC.</div>
    </div>

    <ol v-else class="items">
      <li
        v-for="(it, n) in state.items"
        :key="it.id"
        class="item"
        :class="{
          sel: ui.selectedId === it.id,
          playing: ui.now?.itemId === it.id,
          error: it.status === 'error' || it.status === 'missing',
          over: overId === it.id && dragId !== it.id,
        }"
        draggable="true"
        @click="ui.selectedId = it.id"
        @dblclick="canPlay(it) && play(it)"
        @dragstart="onDragStart(it, $event)"
        @dragover="onDragOver(it, $event)"
        @dragleave="overId = null"
        @drop="onDrop(it)"
        @dragend="dragId = overId = null"
      >
        <div class="num">
          <span v-if="ui.now?.itemId === it.id" class="eq">{{ ui.now.paused ? "❚❚" : "▶" }}</span>
          <span v-else>{{ n + 1 }}</span>
        </div>

        <div class="thumb">
          <img v-if="thumbSrc(it)" :src="thumbSrc(it)!" alt="" draggable="false" />
          <span v-else>{{ it.kind === "audio" ? "♪" : "🎬" }}</span>
        </div>

        <div class="info grow">
          <div class="title ellipsis" :title="it.file ?? it.url ?? ''">
            {{ it.title }}
            <span v-if="ui.upNext.includes(it.id)" class="badge">A seguir</span>
          </div>
          <div class="sub ellipsis" :class="{ err: it.status === 'error' || it.status === 'missing' }">
            {{ statusLine(it) }}
          </div>
          <div v-if="it.status === 'downloading'" class="bar">
            <div
              class="fill"
              :class="{ indeterminate: ui.dl[it.id]?.percent == null || ui.dl[it.id]?.phase !== 'download' }"
              :style="{ width: `${ui.dl[it.id]?.percent ?? 100}%` }"
            />
          </div>
        </div>

        <div class="seg small" title="Vídeo com imagem, ou só a música (os ecrãs mantêm o fundo)" @click.stop>
          <button :class="{ sel: it.kind === 'video' && !it.audioOnlyFile }" :disabled="it.audioOnlyFile" @click="setKind(it, 'video')">
            🎬
          </button>
          <button :class="{ sel: it.kind === 'audio' || it.audioOnlyFile }" @click="setKind(it, 'audio')">♪</button>
        </div>

        <div class="seg small" title="Onde aparece o vídeo" @click.stop>
          <button v-for="t in targets" :key="t" :class="{ sel: it.target === t }" @click="it.target = t">
            {{ TARGET_LABEL[t] }}
          </button>
        </div>

        <div class="acts" @click.stop>
          <button v-if="canPlay(it)" class="icon play" title="Tocar (Enter)" @click="play(it)">▶</button>
          <button
            v-if="it.status === 'downloading' || it.status === 'queued'"
            class="icon"
            title="Cancelar o download"
            @click="cancel(it)"
          >
            ✕
          </button>
          <button v-if="it.status === 'error' && it.url" class="icon" title="Tentar outra vez" @click="retry(it)">↻</button>
          <button
            v-if="it.status === 'missing' && it.url"
            class="icon"
            title="Descarregar outra vez"
            @click="redownload(it, it.audioOnlyFile ? 'audio' : 'video')"
          >
            ⬇
          </button>
          <button v-if="it.file" class="icon" title="Mostrar na pasta" @click="backend.revealPath(it.file!)">📂</button>
          <button class="icon danger" title="Tirar da lista (o ficheiro fica no disco)" @click="remove(it)">🗑</button>
        </div>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.list {
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1;
}
.head {
  padding: 10px 14px;
  border-bottom: 1px solid var(--line);
}
.head h2 {
  margin: 0;
  font-size: 15px;
}
.head button.small {
  font-size: 12px;
}
.empty {
  padding: 50px 20px;
  text-align: center;
}
.empty .big {
  font-size: 16px;
  margin-bottom: 6px;
}
.items {
  list-style: none;
  margin: 0;
  padding: 6px;
  overflow-y: auto;
  flex: 1;
}
.item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid transparent;
  cursor: default;
}
.item:hover {
  background: #1b1e26;
}
.item.sel {
  background: #1f2330;
  border-color: #343a4a;
}
.item.playing {
  background: #2a2412;
  border-color: var(--accent);
}
.item.over {
  border-top: 2px solid var(--blue);
}
.num {
  width: 26px;
  text-align: right;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.eq {
  color: var(--accent);
}
.thumb {
  width: 80px;
  height: 45px;
  border-radius: 6px;
  overflow: hidden;
  background: #0b0c10;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: 18px;
  color: var(--muted);
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.title {
  font-weight: 600;
}
.sub {
  color: var(--muted);
  font-size: 12px;
}
.sub.err {
  color: var(--danger);
}
.badge {
  display: inline-block;
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 4px;
  background: var(--blue);
  color: #04121f;
  font-size: 11px;
  font-weight: 700;
  vertical-align: middle;
}
.bar {
  height: 4px;
  background: #262a34;
  border-radius: 2px;
  overflow: hidden;
  margin-top: 3px;
}
.fill {
  height: 100%;
  background: var(--blue);
  transition: width 0.3s linear;
}
.fill.indeterminate {
  width: 30% !important;
  animation: slide 1.2s ease-in-out infinite;
}
@keyframes slide {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(340%);
  }
}
.acts {
  display: flex;
  gap: 4px;
  min-width: 112px;
  justify-content: flex-end;
}
.acts .play {
  color: var(--accent);
}
@media (max-width: 1150px) {
  .hide-narrow {
    display: none;
  }
}
</style>
