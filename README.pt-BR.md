# SubAlchemy v0.1.0 — reconstrução do zero

**Português** · [English](README.md)

> "Reconstrução de um projeto meu já feito — mais otimizado, mantendo a qualidade das legendas — expandindo para VPS e addon no Stremio, com um programa instalável e simples que roda sem segundo plano no PC (Windows, Linux ou Apple). O PC vira o servidor para levar legendas completas para a TV e para o Stremio. Reformar o visual mantendo a mesma estética, inclusive logos. Deixar pronto o arquivo de atualização para a VPS e a submissão no stremio-addons.net."

## O que é

O SubAlchemy é um **addon de legendas do Stremio** que agrega 5 fontes (OpenSubtitles, AnimeTosho, SubDL, SubSource, Wyzie), converte VTT/ASS/SSA/ZIP/XZ/GZ em **SRT limpo** em tempo real e entrega com os headers que TVs Tizen/Android exigem. Nesta versão ele também é um **servidor local de um arquivo só**: o usuário abre o executável no PC, o app sobe em `localhost` + rede local, mostra QR/URL de instalação, e a TV/Stremio consome dali. O mesmo binário roda na VPS (Docker) e o pacote de release já sai pronto para o stremio-addons.net.

## Screenshots

| Landing (PT-BR) | Configuração (PT-BR) |
| --- | --- |
| [![Landing](docs/screenshots/landing-pt-BR-hero.png)](docs/screenshots/landing-pt-BR.png) | [![Configuração](docs/screenshots/configure-pt-BR-hero.png)](docs/screenshots/configure-pt-BR.png) |

Versões em inglês: [landing](docs/screenshots/landing-en.png) · [configure](docs/screenshots/configure-en.png). Os dois idiomas saem no mesmo binário: `/` e `/configure` em **pt-BR**, `/en` e `/en/configure` em **inglês**, com troca de idioma e cookie `sa_lang`.

## Stack e justificativa (uma linha por escolha)

- **Bun 1.x + TypeScript strict** — runtime único que executa TS, tem servidor HTTP, testes e `bun build --compile` para binário único em Windows/Linux/macOS.
- **Hono + `Bun.serve`** — roteamento leve e tipado, middleware de segurança e CORS sem o peso do Express.
- **Dependências 100% JS puro** (`fflate`, `chardet`, `iconv-lite`, `subsrt-ts`, `lzma`, `qrcode`) — elimina `lzma-native`/build C++ e garante o binário cruzado.
- **`bun build --compile` (cross-target)** — um executável por SO/arquitetura, sem instalador pesado, sem serviço, sem tray.
- **Assets embutidos via codegen** (`scripts/embed-assets.ts`) — o binário serve UI/logo/fonte sem depender de pasta externa.
- **Docker multi-stage (`oven/bun`) + Caddy** — VPS reproduzível, TLS automático, healthcheck e volume de dados.
- **Space Grotesk self-hosted (woff2)** — tipografia distintiva e offline-first, sem CDN de fonte.
- **`bun:test` + fixtures reais** — regressão de conversão, matching e protocolo sem infraestrutura extra.

## Arquitetura (alvo)

```
src/
  index.ts            CLI + modo desktop/servidor + lock + port fallback
  app.ts              montagem de rotas
  server.ts           Hono + Bun.serve + headers + estáticos
  config/             env, constantes, codec do config (AES-GCM + base64url)
  stremio/            manifest (id/signature preservados)
  routes/             manifest, subtitles, proxy /srt, api, configure, landing
  providers/          base, opensubtitles, animetosho, subdl, subsource, wyzie, manager
  meta/               cinemeta, kitsu
  converters/         detect, encoding, vtt, ass, zip, ads, validate, retime
  matching/           episode, score, select (1 melhor por idioma, até 3)
  cache/ store/       LRU, inflight, subtitle store, user config
  security/           ssrf, rate limit, headers, redact
  ui/                 landing + configure (pt-BR) + tokens
public/assets/        logo.svg, favicon.svg, app.css, app.js, fonte
desktop/              install.sh, install.ps1, uninstall.sh
scripts/              embed-assets, build-desktop, release, extract-page-styles
deploy/               Dockerfile, compose, Caddyfile, systemd, update-vps.sh
release/              stremio-submission.json, update-manifest.json, checklist
tests/                conversores, matching, rotas, fixtures
```

## Como rodar (desenvolvimento)

```bash
bun install
bun run start -- --no-open --port 7777   # http://127.0.0.1:7777/configure
bun test
bun run typecheck
```

## Como gerar instaladores

```bash
bun run build:desktop      # dist/subalchemy-{linux,darwin,windows}-{x64,arm64}
```

Instalação sem admin: `desktop/install.sh` (Linux/macOS) e `desktop/install.ps1` (Windows) baixam o binário do GitHub Releases para a pasta do usuário e criam atalho. O app roda em primeiro plano; fechar a janela encerra o servidor (sem segundo plano, sem serviço).

## Ícone e início com o PC

O SubAlchemy usa como ícone o **selo do caldeirão com aro dourado** (a marca — gerado de `public/assets/logo.svg` por `bun run icons` → `desktop/icons/`). Os instaladores aplicam o ícone e expõem um início com o PC **opcional** — padrão **DESLIGADO**, nunca ativado silenciosamente.

| SO | Instalação | O ícone aparece como | Processo |
| --- | --- | --- | --- |
| Linux | `sh desktop/install.sh [--autostart]` | entrada de menu `SubAlchemy` (`.desktop` + `icon-256.png`) | `subalchemy` |
| Windows | `powershell -ExecutionPolicy Bypass -File desktop\install.ps1 [-Autostart] [-DesktopShort]` | atalho no Menu Iniciar (e opcional na Área de Trabalho) com `icon.ico` | `subalchemy.exe` |
| macOS | `sh install-macos.sh [--autostart]` | `~/Applications/SubAlchemy.app` com `icon.icns` | `subalchemy` |

**Início com o PC (padrão OFF):** `--autostart` / `-Autostart` registra o lançamento no login (Linux `~/.config/autostart/subalchemy.desktop`, Windows `HKCU\…\Run`, macOS LaunchAgent) — `--no-autostart` / `-NoAutostart` remove. O próprio binário é dono dessas entradas (`src/runtime/autostart.ts`); o instalador só passa as flags.

**Memória:** é um processo em primeiro plano, sem daemon. O RSS fica visível onde você já olha — Linux `htop`/`btop` ou `ps -o rss= -C subalchemy`, Windows Task Manager → Detalhes → *Memória* (`Get-Process subalchemy | Select-Object @{n="RSS_MB";e={[math]::Round($_.WorkingSet64/1MB,1)}}`), macOS Activity Monitor → `subalchemy` → Memória. O valor medido é reportado na release, não estimado.

Para desinstalar (remove só caminhos nossos): `sh desktop/uninstall.sh [--purge]`, `powershell -File desktop\uninstall.ps1 [-Purge]`.

## Instalação local (HTTP)

O servidor local fala HTTP puro de propósito. O botão de deep link `stremio://` só aparece em origem **HTTPS real** (a VPS, com `BASE_URL=https://…`) — o Stremio converte `stremio://` em HTTPS, e o servidor local HTTP não consegue responder a esse fetch. Para instalar local, **copie o URL HTTP do manifest em vez de clicar no deep link**:

1. Rode o binário e abra `/configure`, escolha os idiomas e salve.
2. Copie o URL certo para cada aparelho — os dois aparecem na página:

| Aparelho | URL para copiar |
| --- | --- |
| Stremio desktop (no mesmo PC) | `http://127.0.0.1:<porta>/<config>/manifest.json` |
| TV ou outro aparelho | `http://<IP-LAN-do-PC>:<porta>/<config>/manifest.json` — também como QR (nunca `localhost`) |

3. **Stremio desktop:** Addons → **Adicionar addon** → cole o URL `http://127.0.0.1:…`.
4. **TV:** Stremio → **Addons** → **Instalar de URL** → cole o URL da LAN (ou escaneie o QR dele). PC ligado, TV e PC na mesma rede, e a porta TCP `<porta>` liberada no firewall do PC.

Se o Stremio mostrar **"Failed to get addon manifest from https://localhost:7777/… — Failed to fetch: Load failed"**, é exatamente esse problema de upgrade para HTTPS — veja o [FAQ](docs/FAQ.md#o-stremio-mostra-failed-to-get-addon-manifest-from-httpslocalhost7777-manifestjson--failed-to-fetch-load-failed). Passo a passo completo: [`docs/INSTALL.md`](docs/INSTALL.md).

O fluxo HTTPS/VPS não muda: com `BASE_URL=https://…` a página de configuração mostra o manifest HTTPS público e o deep link `stremio://` funciona como planejado.

## A TV não mostra nenhuma legenda? — diagnóstico

Separe os dois problemas antes de culpar os provedores: **a TV não chegou no
servidor** e **os provedores retornaram 0** são falhas diferentes.

1. **Instale com o URL da LAN, nunca `localhost`.** Na TV use
   `http://<IP-do-PC>:7777/<config>/manifest.json` — o card **Conexão da
   TV** em `/configure` mostra esse endereço e oferece QR. `localhost` na TV
   é a própria TV, não o PC.
2. **Mesma Wi-Fi e porta liberada.** PC e TV na mesma rede e firewall do PC
   permitindo **TCP 7777**.
3. **Use o card "Conexão da TV" e o botão "Testar legenda".** O card mostra
   o *último pedido da TV* recebido pelo servidor; **Testar legenda** faz uma
   consulta real nas fontes (`Filme · The Matrix`, `Anime · Naruto
   Shippuden`) sem abrir o Stremio. Se o teste passa no PC e o card continua
   *Nenhum pedido da TV*, a TV não está chegando no servidor — problema de
   rede/instalação, não de legenda. O log do servidor registra cada
   `/subtitles/...` (`subtitles_resolved` com contagens), nunca chaves.
4. **Modo keyless: filmes e séries sem chave de API.** Sem chave, o caminho
   legado da OpenSubtitles nasce **ligado por padrão no desktop** — o toggle
   avançado *allowLegacy* só precisa ser desligado para forçar modo
   API-only. Chaves de API **melhoram a cobertura**, mas não são
   obrigatórias.
5. **Anime (Kitsu): suportado por id de episódio** — `kitsu:<id>`,
   `kitsu:<id>:<ep>`, `kitsu:<id>:<season>:<ep>` — com busca por título na
   OpenSubtitles legada. O **AnimeTosho está degradado e desligado por
   padrão** (a fonte pública parou de servir anexos); `ANIMETOSHO_ENABLE=1`
   reativa, sem garantia de resultado.
6. **Cobertura é honesta: nem todo título tem legenda.** Se o card prova que
   a TV chegou e *Testar legenda* volta *nenhuma fonte devolveu legenda*,
   aquele título não tem legenda nas fontes atuais — troque de idioma ou
   adicione chaves de API para ampliar a busca. O addon não promete
   cobertura universal.

## VPS + Stremio (15/12)

```bash
cp .env.production.example .env.production
docker compose up -d --build
curl -fsS https://SEU_DOMINIO/healthz
# manifest público: https://SEU_DOMINIO/manifest.json
```

`docs/UPDATE.md` + `release/` + `deploy/update-vps.sh` formam o "arquivo de att": bump de versão, binários, checksums, `update-manifest.json`, `stremio-submission.json` e o passo a passo de submissão no stremio-addons.net. O `id` do addon continua `org.subalchemy.addon` e a assinatura `stremioAddonsConfig` é preservada exatamente, para atualizar instalações existentes.

## Decisões

Formato append-only: cada rodada acrescenta linhas abaixo; nada acima é reescrito.

**Rodada 1 — 2026-12-06 (plano de reconstrução)**

- **Reescrita, não fork:** o código antigo (`/home/texugo/Projects/subalchemy`) é referência de comportamento e qualidade; a nova base é TypeScript/Bun, sem copiar a estrutura CommonJS.
- **Stack Bun + Hono + binário único:** requisito "instalável e simples, Windows/Linux/Apple, sem segundo plano" elimina Docker no PC e favorece `bun build --compile`; a VPS usa o mesmo código em Docker.
- **Zero addons nativos:** `lzma-native` (único bloqueio de binário cruzado) é substituído por `lzma` puro; ZIP por `fflate`; gzip por `node:zlib`/`Bun.gunzipSync`.
- **WARP deixa de ser obrigatório:** OpenSubtitles usa a API oficial v1 com `Api-Key` (primária) e a API legada keyless como fallback apenas no desktop; `OS_PROXY_URL` cobre quem quiser proxy. Isso remove TUN/caps do Docker da VPS e o principal modo de falha em datacenter.
- **Qualidade preservada e ampliada:** matching estrito portado (episódio domina, rejeição dura de episódio errado, offset ≤180s, razão de duração 0,45–1,30, penalidade SDH), com bônus de retiming de FPS e remoção de anúncios sem apagar diálogo.
- **Legendas "completas":** em vez de devolver só 1 legenda, devolve a melhor por idioma solicitado (até 3), na ordem de prioridade do usuário; inglês só como fallback quando nenhum idioma pedido tem resultado.
- **Identidade visual preservada:** mesma alma (observatório azul-noite/violeta, medalhão circular com aro dourado, caldeirão + chapéu + fumaça, VTT/ASS/SSA → SRT), refeita em SVG escalável. Acento único **ouro alquímico `#F0B429`**; violeta só como atmosfera de fundo. Fonte **Space Grotesk** self-hosted.
- **PC como servidor por padrão:** modo desktop escuta `0.0.0.0` para a TV funcionar de primeira, exibe URL de LAN + QR; `--local-only` restringe a `127.0.0.1`. Sem tray, sem serviço, sem daemon.
- **Config no path:** `/<config>/manifest.json` com `v1.<iv>.<ciphertext>` (AES-256-GCM) quando `ENCRYPTION_KEY` existe; decodifica base64/base64url/JSON legado. Cookie `sa_uid` restaura o formulário.
- **Proxy Tizen-safe:** `/srt/:id.srt` com CORS, `application/x-subrip; charset=utf-8`, `nosniff`, `Content-Disposition`, cache imutável, ETag/304, gzip e **Range 206** (Tizen às vezes pede Range).
- **Segurança:** guarda SSRF (bloqueia IP privado/loopback/metadata + limite de bytes/redirects), rate limit por IP, CSP estrita na UI, chaves nunca logadas e persistidas com `0600`.
- **"Arquivo de att":** `release/` + `scripts/release.ts` + `deploy/update-vps.sh` + `docs/UPDATE.md` produzem o pacote versionado e a submissão pronta; `id` e assinatura do addon preservados.
- **Premissas (modo autônomo):** domínio padrão `https://subalchemy.7badger.com`; portas `7777` (desktop) e `10000` (VPS); pt-BR como idioma da interface; metadados do addon em inglês (padrão Stremio); sem autenticação de usuário na LAN nesta versão (documentado).

## Critérios de aceite

1. `bun install && bun run typecheck && bun test` verdes.
2. `bun run start -- --no-open --port 4317` responde `/healthz`, `/manifest.json` e `/configure` (200).
3. Binário Linux gerado e executável; scripts de build cruzado para os 5 alvos presentes.
4. Conversão correta de VTT, ASS, SSA, ZIP, GZ, XZ e SRT latin1; anúncios removidos; SRT final normalizado.
5. Matching rejeita episódio errado e lote; devolve até 3 idiomas.
6. `design-review.json` com overall ≥ 8 e nenhuma dimensão < 8.
7. `release/stremio-submission.json`, `release/update-manifest.json`, `docs/UPDATE.md` e `deploy/update-vps.sh` presentes e coerentes.

## Não-objetivos desta versão

- Conta de usuário/sincronização entre PCs (cada instalação é local).
- Transcrição/geração de legenda por IA (o foco é agregar/converter as fontes existentes).
- App mobile nativo; a UI é web local e responsiva.
- Substituir o player do Stremio; o addon só entrega legendas.

## Apoiar

O SubAlchemy é gratuito e MIT. Se ele salvou a sessão de cinema, dá para manter o caldeirão borbulhando:

<p>
  <a href="https://ko-fi.com/texugo7badger"><img alt="Ko-fi" src="https://img.shields.io/badge/Ko--fi-buy%20me%20a%20coffee-FF5E5B?logo=ko-fi&logoColor=white" /></a>
  <a href="https://livepix.gg/texugo7badger"><img alt="LivePix (PIX)" src="https://img.shields.io/badge/LivePix-PIX-00C2A8" /></a>
</p>

- **Ko-fi:** https://ko-fi.com/texugo7badger
- **LivePix (PIX):** https://livepix.gg/texugo7badger
- **GitHub:** https://github.com/texugo7badger

Doação é opcional e nunca bloqueia funcionalidade. Issues e pull requests são bem-vindos.

## Licença

MIT — veja [`LICENSE`](LICENSE). Feito com 🧪 por [@texugo7badger](https://github.com/texugo7badger).
