# Changelog

Datas em formato ISO (AAAA-MM-DD). Estrutura inspirada em Keep a Changelog.

## [0.1.11] - 2026-12-14

### Adicionado

- **Guarda inbound de Host/Origin (SA-1).** O servidor agora valida o header
  `Host` contra uma allowlist (localhost, loopback/LAN literais, `BASE_URL`,
  `SA_ALLOWED_HOSTS` e hosts de deployment da Vercel) e responde **421** para
  domínios estranhos — fechando drive-by/DNS-rebinding contra o bind
  `0.0.0.0` do desktop. Em `/api/*`, `Origin` estrangeiro é **403**,
  requisições que alteram estado exigem `Origin` same-origin e
  `Sec-Fetch-Site: cross-site` é recusado. CORS `*` fica restrito às rotas do
  Stremio (`/manifest.json`, `/subtitles/*`, `/srt/*`). Escape:
  `SA_HOST_GUARD=0`. Testes em `tests/inbound-guard.test.ts`.
- **Confiança de proxy explícita (SA-5).** `X-Forwarded-Proto/Host/For` só são
  aceitos com `SA_TRUST_PROXY=1` ou `VERCEL=1`; no desktop/LAN direto o IP do
  limitador/telemetria vem do socket. O cookie `sa_lang` ganhou `HttpOnly` e
  `Secure` sob HTTPS confiável (SA-7).
- **GC do armazenamento de configs (SA-3).** TTL padrão de 90 dias
  (`CONFIG_TTL_DAYS`) e teto de 2000 arquivos (`CONFIG_MAX_FILES`), com
  evicção dos mais antigos por mtime no boot e periodicamente no save.
- **`/.well-known/security.txt`** (espelho RFC 9116, contato
  `contato@7badger.com`) e link no rodapé da landing.
- **Superfície pública mínima (SEC-04).** Em `mode=server` (Vercel/VPS),
  todas as rotas desktop-only `/api/system/*` (status com RSS/uptime,
  requests, selftest, update, autostart, open-logs, shutdown) respondem 404;
  ficam apenas `/healthz`, `/api/version`, `/api/providers` e o addon.
- **Template de produção corrigido (SEC-05/OPS-03).** `.env.production.example`
  agora usa as variáveis reais (`PORT=10000`, `BASE_URL`, `ENCRYPTION_KEY=`,
  `SA_*`, `CONFIG_*`) e documenta que o fallback desktop é `.master-key` 0600
  (nunca texto claro). `docker-compose.yml` default `0.1.11`.
- **Landing com verificação de checksum (SA-2).** Instruções de Windows,
  Linux e macOS baixam `checksums.txt` e verificam o SHA-256 antes de
  executar; o comando Docker deixou de apontar para uma imagem `:latest` não
  publicada e passa a construir a imagem do código-fonte.

### Verificado

- `bun run typecheck` exit 0; `bun test` **437 pass / 0 fail** (26 arquivos;
  baseline v0.1.10: 422 pass). Fixtures de zip bomb (201 entradas; razão
  >100:1) recusadas com `ZipBombError`.
- Updater: checksum SHA-256 já era obrigatório em `downloadUpdate`
  (`sha256_mismatch` coberto em `tests/updater.test.ts`); documentado em
  `docs/security.md` §6.
- Benchmarks vivos (headers/TLS/DNS) e sondas locais em
  `evidence/security-benchmarks-0.1.11.json`.

## [0.1.10] - 2026-12-14

### Corrigido

- **Formato em colchete simples no AnimeTosho.** Linhas como `eng [SRT]`,
  `ger [ASS]` e `tha [ASS]` não carregam o token de idioma com vírgula; o
  parser agora lê o colchete simples antes de cair na extensão do href. O
  `href` sem extensão não é mais rotulado como `ass` por engano. Fixture
  real de 6 linhas / **70 âncoras**; `bun run verify` fecha **422 testes**
  e **5/5** checagens de contrato.

### Nota operacional

- O install público `https://subalchemy.7badger.com/manifest.json` continua
  **indisponível** enquanto a origem responder 522. O caminho suportado é o
  servidor local/LAN; ver `docs/ORIGIN-522.md` e `docs/INSTALL-STREMIO.md`.

## [0.1.9] - 2026-12-10

### Adicionado

- **Busca por título antes do episódio no AnimeTosho.** O provedor consulta
  primeiro a página do título (`q=<título>`) e casa os anexos do episódio a
  partir dela, em vez de depender do caminho direto por episódio. Gate
  `evidence/animetosho-title-first-0.1.9.json` (**verdict PASS**): na página
  viva de Psyren, **11 âncoras de anexo do episódio 07 em pt-BR** — todas
  mapeadas para `pob` — e um `.ass.xz` baixado converteu para **393 cues de
  SRT limpo** com diálogo em português; o caminho antigo (`q=Psyren 1`)
  devolvia **0 âncoras** e só uma linha `eng`.

### Corrigido

- **Guarda de episódio.** A seleção não serve arquivo de episódio errado: no
  gate `evidence/anime-langs-0.1.9.json` (**verdict PASS**), o `pob` servido
  para `tt39181351:1:7` (Psyren S01E07) não é o arquivo do E06 — sha256
  distinto, 393 vs 386 cues e apenas ~2,6% de linhas em comum (só o
  cold-open), igualmente verificado para `eng` e `spa`.
- **Dedupe de variantes.** Linhas que o usuário não consegue diferenciar
  (mesmo `lang` + mesma identidade de release; marcadores `(Forced)`, `CC`,
  `SDH` e `Hearing Impaired` são dobrados na identidade) não são emitidas em
  duplicata, e a ordem final não depende mais da ordem de chegada dos
  provedores — módulo puro `src/matching/serving.ts` com
  `tests/serving-dedupe.test.ts`; o gate conta **0 chaves duplicadas em 7
  respostas**.

## [0.1.8] - 2026-12-09

### Adicionado

- **Legendas de anime via AnimeTosho `.net`.** O provedor de anime volta a
  servir anexos pelo host primário `animetosho.net` (fallback `.org`), baixa
  os formatos **ASS e XZ** e converte para SRT limpo no mesmo caminho das
  demais fontes. Medido na porta 7798 (instância descartável): `tt15792808:2:10`
  (Aoashi) e `tt9335498:1:1` (Demon Slayer) devolvem linha `lang:"pob"` — a
  lacuna de anime fecha com 8 candidatos `pob` vindo só do `animetosho` de um
  total de 136.

### Corrigido

- **A bandeja segue o idioma da interface.** Os rótulos passam a ser
  `Abrir SubAlchemy` / `Iniciar com o PC` / `Sair` em pt-BR (e `Open
  SubAlchemy` / `Start with PC` / `Quit` em inglês) conforme o idioma
  escolhido na tela de configuração — em vez de fixos em inglês em qualquer
  locale.
- **O trocador de idioma não entra em loop.** `/en/configure` →
  `/configure?lang=pt-BR` → `/configure?lang=en` termina cada etapa no URL
  certo com o cookie `sa_lang` correspondente (0 redirecionos ao trocar para
  pt-BR, 1 ao voltar para `/en/configure`), e a preferência persiste em
  requisições seguintes.

## [0.1.7] - 2026-12-08

### Alterado

- **Menu da bandeja em inglês e enxuto: apenas Abrir / Iniciar com o PC /
  Sair.** Os rótulos passam a ser `Open SubAlchemy`, `Start with PC` e `Quit`
  em qualquer locale — sem i18n e sem fallback pt-BR — nesta ordem, com o
  divisor `<SEPARATOR>` antes de `Quit`. Saíram *Copiar endereço da TV*,
  *Verificar atualizações* e *Status / RAM*, junto com os handlers de clique
  correspondentes, o helper `trayUpdateTitle()` e o argumento de update de
  `buildTrayMenu()` (a chamada em `startTray()` passa a plataforma). O ícone, o
  `title` do indicator e o `tooltip` não mudaram; o runtime de atualização, os
  endpoints `/api/system/update*` e o card *Updates* da web continuam iguais.

### Corrigido

- **A busca por título entra como fallback quando o caminho por IMDb vem
  vazio.** Séries novas muitas vezes não têm linhas ligadas ao IMDb no índice
  legado; agora o provedor OpenSubtitles consulta
  `/search/episode-<n>/query-<slug>/season-<s>` (ou `/search/query-<slug>`)
  quando o caminho `imdbid-` não devolve nada — ou nada no idioma pedido — e
  mescla os resultados sem duplicar arquivos, recuperando legendas em pt-BR
  (`pob`) que antes sumiam. Filmes que já funcionavam pelo IMDb continuam no
  caminho de sempre.

## [0.1.6] - 2026-12-08

### Alterado

- **A bandeja passa a mostrar só o ícone, sem o texto ao lado.** No Linux o
  campo `title` do menu do `systray2` vira o rótulo do AppIndicator do GNOME,
  então `buildTrayMenu()` agora envia `title: ''` nessa plataforma; o
  `tooltip` (`SubAlchemy — servidor de legendas`) continua igual e é o texto
  do hover. Windows/macOS mantêm `title: 'SubAlchemy'` porque ali o mesmo
  campo é o tooltip nativo. O menu, a ordem dos itens, o `checked` do
  autostart e os handlers não mudaram.

## [0.1.5] - 2026-12-08

Duas mudanças que o usuário sente na hora: a legenda volta a aparecer no
Stremio e o app passa a ser um programa de desktop de verdade (bandeja,
segundo plano, autostart opt-in, autoatualização). Esta é a geração de
background/tray que nunca havia sido publicada.

### Adicionado

- **Programa de desktop com ícone na bandeja (status bar).** O app roda em
  segundo plano (`--background --tray --no-open`), abre e fecha pelo menu da
  bandeja e não deixa porta presa ao encerrar. O helper de bandeja
  (`systray2`) vai embutido no binário via `src/generated/tray.ts` para
  Linux, macOS e Windows; em host sem `libappindicator` degrada de forma
  honesta (servidor continua servindo, motivo registrado).
- **Autostart opt-in.** O toggle em *Sistema* liga/desliga "iniciar com o
  PC"; padrão desligado, desligar remove o arquivo de autostart.
- **Autoatualização segura.** Consulta
  `releases/latest/download/update-manifest.json`, baixa o binário da
  plataforma, confere o SHA-256, recusa URL não-HTTPS e só troca o binário
  com confirmação (rollback documentado).
- **Ícone do app em todo SO.** `icon.ico` (Windows, cunhado no PE e lido de
  volta), `icon.icns` (macOS) e PNGs 16–512 px (Linux).

### Corrigido

- **As legendas passam a usar os códigos de idioma nativos do Stremio
  (`pob`, `eng`), restaurando a auto-seleção no PC e na TV.** O addon emitia
  BCP-47 (`pt-br`, `en`) no campo `lang` de cada linha de legenda. O Stremio
  compara esse campo com a tabela de idiomas dele (`pob`, `eng`, `spa`, …) e
  com `settings.subtitlesLanguage = "pob"`; `pt-br` nunca casava, então a
  legenda encontrada não chegava ao player. `src/routes/subtitles.ts` e o
  autoteste em `src/routes/system.ts` agora usam `stremioLang()`
  (`src/matching/languages.ts`), incluindo `ptg` → `por` (o `por` do Stremio
  é o português europeu, `ietf: pt-PT`).
- **Requisições aos provedores permanecem em ISO 639-1** (`pt-br`, `en`):
  `src/providers/wyzie.ts` e `src/providers/subdl.ts` não mudaram; o contrato
  upstream é outro e está pinado por teste de regressão.

### Adicionado (testes)

- `tests/stremio-lang.test.ts` — mapeamento `stremioLang`, cobertura de todos
  os `SUPPORTED_LANGUAGES`, resposta configurada sem `pt-br`/hífen e
  regressão dos query strings dos provedores.

### Verificado

- `bun run typecheck` limpo · `bun test` verde · `bun run scripts/verify.ts`
  passa.
- Build desktop 5/5 · `release/update-manifest.json` e `release/checksums.txt`
  regenerados a partir dos binários reais · smoke do linux-x64 servindo
  `lang: pob/eng` · evidência em `evidence/release-0.1.5.json`.

## [0.1.3] - 2026-12-07

Geração funcional: a legenda precisa **aparecer na TV, sem chave e rápido**.
Este é o caminho filme/série/anime keyless — não a camada visual.

### Corrigido

- **Modo keyless é o padrão no desktop.** `resolveAllowLegacy`
  (`src/config/userConfig.ts`) virou a única fonte da verdade: sem chave da
  OpenSubtitles em modo desktop, o caminho legado nasce **LIGADO**; escolha
  explícita (`true`/`false`) e `OS_ALLOW_LEGACY` continuam vencendo; modo
  `server` continua API-only. Antes o toggle avançado nascia desligado e quem
  não tinha chave recebia **0 legendas** em `/subtitles/movie/…`.
- **IDs Kitsu do Stremio em quatro formatos.** `kitsu:<id>`,
  `kitsu:<id>:<ep>` (série sem temporada → temporada 1 + episódio),
  `kitsu:<id>:<season>:<ep>` e o legado `kitsu-<id>` são aceitos em
  `src/routes/subtitles.ts`. O regex antigo rejeitava `kitsu:1555:1` e o
  request da TV morria antes de buscar.
- **Busca legada da OpenSubtitles por título com slug de hífens.**
  `slugifyTitle` colapsa não-alfanuméricos em `-`; `%20` redireciona 302 e
  volta vazio. Confirmado ao vivo: `query-naruto-shippuden` → 20 resultados
  (ep. 1), 8 (ep. 52).
- **AnimeTosho degradado por padrão.** O scraping público morreu (a busca
  devolve 200 sem links de anexo); o provider nasce **desligado** com o
  motivo visível no health (`ANIMETOSHO_ENABLE=1` reativa) — em vez de
  queimar ~5 s do deadline por request para devolver 0.
- **Diagnóstico de conexão da TV.** Card *Conexão da TV* + botão *Testar
  legenda* (`Filme · The Matrix`, `Anime · Naruto Shippuden`) separam "a TV
  não chegou no servidor" de "os provedores retornaram 0"; o último pedido da
  TV fica visível e o log de requisições é redigido
  (`src/runtime/requestLog.ts`).

### Adicionado

- `tests/kitsu.test.ts`, `tests/providers-keyless.test.ts`,
  `tests/tv-diagnostics.test.ts` — cobrem os quatro formatos de id Kitsu, o
  default keyless e o caminho de diagnóstico da TV.
- Troubleshooting **"TV sem legendas"** em `docs/INSTALL.md`, `README.md` e
  `README.pt-BR.md`: URL de LAN (nunca `localhost`), mesma Wi-Fi, TCP 7777,
  modo keyless sem chaves, anime Kitsu por id de episódio, AnimeTosho
  degradado — e a promessa honesta de que **nem todo título tem legenda**.

### Verificado

- `bun run typecheck` limpo · `bun test` verde (**289 testes, 1859 expects,
  16 arquivos, 0 falhas**).
- `bun run build:desktop` 5/5 · `release/update-manifest.json` e
  `release/checksums.txt` regenerados a partir dos binários reais ·
  evidência em `evidence/functional-release.json`.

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
