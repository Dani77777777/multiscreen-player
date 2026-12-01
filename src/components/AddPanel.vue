<script setup lang="ts">
// Painel "Adicionar": colar links do YouTube (ou outro site que o yt-dlp aceite),
// escolher vídeo/música, onde aparece e a pasta onde fica gravado.

import { ref } from "vue";
import { open } from "@tauri-apps/plugin-dialog";
import { addFiles, addLinks } from "../downloads";
import { backend, errorText } from "../lib/backend";
import { TARGET_LABEL, type MediaKind, type Target } from "../lib/types";
import { MEDIA_EXTENSIONS } from "../lib/util";
import { state, toast, ui } from "../store";
import { canDownload, installTools } from "../tools";

const text = ref("");
const s = state.settings;
const targets: Target[] = ["both", "audience", "stage"];

function submit() {
  if (!text.value.trim()) return;
  const n = addLinks(text.value, {
    kind: s.addKind,
    target: s.addTarget,
    folder: s.downloadDir,
    autoplay: s.addAutoplay,
  });
  if (n) {
    text.value = "";
    toast(n === 1 ? "A descarregar…" : `${n} links na fila de download`, "ok", 2500);
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    submit();
  }
}

async function chooseFolder() {
  try {
    const dir = await open({ directory: true, defaultPath: s.downloadDir || undefined, title: "Pasta onde gravar os downloads" });
    if (typeof dir === "string") s.downloadDir = dir;
  } catch (e) {
    toast(errorText(e), "error");
  }
}

async function addLocal() {
  try {
    const files = await open({
      multiple: true,
      title: "Adicionar vídeos ou músicas do PC",
      filters: [{ name: "Vídeo e música", extensions: MEDIA_EXTENSIONS }],
    });
    const list = Array.isArray(files) ? files : files ? [files] : [];
    if (list.length) addFiles(list, s.addTarget);
  } catch (e) {
    toast(errorText(e), "error");
  }
}

function setKind(k: MediaKind) {
  s.addKind = k;
}
</script>

<template>
  <section class="add panel">
    <div class="head row">
      <h2>Adicionar</h2>
      <span class="muted small">Cola um ou mais links e carrega em <kbd>Enter</kbd></span>
    </div>

    <div v-if="ui.tools && !canDownload()" class="need-tools">
      <span>Para descarregar é preciso instalar o yt-dlp, o ffmpeg e o deno (≈ 200 MB, só na primeira vez).</span>
      <button class="primary" :disabled="!!ui.toolsBusy" @click="installTools()">
        {{ ui.toolsBusy ? "A instalar…" : "Instalar agora" }}
      </button>
    </div>

    <textarea
      v-model="text"
      rows="2"
      placeholder="https://www.youtube.com/watch?v=…"
      spellcheck="false"
      @keydown="onKey"
    />

    <div class="opts">
      <div class="opt">
        <span class="label">Tipo</span>
        <div class="seg">
          <button :class="{ sel: s.addKind === 'video' }" @click="setKind('video')">🎬 Vídeo</button>
          <button :class="{ sel: s.addKind === 'audio' }" @click="setKind('audio')">♪ Só música</button>
        </div>
      </div>
      <div class="opt">
        <span class="label">Mostrar em</span>
        <div class="seg">
          <button v-for="t in targets" :key="t" :class="{ sel: s.addTarget === t }" @click="s.addTarget = t">
            {{ TARGET_LABEL[t] }}
          </button>
        </div>
      </div>
      <label class="opt check">
        <input v-model="s.addAutoplay" type="checkbox" />
        <span>Tocar logo que acabe de descarregar</span>
      </label>
    </div>

    <div class="row folder">
      <span class="label">Pasta</span>
      <span class="path grow ellipsis" :title="s.downloadDir">{{ s.downloadDir || "— escolhe uma pasta —" }}</span>
      <button @click="chooseFolder">Alterar…</button>
      <button class="icon" title="Abrir a pasta" :disabled="!s.downloadDir" @click="backend.revealPath(s.downloadDir)">📂</button>
    </div>

    <div class="row buttons">
      <button class="primary" :disabled="!text.trim() || !canDownload()" @click="submit">⬇ Descarregar</button>
      <button @click="addLocal">＋ Ficheiro do PC</button>
    </div>
  </section>
</template>

<style scoped>
.add {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.head h2 {
  margin: 0;
  font-size: 15px;
}
textarea {
  width: 100%;
  resize: vertical;
  min-height: 44px;
  font-family: Consolas, "Cascadia Mono", monospace;
  font-size: 13px;
}
.opts {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
  align-items: center;
}
.opt {
  display: flex;
  align-items: center;
  gap: 8px;
}
.check {
  cursor: pointer;
}
.label {
  color: var(--muted);
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.path {
  background: #0f1116;
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 13px;
}
.buttons {
  justify-content: flex-start;
}
.need-tools {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid #5a4a1e;
  background: #221d10;
  border-radius: 8px;
}
.need-tools span {
  flex: 1;
}
</style>
