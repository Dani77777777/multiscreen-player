<script setup lang="ts">
// Janela de um ecrã de saída (Público ou Retorno): sem decorações, mostra o
// fundo e, por cima, os vídeos. Recebe ordens do Controlo por eventos Tauri.

import { onMounted, reactive, ref } from "vue";
import { convertFileSrc } from "@tauri-apps/api/core";
import { emitTo, type EventCallback } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  FROM_SCREEN,
  TO_SCREEN,
  type ConfigPayload,
  type IdentifyPayload,
  type KeyPayload,
  type PlayPayload,
  type SeekPayload,
  type StopPayload,
  type TokenPayload,
  type VolumePayload,
} from "../lib/protocol";

const MAIN = "main";
const win = getCurrentWebviewWindow();
const label = win.label;

/** Ouve só as mensagens dirigidas a ESTE ecrã. */
function on<T>(event: string, handler: EventCallback<T>) {
  return win.listen<T>(event, handler);
}
function tell(event: string, payload: Record<string, unknown>) {
  emitTo(MAIN, event, { screen: label, ...payload }).catch(() => {});
}

const cfg = reactive<ConfigPayload>({
  background: null,
  backgroundIsVideo: false,
  backgroundFit: "cover",
  backgroundColor: "#000000",
  videoFit: "contain",
  crossfadeMs: 600,
  blackout: false,
});

const timers = new Set<number>();
function later(fn: () => void, ms: number) {
  const t = window.setTimeout(() => {
    timers.delete(t);
    fn();
  }, ms);
  timers.add(t);
}

// --- Fundo com crossfade ------------------------------------------------
// Cada fundo é uma camada: a nova entra por cima com opacidade 0 e sobe quando
// já tem imagem; as de baixo só saem no fim (nunca se vê a cor a meio).
type BgLayer = { key: number; src: string; isVideo: boolean; shown: boolean; leaving: boolean };
const bgLayers = ref<BgLayer[]>([]);
let keySeq = 0;
let currentBgPath: string | null = null;

function setBackground(path: string | null, isVideo: boolean) {
  if (path === currentBgPath) return;
  currentBgPath = path;
  if (!path) {
    for (const l of bgLayers.value) {
      l.shown = false;
      l.leaving = true;
    }
    const gone = [...bgLayers.value];
    later(() => (bgLayers.value = bgLayers.value.filter((l) => !gone.includes(l))), cfg.crossfadeMs + 50);
    return;
  }
  bgLayers.value = bgLayers.value.filter((l) => l.shown || l.leaving);
  bgLayers.value.push({ key: ++keySeq, src: convertFileSrc(path), isVideo, shown: false, leaving: false });
  const l = bgLayers.value[bgLayers.value.length - 1];
  later(() => bgReady(l), 2500); // se o ficheiro demorar a dar sinal, mostra mesmo assim
}

function bgReady(l: BgLayer) {
  const list = bgLayers.value;
  const i = list.findIndex((x) => x.key === l.key);
  if (i < 0 || list[i].shown || list[i].leaving) return;
  list[i].shown = true;
  const below = list.slice(0, i);
  later(() => (bgLayers.value = bgLayers.value.filter((x) => !below.includes(x))), cfg.crossfadeMs + 50);
}

function bgError(l: BgLayer) {
  bgLayers.value = bgLayers.value.filter((x) => x.key !== l.key);
}

// --- Vídeos / música ----------------------------------------------------
type MediaLayer = PlayPayload & { key: number; src: string; shown: boolean; leaving: boolean };
const media = ref<MediaLayer[]>([]);
const els = new Map<number, HTMLVideoElement>();

/** A reprodução atual (a última que não está a sair). */
function current(token?: number): { layer: MediaLayer; el: HTMLVideoElement } | null {
  for (let i = media.value.length - 1; i >= 0; i--) {
    const layer = media.value[i];
    if (layer.leaving) continue;
    if (token != null && layer.token !== token) return null;
    const el = els.get(layer.key);
    return el ? { layer, el } : null;
  }
  return null;
}

/** Sobe/desce o volume aos poucos. */
function ramp(el: HTMLMediaElement, to: number, ms: number) {
  const from = el.volume;
  if (ms <= 0) {
    el.volume = to;
    return;
  }
  const t0 = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / ms);
    el.volume = Math.min(1, Math.max(0, from + (to - from) * k));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function bindMedia(layer: MediaLayer, el: Element | null) {
  if (!el || els.has(layer.key)) return;
  const v = el as HTMLVideoElement;
  els.set(layer.key, v);
  v.muted = layer.muted;
  v.volume = cfg.crossfadeMs > 0 ? 0 : layer.volume;
  if (layer.startAt) v.currentTime = layer.startAt;
  v.play().catch((e) => {
    if (!layer.leaving) tell(FROM_SCREEN.error, { token: layer.token, message: String(e?.message ?? e) });
  });
}

function onPlaying(layer: MediaLayer) {
  if (layer.shown || layer.leaving) return;
  layer.shown = true;
  const el = els.get(layer.key);
  if (el) ramp(el, layer.volume, cfg.crossfadeMs);
  // As reproduções anteriores saem agora (crossfade).
  for (const old of media.value) if (old !== layer && !old.leaving) leave(old, cfg.crossfadeMs);
}

function leave(layer: MediaLayer, fadeMs: number) {
  layer.leaving = true;
  layer.shown = false;
  const el = els.get(layer.key);
  if (el) ramp(el, 0, fadeMs);
  later(() => {
    const e = els.get(layer.key);
    if (e) {
      e.pause();
      e.removeAttribute("src");
      e.load();
      els.delete(layer.key);
    }
    media.value = media.value.filter((m) => m.key !== layer.key);
  }, fadeMs + 60);
}

let lastProgress = 0;
function onTime(layer: MediaLayer, force = false) {
  if (!layer.master || layer.leaving) return;
  const el = els.get(layer.key);
  if (!el) return;
  const t = performance.now();
  if (!force && t - lastProgress < 200) return;
  lastProgress = t;
  tell(FROM_SCREEN.progress, { token: layer.token, currentTime: el.currentTime, duration: el.duration || 0, paused: el.paused });
}

function onEnded(layer: MediaLayer) {
  if (layer.master && !layer.leaving) tell(FROM_SCREEN.ended, { token: layer.token });
}

function onError(layer: MediaLayer) {
  if (layer.leaving) return;
  const el = els.get(layer.key);
  const code = el?.error?.code;
  const message =
    code === 4 ? "formato não suportado ou ficheiro em falta" : code === 3 ? "erro a descodificar o vídeo" : "não foi possível abrir o ficheiro";
  tell(FROM_SCREEN.error, { token: layer.token, message });
  leave(layer, 0);
}

function play(p: PlayPayload) {
  media.value.push({ ...p, key: ++keySeq, src: convertFileSrc(p.file), shown: false, leaving: false });
}

// --- Cursor, arrastar e duplo clique -------------------------------------
const pointer = ref(false);
let pointerTimer: number | undefined;
function onPointerMove() {
  pointer.value = true;
  clearTimeout(pointerTimer);
  pointerTimer = window.setTimeout(() => (pointer.value = false), 2500);
}
function onMouseDown(e: MouseEvent) {
  if (e.button === 0 && e.detail === 1) win.startDragging().catch(() => {});
}
function onDblClick() {
  tell(FROM_SCREEN.request, { action: "toggleFullscreen" });
}

// --- Identificar ---------------------------------------------------------
const ident = ref<IdentifyPayload | null>(null);
let identTimer: number | undefined;

onMounted(async () => {
  await on<ConfigPayload>(TO_SCREEN.config, (e) => {
    Object.assign(cfg, e.payload);
    setBackground(e.payload.background, e.payload.backgroundIsVideo);
  });
  await on<PlayPayload>(TO_SCREEN.play, (e) => play(e.payload));
  await on<TokenPayload>(TO_SCREEN.pause, (e) => current(e.payload.token)?.el.pause());
  await on<TokenPayload>(TO_SCREEN.resume, (e) => {
    const c = current(e.payload.token);
    c?.el.play().catch(() => {});
  });
  await on<SeekPayload>(TO_SCREEN.seek, (e) => {
    const c = current(e.payload.token);
    if (c) c.el.currentTime = e.payload.time;
  });
  await on<SeekPayload>(TO_SCREEN.sync, (e) => {
    const c = current(e.payload.token);
    if (c && !c.el.paused && Math.abs(c.el.currentTime - e.payload.time) > 0.35) c.el.currentTime = e.payload.time + 0.05;
  });
  await on<StopPayload>(TO_SCREEN.stop, (e) => {
    for (const l of media.value) if (!l.leaving) leave(l, e.payload.fadeMs);
  });
  await on<VolumePayload>(TO_SCREEN.volume, (e) => {
    for (const l of media.value) {
      if (l.leaving) continue;
      l.volume = e.payload.volume;
      const el = els.get(l.key);
      if (el) el.volume = e.payload.volume;
    }
  });
  await on<IdentifyPayload>(TO_SCREEN.identify, (e) => {
    ident.value = e.payload;
    clearTimeout(identTimer);
    identTimer = window.setTimeout(() => (ident.value = null), 4000);
  });

  // As teclas carregadas aqui (o foco pode cair num ecrã) vão para o Controlo.
  window.addEventListener("keydown", (e) => {
    const k: KeyPayload = { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey };
    if (e.key === " " || e.key.startsWith("Arrow")) e.preventDefault();
    emitTo(MAIN, FROM_SCREEN.key, k).catch(() => {});
  });

  tell(FROM_SCREEN.ready, {});
});
</script>

<template>
  <div
    class="screen"
    :class="{ pointer }"
    :style="{ background: cfg.backgroundColor, '--xf': `${cfg.crossfadeMs}ms` }"
    @mousemove="onPointerMove"
    @mousedown="onMouseDown"
    @dblclick="onDblClick"
  >
    <template v-for="l in bgLayers" :key="l.key">
      <video
        v-if="l.isVideo"
        class="layer"
        :class="{ shown: l.shown }"
        :style="{ objectFit: cfg.backgroundFit }"
        :src="l.src"
        autoplay
        muted
        loop
        playsinline
        @loadeddata="bgReady(l)"
        @error="bgError(l)"
      />
      <img
        v-else
        class="layer"
        :class="{ shown: l.shown }"
        :style="{ objectFit: cfg.backgroundFit }"
        :src="l.src"
        alt=""
        draggable="false"
        @load="bgReady(l)"
        @error="bgError(l)"
      />
    </template>

    <video
      v-for="m in media"
      :key="m.key"
      :ref="(el) => bindMedia(m, el as Element | null)"
      class="layer media"
      :class="{ shown: m.shown && m.showVideo }"
      :style="{ objectFit: cfg.videoFit }"
      :src="m.src"
      playsinline
      preload="auto"
      @playing="onPlaying(m)"
      @timeupdate="onTime(m)"
      @pause="onTime(m, true)"
      @play="onTime(m, true)"
      @ended="onEnded(m)"
      @error="onError(m)"
    />

    <div class="black" :class="{ shown: cfg.blackout }" />

    <div v-if="ident" class="ident">
      <div class="ident-name">{{ ident.name }}</div>
      <div class="ident-detail">{{ ident.detail }}</div>
    </div>
    <div v-if="pointer" class="hint">Arrastar: mover · Duplo clique: ecrã inteiro</div>
  </div>
</template>

<style>
.screen {
  position: fixed;
  inset: 0;
  overflow: hidden;
  cursor: none;
  user-select: none;
  font-family: "Segoe UI", system-ui, sans-serif;
}
.screen.pointer {
  cursor: default;
}
.layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  transition: opacity var(--xf) ease;
  pointer-events: none;
  background: transparent;
}
.layer.shown {
  opacity: 1;
}
.media {
  background: #000;
}
.black {
  position: absolute;
  inset: 0;
  background: #000;
  opacity: 0;
  transition: opacity 400ms ease;
  pointer-events: none;
}
.black.shown {
  opacity: 1;
}
.ident {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  text-shadow: 0 4px 24px #000;
}
.ident-name {
  font-size: 14vh;
  font-weight: 800;
  letter-spacing: 0.04em;
}
.ident-detail {
  font-size: 4vh;
  opacity: 0.85;
}
.hint {
  position: absolute;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  padding: 6px 14px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.6);
  color: #ddd;
  font-size: 13px;
  pointer-events: none;
}
</style>
