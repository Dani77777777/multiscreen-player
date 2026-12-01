// Atualizações automáticas pelas Releases do GitHub (plugin updater do Tauri).
// Ao abrir a app procura uma versão nova; se houver, descarrega, confirma a
// assinatura e instala ANTES de abrir os ecrãs (nunca a meio de um evento).
// O instalador (NSIS, modo "passive") fecha a app e volta a abri-la.

import { reactive } from "vue";
import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import { errorText } from "./lib/backend";
import { toast } from "./store";

export const upd = reactive({
  version: "",
  status: "idle" as "idle" | "checking" | "downloading" | "installing" | "uptodate" | "error",
  newVersion: "",
  notes: "",
  received: 0,
  total: null as number | null,
  error: "",
});

/** Em `tauri dev` não há atualizações (a versão de desenvolvimento é sempre a mais recente). */
export const updatesEnabled = import.meta.env.PROD;

/**
 * Procura e, se houver, instala. Devolve true se começou a instalar (a app vai
 * fechar e reabrir sozinha). `silent`: sem avisos quando não há nada ou falha
 * (ex.: sem internet no local do evento).
 */
export async function checkAndInstall(silent: boolean): Promise<boolean> {
  if (!updatesEnabled || upd.status === "checking" || upd.status === "downloading" || upd.status === "installing") return false;
  upd.status = "checking";
  upd.error = "";
  try {
    const update = await check({ timeout: 5000 });
    if (!update) {
      upd.status = "uptodate";
      if (!silent) toast(`Tens a versão mais recente (${upd.version})`, "ok");
      return false;
    }
    upd.newVersion = update.version;
    upd.notes = update.body ?? "";
    upd.status = "downloading";
    upd.received = 0;
    upd.total = null;
    await update.downloadAndInstall((ev) => {
      if (ev.event === "Started") upd.total = ev.data.contentLength ?? null;
      else if (ev.event === "Progress") upd.received += ev.data.chunkLength;
      else if (ev.event === "Finished") upd.status = "installing";
    });
    // No Windows o instalador já fechou a app; noutros sistemas reinicia aqui.
    await relaunch();
    return true;
  } catch (e) {
    upd.status = "error";
    upd.error = errorText(e);
    if (!silent) toast(`Não consegui procurar atualizações: ${upd.error}`, "error", 8000);
    return false;
  }
}

export async function initUpdater(): Promise<boolean> {
  upd.version = await getVersion().catch(() => "");
  return checkAndInstall(true);
}
