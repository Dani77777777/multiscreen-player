// Reprodução: o Controlo diz a cada ecrã o que tocar; o ecrã "mestre" (o que
// tem o som) devolve o progresso e avisa quando acaba.

import { emitTo, listen } from "@tauri-apps/api/event";
import { backend } from "./lib/backend";
import { planPlayback } from "./lib/playback";
import {
  FROM_SCREEN,
  TO_SCREEN,
  type EndedPayload,
  type ErrorPayload,
  type PlayPayload,
  type ProgressPayload,
} from "./lib/protocol";
import { SCREEN_IDS, SCREEN_NAME, type Item, type ScreenId } from "./lib/types";
import { itemById, state, toast, ui } from "./store";

let tokenSeq = 0;
let lastSync = 0;

function send(id: ScreenId, event: string, payload: unknown) {
  return emitTo(id, event, payload).catch(() => {});
}

function nowScreens(): ScreenId[] {
  return ui.now ? (Object.keys(ui.now.roles) as ScreenId[]) : [];
}

export function canPlay(item: Item | undefined): item is Item {
  return !!item && !!item.file && item.status === "ready";
}

export async function play(item: Item) {
  if (!item.file) return;
  const [exists] = await backend.filesExist([item.file]).catch(() => [true]);
  if (!exists) {
    item.status = "missing";
    toast(`O ficheiro de "${item.title}" já não existe`, "error");
    return;
  }
  const visible = { audience: ui.screens.audience.visible, stage: ui.screens.stage.visible };
  const kind = item.audioOnlyFile ? "audio" : item.kind;
  const plan = planPlayback(kind, item.target, state.settings.soundFrom, visible);
  if (!plan.master) {
    toast("Nenhum ecrã está visível. Mostra o Público ou o Retorno primeiro.", "error");
    return;
  }
  if (plan.missing.length) {
    toast(`${plan.missing.map((s) => SCREEN_NAME[s]).join(" e ")} não está visível: o vídeo não aparece lá`, "info");
  }

  const token = ++tokenSeq;
  ui.upNext = ui.upNext.filter((id) => id !== item.id);
  ui.selectedId = item.id;
  ui.now = {
    itemId: item.id,
    token,
    master: plan.master,
    roles: plan.roles,
    currentTime: 0,
    duration: item.duration ?? 0,
    paused: false,
    stopping: false,
  };
  for (const id of SCREEN_IDS) {
    const role = plan.roles[id];
    if (role) {
      const payload: PlayPayload = {
        token,
        file: item.file,
        showVideo: role.showVideo,
        muted: role.muted,
        volume: state.settings.volume,
        master: role.master,
      };
      send(id, TO_SCREEN.play, payload);
    } else {
      // Este ecrã não entra: volta ao fundo (se estava a mostrar o item anterior).
      send(id, TO_SCREEN.stop, { fadeMs: state.settings.crossfadeMs });
    }
  }
}

export function pauseResume() {
  const now = ui.now;
  if (!now) return;
  const ev = now.paused ? TO_SCREEN.resume : TO_SCREEN.pause;
  now.paused = !now.paused;
  for (const id of nowScreens()) send(id, ev, { token: now.token });
}

export function seek(time: number) {
  const now = ui.now;
  if (!now) return;
  now.currentTime = time;
  for (const id of nowScreens()) send(id, TO_SCREEN.seek, { token: now.token, time });
}

/** Pára e volta ao fundo (com fade). */
export function stop(fadeMs = state.settings.crossfadeMs) {
  ui.now = null;
  for (const id of SCREEN_IDS) send(id, TO_SCREEN.stop, { fadeMs });
}

export function setVolume(v: number) {
  state.settings.volume = Math.min(1, Math.max(0, v));
  for (const id of nowScreens()) send(id, TO_SCREEN.volume, { volume: state.settings.volume });
}

/** O item a seguir ao atual (ou ao selecionado) na lista, que esteja pronto. */
export function nextItem(fromId: string | null): Item | undefined {
  const list = state.items;
  const start = fromId ? list.findIndex((i) => i.id === fromId) : -1;
  for (let k = start + 1; k < list.length; k++) if (canPlay(list[k])) return list[k];
  return undefined;
}

export function playNext() {
  const queued = ui.upNext.map(itemById).find(canPlay);
  const next = queued ?? nextItem(ui.now?.itemId ?? ui.selectedId);
  if (next) play(next);
  else toast("Não há mais itens prontos na lista");
}

/** "Tocar logo que acabe de descarregar": toca já se nada estiver a tocar; senão fica a seguir. */
export function requestAutoplay(item: Item) {
  if (!ui.now) play(item);
  else if (!ui.upNext.includes(item.id)) {
    ui.upNext.push(item.id);
    toast(`"${item.title}" fica a seguir ao que está a tocar`, "ok");
  }
}

function onEnded() {
  const finished = ui.now?.itemId ?? null;
  const queued = ui.upNext.map(itemById).find(canPlay);
  if (queued) return play(queued);
  if (state.settings.autoAdvance) {
    const next = nextItem(finished);
    if (next) return play(next);
  }
  stop();
}

export async function initPlayer() {
  await listen<ProgressPayload>(FROM_SCREEN.progress, (e) => {
    const p = e.payload;
    const now = ui.now;
    if (!now || p.token !== now.token || p.screen !== now.master) return;
    now.currentTime = p.currentTime;
    if (p.duration && isFinite(p.duration)) {
      now.duration = p.duration;
      const item = itemById(now.itemId);
      if (item && !item.duration) item.duration = Math.round(p.duration);
    }
    // Mantém os outros ecrãs com vídeo alinhados com o mestre.
    const t = performance.now();
    if (!p.paused && t - lastSync > 1000) {
      lastSync = t;
      for (const id of nowScreens()) {
        if (id !== now.master && now.roles[id]?.showVideo) send(id, TO_SCREEN.sync, { token: now.token, time: p.currentTime });
      }
    }
  });
  await listen<EndedPayload>(FROM_SCREEN.ended, (e) => {
    const now = ui.now;
    if (now && e.payload.token === now.token && e.payload.screen === now.master) onEnded();
  });
  await listen<ErrorPayload>(FROM_SCREEN.error, (e) => {
    const now = ui.now;
    if (!now || e.payload.token !== now.token) return;
    const item = itemById(now.itemId);
    toast(`Erro a tocar "${item?.title ?? ""}" (${e.payload.screen === "stage" ? "Retorno" : "Público"}): ${e.payload.message}`, "error", 8000);
    if (e.payload.screen === now.master) stop(0);
  });
}
