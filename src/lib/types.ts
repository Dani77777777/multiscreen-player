// Tipos partilhados pela janela Controlo e pelos ecrãs.

/** Os dois ecrãs de saída. A etiqueta da janela Tauri é igual ao id. */
export const SCREEN_IDS = ["audience", "stage"] as const;
export type ScreenId = (typeof SCREEN_IDS)[number];

export const SCREEN_NAME: Record<ScreenId, string> = {
  audience: "Público",
  stage: "Retorno",
};

/** Onde aparece um item: nos dois ecrãs, só no público ou só no retorno. */
export type Target = "both" | ScreenId;

export const TARGET_LABEL: Record<Target, string> = {
  both: "Ambos",
  audience: "Público",
  stage: "Retorno",
};

/** Vídeo (imagem + som) ou só música (o ecrã mantém o fundo). */
export type MediaKind = "video" | "audio";

export type ItemStatus = "queued" | "downloading" | "ready" | "error" | "missing";

export interface Item {
  id: string;
  /** Link de origem (null = ficheiro do PC). */
  url: string | null;
  title: string;
  /** Caminho do ficheiro no disco, quando já existe. */
  file: string | null;
  kind: MediaKind;
  /** O ficheiro só tem áudio (não pode passar a "vídeo"). */
  audioOnlyFile: boolean;
  target: Target;
  duration: number | null;
  thumb: string | null;
  status: ItemStatus;
  error?: string;
  /** Pasta onde o download fica gravado. */
  folder: string;
  /** Tocar assim que acabar de descarregar. */
  autoplay: boolean;
  addedAt: number;
}

/** Progresso de um download em curso (não se guarda no ficheiro). */
export interface DownloadProgress {
  percent: number | null;
  speed: string;
  eta: string;
  phase: "starting" | "download" | "process";
}

export interface ScreenSettings {
  /** Índice do monitor; null = janela normal (teste). */
  monitor: number | null;
  /** Nome do monitor, para o reencontrar se a ordem mudar. */
  monitorName: string | null;
  /** Abrir este ecrã ao arrancar. */
  enabled: boolean;
  fullscreen: boolean;
}

export type Fit = "contain" | "cover";

export interface Settings {
  downloadDir: string;
  /** Imagem (ou vídeo em loop) de fundo, a mesma nos dois ecrãs. */
  background: string | null;
  backgroundFit: Fit;
  backgroundColor: string;
  videoFit: Fit;
  /** De que ecrã sai o som (só um, para não haver eco). */
  soundFrom: ScreenId;
  crossfadeMs: number;
  volume: number;
  maxHeight: number;
  /** Ao acabar um item, tocar o seguinte da lista. */
  autoAdvance: boolean;
  // Escolhas do painel "Adicionar" (ficam lembradas)
  addKind: MediaKind;
  addTarget: Target;
  addAutoplay: boolean;
  screens: Record<ScreenId, ScreenSettings>;
}

export interface AppState {
  version: 1;
  settings: Settings;
  items: Item[];
}

export interface MonitorInfo {
  index: number;
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  scale: number;
  primary: boolean;
}

export interface ToolInfo {
  path: string;
  source: "app" | "system";
  version: string | null;
}

export interface ToolsStatus {
  ytdlp: ToolInfo | null;
  ffmpeg: ToolInfo | null;
  js: ToolInfo | null;
  binDir: string;
}
