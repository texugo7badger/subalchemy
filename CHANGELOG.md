# Changelog

Datas em formato ISO (AAAA-MM-DD). Estrutura inspirada em Keep a Changelog.

## [0.1.2] - 2026-12-07

Geração de integração com o PC: ícone do app, autostart opcional e visibilidade
de RAM. Nada aqui é automático — o autostart nasce **desligado** (opt-in).

### Adicionado

- **Ícone do app em qualquer sistema.** `scripts/make-icons.ts` gera
  `desktop/icons/` (`.ico` para Windows, `.icns` para macOS, PNGs 16–512 para
  Linux/web) a partir da insígnia da caldeira dourada — a mesma marca, sem um
  segundo logo.
- **Instalação desktop:** `desktop/install.sh` (Linux), `desktop/install.ps1`
  (Windows), `desktop/install-macos.sh` (macOS) + scripts de desinstalação;
  copiam o binário, aplicam o ícone e registram o app.
- **Autostart opt-in (padrão OFF).** `POST /api/system/autostart`
  `{"enabled":true|false}` cria/remove o registro de inicialização
  (`~/.config/autostart/subalchemy.desktop` no Linux; equivalentes nos outros
  sistemas). Nunca é ativado silenciosamente; desabilitar remove o arquivo.
- **Card Sistema na tela de configuração** (pt-BR e `/en`): estado do autostart
  com toggle, nome do processo, plataforma e **RSS em MB** medido em tempo real
  (`process.memoryUsage().rss` via `GET /api/system/status`).
- **Nome de processo `subalchemy`** em qualquer sistema
  (`src/runtime/processName.ts` — verificado via `ps -o comm` e
  `/proc/<pid>/stat`).

### Verificado

- `bun run typecheck` limpo · `bun test` verde (250 testes, 1654 expect).
- RSS medido: **44,5 MB** (amostras 43,0–44,8; cross-check `ps` = 44,8 MB),
  heap 3,3 MB — evidência em `evidence/system-verify.json`.
- Autostart: criar/remover em HOME isolado; HOME real intacto; padrão OFF.

## [0.1.1] - 2026-12-06

Hotfix da instalação local: o modal do Stremio falhava com
`Failed to get addon manifest ... Load failed` porque o deep link `stremio://`
era enviado para um servidor desktop HTTP puro (o Stremio força HTTPS) e o
host `localhost` numa TV aponta para a própria TV, não para o PC.

### Corrigido

- **`POST /api/install-url` não emite mais `stremio://` em origens HTTP.**
  Origens HTTP retornam URLs de manifesto copiáveis no modo `http-copy`; o
  deep link `stremio://<host>/<config>/manifest.json` só aparece em origens
  HTTPS públicas reais (modo `https-deeplink`). O fluxo VPS/HTTPS continua
  idêntico ao de antes.
- **URL Desktop e URL LAN/TV explícitas:** `desktopUrl` usa
  `http://127.0.0.1:<porta>` (nunca `localhost`); `lanUrl`/`lanUrls` vêm do
  ranking de IPs privados (`lanUrls()`); `https://localhost` na base é
  rebaixado para `http://`.
- **QR da URL LAN, nunca localhost:** o QR codifica a URL que a TV consegue
  alcançar; só cai para a URL desktop quando o servidor está preso em
  loopback (aviso `local-only` na UI).
- **UI copy-first:** card de instalação mostra os campos copiáveis
  (desktop/LAN) em HTTP; botão de deep link só quando há HTTPS público.
  `installUrl` volta `null` em HTTP para o cliente nunca tentar o link
  proibido.

### Adicionado

- `tests/install-url.test.ts` cobre os três modos (`https-deeplink`,
  `http-copy`, `local-only`) e as garantias de QR/host.
- Checagem `install-local` em `release/verification.json` prova o caminho
  HTTP no binário compilado.

## [0.1.0] - 2026-12-06

Reescrita completa do SubAlchemy a partir do zero — do runtime legado para a
stack nova, com o mesmo compromisso de matching de qualidade.

### Adicionado

- **Runtime novo:** Bun 1.x + TypeScript estrito + Hono + `Bun.serve`; imports
  estáticos (seguro para `bun build --compile`); testes com `bun:test`; sem
  Express/axios — `fetch` + `AbortSignal`.
- **5 provedores de legenda:** OpenSubtitles, AnimeTosho, SubDL, SubSource e
  Wyzie, com gerenciador, deadline por request e fallback silencioso.
- **Motor SRT:** conversão VTT/ASS/SSA/ZIP/XZ/GZ → SRT limpo em tempo real,
  com validação de cues, retiming de FPS e remoção de anúncios sem apagar
  diálogo.
- **Matching preservado e ampliado:** rejeição dura de episódio errado, offset
  do primeiro cue ≤ 180 s, razão de duração 0,45–1,30, escore de episódio
  dominante, penalidade SDH, 23+ variantes de idioma (incl. pt-br, pt-pt,
  pob, ptg), inglês como fallback apenas quando nenhum idioma pedido existe.
- **Resultado por idioma:** a melhor legenda é devolvida para cada idioma
  pedido (até 3), não apenas uma única.
- **Servidor desktop LAN:** o mesmo binário roda em Windows/Linux/macOS como
  servidor em primeiro plano (sem serviço, sem tray, sem daemon); TV e
  Stremio acessam pela LAN com headers seguros para Tizen/Android TV.
- **Kit VPS:** Dockerfile + docker-compose (Caddy e WARP opcionais) +
  `deploy/update-vps.sh` idempotente com health check e rollback.
- **Identidade visual nova:** observatório cósmico navy/violeta, selo circular
  com anel dourado #F0B429, caldeirão + chapéu de feiticeiro + fumaça, e a
  trilha VTT/ASS/SSA → SRT; Space Grotesk auto-hospedada, tema escuro com
  três camadas de elevação, WCAG AA.
- **i18n:** locale em inglês em `/en` e `/en/configure` (padrão continua
  pt-BR, com seletor PT | EN).
- **Kit de release:** `scripts/release.ts` (manifesto de atualização com
  sha256 por artefato, att archives tar.gz/zip), `scripts/publish-repo.sh`
  (dry-run por padrão), `docs/UPDATE.md`, `docs/MIGRATION.md` e o payload de
  submissão em `release/stremio-submission.json`.

## [0.0.x] — legado

A versão anterior (Node/CommonJS) permanece no repositório antigo como
histórico; ver `docs/MIGRATION.md`.
