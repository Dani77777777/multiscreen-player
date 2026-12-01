// Que ecrã faz o quê quando se toca um item. Função pura (testada em playback.test.ts).

import { SCREEN_IDS, type MediaKind, type ScreenId, type Target } from "./types";

export type ScreenRole = { showVideo: boolean; muted: boolean; master: boolean };

export type PlayPlan = {
  /** O que cada ecrã visível faz (os que não aparecem ficam no fundo). */
  roles: Partial<Record<ScreenId, ScreenRole>>;
  /** O ecrã que toca o som e avisa o progresso e o fim. */
  master: ScreenId | null;
  /** Ecrãs onde o item devia aparecer mas que não estão visíveis. */
  missing: ScreenId[];
};

/**
 * - Só tocam os ecrãs visíveis.
 * - O som sai de UM ecrã (o "mestre"): o escolhido em `soundFrom` se estiver visível,
 *   senão o outro. Assim não há eco nem dessincronização de som.
 * - Vídeo: aparece nos ecrãs do `target`; os outros mantêm o fundo. Se o mestre não
 *   mostra o vídeo, toca só o som dele (com o fundo à vista).
 * - Música: só o mestre toca (sem imagem); os dois ecrãs mantêm o fundo.
 */
export function planPlayback(
  kind: MediaKind,
  target: Target,
  soundFrom: ScreenId,
  visible: Record<ScreenId, boolean>,
): PlayPlan {
  const shown = SCREEN_IDS.filter((id) => visible[id]);
  const wants = (id: ScreenId) => kind === "video" && (target === "both" || target === id);
  const missing = SCREEN_IDS.filter((id) => wants(id) && !visible[id]);
  if (!shown.length) return { roles: {}, master: null, missing };

  const master = shown.includes(soundFrom) ? soundFrom : shown[0];
  const roles: PlayPlan["roles"] = {};
  for (const id of shown) {
    if (wants(id)) roles[id] = { showVideo: true, muted: id !== master, master: id === master };
    else if (id === master) roles[id] = { showVideo: false, muted: false, master: true };
  }
  return { roles, master, missing };
}
