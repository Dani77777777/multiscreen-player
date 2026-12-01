// Funções pequenas e puras (testadas em util.test.ts).

const AUDIO_EXT = ["mp3", "m4a", "aac", "wav", "ogg", "opus", "flac", "weba"];
const VIDEO_EXT = ["mp4", "m4v", "webm", "mov", "mkv", "ogv"];
const IMAGE_EXT = ["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"];

export const MEDIA_EXTENSIONS = [...VIDEO_EXT, ...AUDIO_EXT];
export const IMAGE_EXTENSIONS = IMAGE_EXT;
export const BACKGROUND_EXTENSIONS = [...IMAGE_EXT, ...VIDEO_EXT];

export function extOf(path: string): string {
  const name = basename(path);
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

export function isAudioFile(path: string): boolean {
  return AUDIO_EXT.includes(extOf(path));
}

export function isVideoFile(path: string): boolean {
  return VIDEO_EXT.includes(extOf(path));
}

export function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** Nome do ficheiro sem extensão nem o "[id]" que o yt-dlp acrescenta. */
export function titleFromFile(path: string): string {
  const name = basename(path).replace(/\.[^.]+$/, "");
  return name.replace(/\s*\[[A-Za-z0-9_-]{6,}\]$/, "").trim() || name;
}

/** Tira os links (http/https) de um texto colado: um por linha, separados por espaços, etc. */
export function parseLinks(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s"'<>]+/gi) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of found) {
    const url = raw.replace(/[),.;]+$/, "");
    if (!seen.has(url)) {
      seen.add(url);
      out.push(url);
    }
  }
  return out;
}

/** 75 → "1:15"; 3725 → "1:02:05" */
export function formatTime(sec: number | null | undefined): string {
  if (sec == null || !isFinite(sec) || sec < 0) return "–:––";
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? h + ":" : ""}${mm}:${String(r).padStart(2, "0")}`;
}

export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
