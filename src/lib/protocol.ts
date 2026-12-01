// Mensagens entre a janela Controlo e os ecrãs (eventos Tauri).
// Os nomes são diferentes em cada sentido, para nenhuma janela reagir às suas próprias mensagens.

import type { Fit } from "./types";

/** Controlo → Ecrã (enviadas com emitTo(etiqueta, ...)) */
export const TO_SCREEN = {
  config: "screen-config",
  play: "screen-play",
  pause: "screen-pause",
  resume: "screen-resume",
  seek: "screen-seek",
  stop: "screen-stop",
  volume: "screen-volume",
  sync: "screen-sync",
  identify: "screen-identify",
} as const;

/** Ecrã → Controlo (todas trazem `screen`, a etiqueta da janela) */
export const FROM_SCREEN = {
  ready: "screen-ready",
  progress: "screen-progress",
  ended: "screen-ended",
  error: "screen-error",
  request: "screen-request",
  key: "screen-key",
} as const;

export type ConfigPayload = {
  /** Caminho no disco (o ecrã converte para URL). null = só a cor. */
  background: string | null;
  backgroundIsVideo: boolean;
  backgroundFit: Fit;
  backgroundColor: string;
  videoFit: Fit;
  crossfadeMs: number;
  blackout: boolean;
};

export type PlayPayload = {
  /** Identifica esta reprodução (as mensagens de uma anterior são ignoradas). */
  token: number;
  file: string;
  /** false = só som, o ecrã mantém o fundo. */
  showVideo: boolean;
  muted: boolean;
  volume: number;
  /** Este ecrã é o que avisa o progresso e o fim. */
  master: boolean;
  startAt?: number;
};

export type TokenPayload = { token: number };
export type SeekPayload = { token: number; time: number };
export type StopPayload = { fadeMs: number };
export type VolumePayload = { volume: number };
export type IdentifyPayload = { name: string; detail: string };

export type FromScreenBase = { screen: string };
export type ProgressPayload = FromScreenBase & { token: number; currentTime: number; duration: number; paused: boolean };
export type EndedPayload = FromScreenBase & { token: number };
export type ErrorPayload = FromScreenBase & { token: number; message: string };
export type RequestPayload = FromScreenBase & { action: "toggleFullscreen" };
export type KeyPayload = { key: string; code: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean };
