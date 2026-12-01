<script setup lang="ts">
// Definições: fundo dos ecrãs, vídeos, som, downloads e ferramentas.

import { computed } from "vue";
import { convertFileSrc } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { backend, errorText } from "../lib/backend";
import { SCREEN_IDS, SCREEN_NAME } from "../lib/types";
import { BACKGROUND_EXTENSIONS, basename, formatBytes, isVideoFile } from "../lib/util";
import { state, toast, ui } from "../store";
import { installTools, refreshTools, toolsInstalled, updateYtdlp } from "../tools";
import { checkAndInstall, upd, updatesEnabled } from "../updater";

const s = state.settings;
const bgIsVideo = computed(() => !!s.background && isVideoFile(s.background));

async function chooseBackground() {
  try {
    const f = await open({
      title: "Imagem de fundo dos ecrãs",
      filters: [{ name: "Imagem ou vídeo", extensions: BACKGROUND_EXTENSIONS }],
    });
    if (typeof f === "string") s.background = f;
  } catch (e) {
    toast(errorText(e), "error");
  }
}

async function chooseFolder() {
  const dir = await open({ directory: true, defaultPath: s.downloadDir || undefined }).catch(() => null);
  if (typeof dir === "string") s.downloadDir = dir;
}

const busyText = computed(() => {
  const b = ui.toolsBusy;
  if (!b) return "";
  if (b.phase === "update") return "A atualizar o yt-dlp…";
  if (b.phase === "extract") return `A extrair o ${b.tool}…`;
  const size = b.total ? `${formatBytes(b.received)} de ${formatBytes(b.total)}` : formatBytes(b.received);
  return `A descarregar o ${b.tool}… ${size}`;
});
const busyPct = computed(() => {
  const b = ui.toolsBusy;
  return b && b.total ? Math.round((b.received / b.total) * 100) : null;
});

const toolRows = computed(() => {
  const t = ui.tools;
  return [
    { name: "yt-dlp", what: "descarrega os vídeos", info: t?.ytdlp },
    { name: "ffmpeg", what: "junta vídeo + áudio e extrai a música", info: t?.ffmpeg },
    { name: "deno", what: "runtime JavaScript que o YouTube exige", info: t?.js },
  ];
});
</script>

<template>
  <div class="overlay" @mousedown.self="ui.showSettings = false">
    <div class="dialog panel">
      <header class="row">
        <h2 class="grow">Definições</h2>
        <button class="icon" title="Fechar (Esc)" @click="ui.showSettings = false">✕</button>
      </header>

      <div class="body">
        <section>
          <h3>Fundo dos ecrãs</h3>
          <p class="muted small">A mesma imagem nos dois ecrãs. Aparece quando nada está a tocar e enquanto toca só música.</p>
          <div class="bg row">
            <div class="preview" :style="{ background: s.backgroundColor }">
              <template v-if="s.background">
                <video v-if="bgIsVideo" :src="convertFileSrc(s.background)" muted autoplay loop :style="{ objectFit: s.backgroundFit }" />
                <img v-else :src="convertFileSrc(s.background)" alt="" :style="{ objectFit: s.backgroundFit }" />
              </template>
              <span v-else class="muted small">Sem imagem</span>
            </div>
            <div class="col">
              <div class="ellipsis small" :title="s.background ?? ''">{{ s.background ? basename(s.background) : "—" }}</div>
              <div class="row">
                <button class="primary" @click="chooseBackground">Escolher imagem…</button>
                <button :disabled="!s.background" @click="s.background = null">Tirar</button>
              </div>
              <div class="row">
                <span class="lbl">Ajuste</span>
                <div class="seg small">
                  <button :class="{ sel: s.backgroundFit === 'cover' }" @click="s.backgroundFit = 'cover'">Preencher</button>
                  <button :class="{ sel: s.backgroundFit === 'contain' }" @click="s.backgroundFit = 'contain'">Mostrar toda</button>
                </div>
                <span class="lbl">Cor</span>
                <input v-model="s.backgroundColor" type="color" />
              </div>
            </div>
          </div>
        </section>

        <section>
          <h3>Vídeos e som</h3>
          <div class="grid">
            <span class="lbl">Ajuste do vídeo</span>
            <div class="seg small">
              <button :class="{ sel: s.videoFit === 'contain' }" @click="s.videoFit = 'contain'">Mostrar todo (barras pretas)</button>
              <button :class="{ sel: s.videoFit === 'cover' }" @click="s.videoFit = 'cover'">Preencher (corta)</button>
            </div>

            <span class="lbl">Transição</span>
            <div class="row">
              <input v-model.number="s.crossfadeMs" type="range" min="0" max="2000" step="100" />
              <span class="small">{{ s.crossfadeMs ? `${(s.crossfadeMs / 1000).toFixed(1)} s` : "corte seco" }}</span>
            </div>

            <span class="lbl">O som sai do</span>
            <div>
              <div class="seg small">
                <button v-for="id in SCREEN_IDS" :key="id" :class="{ sel: s.soundFrom === id }" @click="s.soundFrom = id">
                  {{ SCREEN_NAME[id] }}
                </button>
              </div>
              <div class="muted small hint">
                Só um ecrã toca o som, para não haver eco. Se esse ecrã estiver escondido, o som passa para o outro.
              </div>
            </div>
          </div>
        </section>

        <section>
          <h3>Downloads</h3>
          <div class="grid">
            <span class="lbl">Pasta</span>
            <div class="row">
              <span class="ellipsis grow small" :title="s.downloadDir">{{ s.downloadDir }}</span>
              <button @click="chooseFolder">Alterar…</button>
            </div>
            <span class="lbl">Qualidade máxima</span>
            <select v-model.number="s.maxHeight">
              <option :value="720">720p</option>
              <option :value="1080">1080p (recomendado)</option>
              <option :value="1440">1440p</option>
              <option :value="2160">4K (2160p)</option>
            </select>
          </div>
        </section>

        <section>
          <h3>Ferramentas</h3>
          <table class="tools">
            <tr v-for="r in toolRows" :key="r.name">
              <td><strong>{{ r.name }}</strong></td>
              <td class="muted small">{{ r.what }}</td>
              <td class="small">
                <template v-if="r.info">
                  <span class="ok">●</span> {{ r.info.version ?? "instalado" }}
                  <span class="muted">({{ r.info.source === "app" ? "da app" : "do sistema" }})</span>
                </template>
                <span v-else class="err">não instalado</span>
              </td>
            </tr>
          </table>
          <div v-if="ui.toolsBusy" class="busy">
            <div class="small">{{ busyText }}</div>
            <div class="bar"><div class="fill" :class="{ ind: busyPct == null }" :style="{ width: `${busyPct ?? 100}%` }" /></div>
          </div>
          <div v-if="ui.toolsError" class="err small">{{ ui.toolsError }}</div>
          <div class="row wrap">
            <button class="primary" :disabled="!!ui.toolsBusy" @click="installTools(toolsInstalled())">
              {{ toolsInstalled() ? "Reinstalar tudo" : "Instalar o que falta" }}
            </button>
            <button :disabled="!!ui.toolsBusy || ui.tools?.ytdlp?.source !== 'app'" @click="updateYtdlp">Atualizar yt-dlp</button>
            <button :disabled="!ui.tools" @click="ui.tools && backend.revealPath(ui.tools.binDir)">📂 Pasta</button>
            <button class="ghost" @click="refreshTools">⟳</button>
          </div>
          <p class="muted small">
            Se um download começar a falhar ("Sign in to confirm", formatos em falta…), carrega em
            <strong>Atualizar yt-dlp</strong>: o YouTube muda muitas vezes.
          </p>
        </section>

        <section>
          <h3>Atalhos</h3>
          <div class="keys small">
            <span><kbd>Enter</kbd> tocar o selecionado</span>
            <span><kbd>Espaço</kbd> pausa / continuar</span>
            <span><kbd>Esc</kbd> parar (volta ao fundo)</span>
            <span><kbd>N</kbd> seguinte</span>
            <span><kbd>↑</kbd><kbd>↓</kbd> escolher na lista</span>
            <span><kbd>B</kbd> ecrãs a preto</span>
            <span><kbd>←</kbd><kbd>→</kbd> recuar / avançar 5 s</span>
          </div>
        </section>

        <section>
          <h3>Versão</h3>
          <div class="row">
            <span class="grow">
              Multiscreen Player <strong>{{ upd.version || "—" }}</strong>
              <span v-if="!updatesEnabled" class="muted small"> (desenvolvimento: sem atualizações)</span>
              <span v-else-if="upd.status === 'uptodate'" class="muted small"> · é a mais recente</span>
              <span v-else-if="upd.status === 'error'" class="err small"> · {{ upd.error }}</span>
            </span>
            <button :disabled="!updatesEnabled || upd.status === 'checking'" @click="checkAndInstall(false)">
              {{ upd.status === "checking" ? "A procurar…" : "Procurar atualizações" }}
            </button>
          </div>
          <p class="muted small">Ao abrir, a app procura sozinha uma versão nova e, se houver, instala-a antes de abrir os ecrãs.</p>
        </section>

        <section>
          <h3>Ficheiro da app</h3>
          <div class="row">
            <span class="ellipsis grow small muted" :title="ui.stateFile">{{ ui.stateFile }}</span>
            <button :disabled="!ui.stateFile" @click="backend.revealPath(ui.stateFile)">📂</button>
          </div>
          <p class="muted small">
            A lista e as definições ficam neste ficheiro. Para levar a app numa pen, copia-o para ao lado do executável.
          </p>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 50;
}
.dialog {
  width: min(760px, 94vw);
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6);
}
header {
  padding: 12px 16px;
  border-bottom: 1px solid var(--line);
}
header h2 {
  margin: 0;
  font-size: 16px;
}
.body {
  overflow-y: auto;
  padding: 4px 16px 16px;
}
section {
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
}
section:last-child {
  border-bottom: none;
}
h3 {
  margin: 0 0 8px;
  font-size: 14px;
  color: var(--accent);
}
p {
  margin: 6px 0 0;
}
.bg {
  align-items: flex-start;
  gap: 14px;
}
.preview {
  width: 224px;
  height: 126px;
  border-radius: 8px;
  border: 1px solid var(--line);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.preview img,
.preview video {
  width: 100%;
  height: 100%;
}
.col {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  flex: 1;
}
.grid {
  display: grid;
  grid-template-columns: 150px 1fr;
  gap: 10px 12px;
  align-items: center;
}
.lbl {
  color: var(--muted);
  font-size: 12px;
}
.hint {
  margin-top: 4px;
}
.tools {
  border-collapse: collapse;
  width: 100%;
  margin-bottom: 8px;
}
.tools td {
  padding: 4px 8px 4px 0;
}
.ok {
  color: var(--ok);
}
.err {
  color: var(--danger);
}
.wrap {
  flex-wrap: wrap;
}
.busy {
  margin: 6px 0 10px;
}
.bar {
  height: 6px;
  background: #262a34;
  border-radius: 3px;
  overflow: hidden;
  margin-top: 4px;
}
.fill {
  height: 100%;
  background: var(--blue);
  transition: width 0.2s linear;
}
.fill.ind {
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
.keys {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}
input[type="color"] {
  width: 36px;
  height: 28px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: none;
  padding: 1px;
}
</style>
