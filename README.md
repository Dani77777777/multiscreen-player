# Multiscreen Player

App desktop (Tauri 2 + Vue 3) para pôr vídeos e música do YouTube nos ecrãs de um evento,
sem andar com o browser e anúncios à frente de toda a gente.

- **Dois ecrãs de saída**, cada um no seu monitor e em ecrã inteiro: **Público** (o que todos veem) e **Retorno** (para quem está à frente).
- **Imagem de fundo** à escolha (a mesma nos dois), que aparece quando nada está a tocar e enquanto toca só música.
- **Cola um link** → a app descarrega com o **yt-dlp** (1080p, H.264) para a pasta que escolheres.
- Cada item escolhe **onde aparece** (Ambos / Público / Retorno) e se é **vídeo** ou **só música**.
- **Lista de reprodução** gravada, ou **"tocar logo que acabe de descarregar"** (se já estiver algo a tocar, fica a seguir).
- O som sai **só de um ecrã** (para não haver eco); os vídeos nos dois ecrãs mantêm-se sincronizados.

## Primeira utilização
1. Abre a app. Se faltarem ferramentas, carrega em **Instalar agora** (yt-dlp, ffmpeg e deno, ≈ 200 MB, para `%LOCALAPPDATA%\pt.igreja.multiscreen\bin`).
2. Em cima, escolhe o monitor de cada ecrã e carrega em **Mostrar**. **Identificar** mostra o nome em cada ecrã.
3. Em ⚙ **Definições ▸ Fundo dos ecrãs** escolhe a imagem.
4. Cola links, escolhe Vídeo/Só música e onde aparece, **Enter**.

Se os downloads começarem a falhar, **Definições ▸ Atualizar yt-dlp** (o YouTube muda muitas vezes).

## Atalhos
| Tecla | Ação |
|---|---|
| Enter | tocar o selecionado |
| Espaço | pausa / continuar |
| Esc | parar (volta ao fundo) |
| N | seguinte |
| ↑ ↓ (Alt+↑↓ move o item) | escolher na lista |
| ← → | recuar / avançar 5 s |
| B | ecrãs a preto |

Nos ecrãs: arrastar move a janela, duplo clique liga/desliga o ecrã inteiro.

## Desenvolvimento
```
npm install
npm run tauri dev     # app em desenvolvimento
npm test              # testes (Vitest)
npm run tauri build   # instaladores em src-tauri/target/release/bundle
```

## Lançar uma versão nova (atualiza todas as apps instaladas)
```
npm run release patch                    # 0.1.0 → 0.1.1
npm run release minor "O que mudou"      # o texto aparece nas notas da Release
npm run release 1.0.0
```
O script sobe a versão, corre os testes, compila e **assina** o instalador, faz commit + tag +
push e cria a Release no GitHub com o instalador e o `latest.json`. As apps instaladas, ao
abrir, leem `releases/latest/download/latest.json`, descarregam o instalador, confirmam a
assinatura e instalam-no sozinhas antes de abrir os ecrãs.

A chave privada de assinatura está em `%USERPROFILE%\.tauri\multiscreen-player.key` (fora do
repositório). **Guarda uma cópia de segurança**: sem ela não dá para publicar atualizações que
as apps já instaladas aceitem.

O instalador para dar a quem ainda não tem a app está em cada Release
(`MultiscreenPlayer_<versão>_x64-setup.exe`).

Estado (lista + definições) em `%APPDATA%\pt.igreja.multiscreen\multiscreen.json`, ou num
`multiscreen.json` ao lado do executável (modo portátil).

### Estrutura
- `src-tauri/src/screens.rs` — janelas Público/Retorno, monitores, ecrã inteiro
- `src-tauri/src/tools.rs` — instalar/atualizar yt-dlp, ffmpeg e deno
- `src-tauri/src/download.rs` — downloads com progresso por eventos
- `src-tauri/src/files.rs` — gravar/ler o estado
- `src/App.vue` + `src/components/` — janela Controlo
- `src/screen/ScreenView.vue` — vista dos ecrãs (fundo + vídeos com crossfade)
- `src/lib/playback.ts` — que ecrã mostra o quê e de onde sai o som (testado)
