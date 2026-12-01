// Fila de downloads: os links colados entram na lista e descarregam (no máximo
// 2 ao mesmo tempo). O progresso chega do Rust por eventos.

import { listen } from "@tauri-apps/api/event";
import { backend, errorText } from "./lib/backend";
import type { Item, MediaKind, Target } from "./lib/types";
import { isAudioFile, parseLinks, titleFromFile, uid } from "./lib/util";
import { requestAutoplay } from "./player";
import { itemById, state, toast, ui } from "./store";

const MAX_PARALLEL = 2;

export type AddOptions = { kind: MediaKind; target: Target; folder: string; autoplay: boolean };

/** Acrescenta um item por cada link do texto. Devolve quantos entraram. */
export function addLinks(text: string, opts: AddOptions): number {
  const links = parseLinks(text);
  if (!links.length) {
    toast("Não encontrei nenhum link (tem de começar por https://)", "error");
    return 0;
  }
  if (!opts.folder) {
    toast("Escolhe primeiro a pasta onde gravar", "error");
    return 0;
  }
  for (const url of links) {
    state.items.push({
      id: uid(),
      url,
      title: url,
      file: null,
      kind: opts.kind,
      audioOnlyFile: opts.kind === "audio",
      target: opts.target,
      duration: null,
      thumb: null,
      status: "queued",
      folder: opts.folder,
      // Com vários links, o primeiro a acabar toca e os outros ficam em fila a seguir.
      autoplay: opts.autoplay,
      addedAt: Date.now(),
    });
  }
  pump();
  return links.length;
}

/** Ficheiros que já estão no PC entram diretamente como prontos. */
export function addFiles(paths: string[], target: Target) {
  for (const file of paths) {
    const audio = isAudioFile(file);
    state.items.push({
      id: uid(),
      url: null,
      title: titleFromFile(file),
      file,
      kind: audio ? "audio" : "video",
      audioOnlyFile: audio,
      target,
      duration: null,
      thumb: null,
      status: "ready",
      folder: "",
      autoplay: false,
      addedAt: Date.now(),
    });
  }
}

function pump() {
  let running = state.items.filter((i) => i.status === "downloading").length;
  for (const it of state.items) {
    if (running >= MAX_PARALLEL) break;
    if (it.status === "queued") {
      start(it);
      running++;
    }
  }
}

async function start(it: Item) {
  it.status = "downloading";
  it.error = undefined;
  ui.dl[it.id] = { percent: null, speed: "", eta: "", phase: "starting" };
  try {
    await backend.startDownload({
      id: it.id,
      url: it.url!,
      kind: it.kind,
      folder: it.folder || state.settings.downloadDir,
      maxHeight: state.settings.maxHeight,
    });
  } catch (e) {
    fail(it, errorText(e));
  }
}

function fail(it: Item, message: string) {
  it.status = "error";
  it.error = message;
  it.autoplay = false;
  delete ui.dl[it.id];
  pump();
}

export function cancel(it: Item) {
  if (it.status === "queued") {
    fail(it, "Cancelado");
    return;
  }
  backend.cancelDownload(it.id).catch((e) => toast(errorText(e), "error"));
}

export function retry(it: Item) {
  if (!it.url) return;
  it.status = "queued";
  it.error = undefined;
  pump();
}

/** Volta a descarregar como vídeo ou como música (ex.: era vídeo e só se quer o som num ficheiro leve). */
export function redownload(it: Item, kind: MediaKind) {
  if (!it.url) return;
  it.kind = kind;
  it.audioOnlyFile = kind === "audio";
  it.file = null;
  retry(it);
}

export async function initDownloads() {
  await listen<{ id: string; title: string; duration: number | null; videoId: string }>("download-info", (e) => {
    const it = itemById(e.payload.id);
    if (!it) return;
    if (e.payload.title) it.title = e.payload.title;
    if (e.payload.duration) it.duration = Math.round(e.payload.duration);
  });
  await listen<{ id: string; percent: number | null; speed: string; eta: string; phase: "download" | "process" }>(
    "download-progress",
    (e) => {
      const p = e.payload;
      if (!itemById(p.id)) return;
      ui.dl[p.id] = { percent: p.percent, speed: p.speed, eta: p.eta, phase: p.phase };
    },
  );
  await listen<{ id: string; file: string; thumb: string | null }>("download-done", (e) => {
    const it = itemById(e.payload.id);
    delete ui.dl[e.payload.id];
    if (!it) return;
    it.file = e.payload.file;
    it.thumb = e.payload.thumb;
    it.status = "ready";
    if (!it.title || it.title === it.url) it.title = titleFromFile(e.payload.file);
    if (isAudioFile(e.payload.file)) it.audioOnlyFile = true;
    const auto = it.autoplay;
    it.autoplay = false;
    pump();
    if (auto) requestAutoplay(it);
  });
  await listen<{ id: string; message: string; cancelled: boolean }>("download-error", (e) => {
    const it = itemById(e.payload.id);
    if (!it) return;
    fail(it, e.payload.message);
    if (!e.payload.cancelled) toast(`Falhou o download: ${e.payload.message}`, "error", 8000);
  });
}
