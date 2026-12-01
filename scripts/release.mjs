#!/usr/bin/env node
// Lança uma versão nova do Multiscreen Player.
//
//   npm run release 0.2.0                    (ou patch | minor | major)
//   npm run release patch "Corrigido o volume"
//
// 1. sobe a versão (package.json, tauri.conf.json, Cargo.toml)
// 2. corre os testes
// 3. compila e ASSINA o instalador com a chave privada (que nunca sai deste PC)
// 4. cria o latest.json que as apps instaladas leem para se atualizarem
// 5. commit "Versão X" (com as alterações que houver) + tag vX + push
// 6. cria a Release no GitHub com o instalador e o latest.json
//
// Chave: %USERPROFILE%\.tauri\multiscreen-player.key (ou a variável MSP_SIGNING_KEY).

import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = "Dani77777777/multiscreen-player";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const KEY = process.env.MSP_SIGNING_KEY || join(homedir(), ".tauri", "multiscreen-player.key");

function fail(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}
function step(msg) {
  console.log(`\n▶ ${msg}`);
}
/** Corre um programa e devolve o stdout (sem shell: os argumentos vão como estão). */
function out(cmd, args) {
  return execFileSync(cmd, args, { cwd: ROOT, encoding: "utf8" }).trim();
}
/** Corre um comando à vista (npm/npx precisam da shell no Windows). */
function run(cmd, args, env = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit", shell: true, env: { ...process.env, ...env } });
  if (r.status !== 0) fail(`Falhou: ${cmd} ${args.join(" ")}`);
}

// --- Argumentos -------------------------------------------------------------
// O 1.º argumento é a versão; o resto (com ou sem --notes) são as notas da versão.
// (No PowerShell o npm "come" o -- e o --notes, por isso aceita-se texto solto.)
const argv = process.argv.slice(2);
const positional = [];
let notes = "";
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--notes") notes = argv[++i] ?? "";
  else if (argv[i].startsWith("--notes=")) notes = argv[i].slice(8);
  else positional.push(argv[i]);
}
const bump = positional.shift() ?? null;
if (!notes && positional.length) notes = positional.join(" ");
if (!bump) fail("Diz a versão: npm run release -- 0.2.0   (ou patch | minor | major)");

const pkgPath = join(ROOT, "package.json");
const confPath = join(ROOT, "src-tauri", "tauri.conf.json");
const cargoPath = join(ROOT, "src-tauri", "Cargo.toml");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
const current = pkg.version;

function nextVersion(cur, b) {
  if (/^\d+\.\d+\.\d+$/.test(b)) return b;
  const [M, m, p] = cur.split(".").map(Number);
  if (b === "patch") return `${M}.${m}.${p + 1}`;
  if (b === "minor") return `${M}.${m + 1}.0`;
  if (b === "major") return `${M + 1}.0.0`;
  fail(`Versão inválida: "${b}" (usa 1.2.3, patch, minor ou major)`);
}
const version = nextVersion(current, bump);
const tag = `v${version}`;

// --- Verificações -----------------------------------------------------------
step(`Versão ${current} → ${version}`);
if (!existsSync(KEY)) fail(`Não encontrei a chave de assinatura em ${KEY}`);
try {
  out("gh", ["auth", "status"]);
} catch {
  fail("O GitHub CLI não tem sessão iniciada (gh auth login)");
}
const branch = out("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
if (branch !== "main") fail(`Estás no ramo "${branch}"; os lançamentos fazem-se no main`);
if (out("git", ["tag", "--list", tag])) fail(`A tag ${tag} já existe`);
const pending = out("git", ["status", "--porcelain"]);
if (pending) console.log(`  Alterações por gravar (vão no commit da versão):\n${pending.replace(/^/gm, "    ")}`);

// --- 1. Versão ----------------------------------------------------------------
pkg.version = version;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
const conf = JSON.parse(readFileSync(confPath, "utf8"));
conf.version = version;
writeFileSync(confPath, JSON.stringify(conf, null, 2) + "\n");
const cargo = readFileSync(cargoPath, "utf8").replace(/^version = "[^"]+"/m, `version = "${version}"`);
writeFileSync(cargoPath, cargo);

// --- 2. Testes ----------------------------------------------------------------
step("Testes");
run("npm", ["test"]);

// --- 3. Build assinado ----------------------------------------------------------
step("A compilar o instalador (demora uns minutos)");
run("npx", ["tauri", "build"], {
  TAURI_SIGNING_PRIVATE_KEY: readFileSync(KEY, "utf8"),
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "",
});

const nsisDir = join(ROOT, "src-tauri", "target", "release", "bundle", "nsis");
const setup = readdirSync(nsisDir).find((f) => f.endsWith(`_${version}_x64-setup.exe`));
if (!setup) fail(`Não encontrei o instalador da versão ${version} em ${nsisDir}`);
const sigFile = join(nsisDir, `${setup}.sig`);
if (!existsSync(sigFile)) fail("O instalador não foi assinado (falta o .sig)");

// --- 4. latest.json -------------------------------------------------------------
// Nome sem espaços: o GitHub trocaria os espaços por pontos e o link deixava de bater.
const assetName = `MultiscreenPlayer_${version}_x64-setup.exe`;
const outDir = join(ROOT, "release-out");
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir);
copyFileSync(join(nsisDir, setup), join(outDir, assetName));
const latest = {
  version,
  notes: notes || `Versão ${version}`,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature: readFileSync(sigFile, "utf8").trim(),
      url: `https://github.com/${REPO}/releases/download/${tag}/${assetName}`,
    },
  },
};
writeFileSync(join(outDir, "latest.json"), JSON.stringify(latest, null, 2));
writeFileSync(join(outDir, "notes.md"), latest.notes);

// --- 5. Git ---------------------------------------------------------------------
step("Commit, tag e push");
out("git", ["add", "-A"]);
if (out("git", ["status", "--porcelain"])) out("git", ["commit", "-m", `Versão ${version}`]);
out("git", ["tag", "-a", tag, "-m", `Versão ${version}`]);
run("git", ["push", "origin", "main", "--follow-tags"]);

// --- 6. Release -----------------------------------------------------------------
step("A publicar a Release no GitHub");
run("gh", [
  "release", "create", tag,
  `"${join(outDir, assetName)}"`,
  `"${join(outDir, "latest.json")}"`,
  "--repo", REPO,
  "--title", `"Versão ${version}"`,
  "--notes-file", `"${join(outDir, "notes.md")}"`,
]);

console.log(`\n✔ Versão ${version} publicada: https://github.com/${REPO}/releases/tag/${tag}`);
console.log("  As apps instaladas atualizam-se da próxima vez que abrirem.\n");
