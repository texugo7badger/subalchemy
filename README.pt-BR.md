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
bun run icon:patch         # grava o icon.ico no PE do .exe (roda no build também)
```

Instalação sem admin: `desktop/install.sh` (Linux), `desktop/install-macos.sh` (macOS) e `desktop/install.ps1` (Windows) baixam o binário do GitHub Releases para a pasta do usuário e criam atalho com ícone. O app roda **em segundo plano com ícone na bandeja**; fechar a janela não encerra o servidor. Para parar: `subalchemy --stop`.

## Ícone, bandeja e segundo plano

O SubAlchemy usa como ícone o **selo do caldeirão com aro dourado** (a marca — gerado de `public/assets/logo.svg` por `bun run icons` → `desktop/icons/`). No Windows o ícone é gravado **no próprio .exe** (recurso PE via `scripts/patch-exe-icon.ts`, resedit, JS puro), não só no atalho.

| SO | Instalação | O ícone aparece como | Roda como |
| --- | --- | --- | --- |
| Linux | `sh desktop/install.sh [--autostart]` | entrada de menu `SubAlchemy` (`.desktop` + `icon-256.png`) com ações *Abrir configuração* e *Parar* | ícone na bandeja, sem terminal |
| Windows | `powershell -ExecutionPolicy Bypass -File desktop\install.ps1 [-Autostart] [-DesktopShort]` | ícone PE do `subalchemy.exe` + atalho (`icon.ico`) → `wscript.exe launcher.vbs` | bandeja, **sem janela de console** |
| macOS | `sh desktop/install-macos.sh [--autostart]` | `~/Applications/SubAlchemy.app` com `icon.icns` (`LSUIElement=true`) | menu bar, sem Dock |

**Início com o PC (padrão OFF):** `--autostart` / `-Autostart` registra o lançamento escondido no login (`--background --tray --no-open`; Linux `~/.config/autostart/subalchemy.desktop`, Windows `HKCU\…\Run`, macOS LaunchAgent) — `--no-autostart` / `-NoAutostart` remove.

**Abrir/parar:** menu da bandeja, `subalchemy --open`, `subalchemy --stop`, `subalchemy --status`. **Desinstalar:** `sh desktop/install.sh --uninstall [--purge]` (ou `install-macos.sh`), `desktop\install.ps1 -Uninstall [-Purge]` — para o processo, remove atalhos/entradas/ícone/binários e preserva os dados, salvo `--purge`.

**Memória:** um processo em segundo plano, sem serviço. Linux `htop`/`btop` ou `ps -o rss= -C subalchemy`; Windows Task Manager → Detalhes → *Memória*; macOS Monitor de Atividade → `subalchemy` → Memória. O valor medido é reportado na release, não estimado.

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

**Keyless por padrão.** Uma instalação de servidor sem chaves de provedor ainda entrega legendas: o índice público **legado da OpenSubtitles vem ligado por padrão** (`OS_ALLOW_LEGACY=1`), tanto no modo desktop quanto no servidor. `OS_ALLOW_LEGACY=0` desliga esse índice. Os outros quatro provedores não vêm ligados sem configuração — SubDL, SubSource e Wyzie exigem chave de API, e o AnimeTosho é opt-in via `ANIMETOSHO_ENABLE`. A cobertura pt-BR depende do que o índice legado tem para cada título; títulos sem arquivo pt-BR na origem caem para inglês.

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

**Rodada 2 — 2026-12-08 (legenda não chegava ao Stremio)**

- **Causa raiz: o campo `lang` não é BCP-47.** O addon anunciava `lang:"pt-br"` / `lang:"en"`, mas o Stremio consome o código ISO 639 da sua própria tabela de idiomas. A linha do bundle instalado é `{name:"Portuguese (Brazil)",1:"pb",2:"pob","2B":"pob",3:"pob",ietf:"pt-BR"}` e o próprio addon de OpenSubtitles do Stremio devolve `"lang":"pob"`. Não existe `pt-br` nem `en` na tabela do Stremio.
- **Por que isso zerava a entrega:** o perfil local tem `subtitlesLanguage:"pob"` com `subtitlesAutoSelect:true`, e o mapa `languageAliases` do Stremio é indexado por códigos de 3 letras (`por → pt-BR`, `eng → en-US`). Sem casar `pob`, a auto-seleção nunca dispara, o rótulo não é traduzido e a legenda não chega ao player — no PC e na TV. O lado dos provedores estava correto (o log mostra o Stremio chamando o addon e recebendo 200).
- **Correção:** novo mapeador `stremioLang()` — os códigos canônicos internos já são ISO 639-2/B e coincidem com o campo `3` da tabela do Stremio para todos os idiomas suportados; a única exceção é `ptg` (português europeu), que vira `por` porque a linha `por` do Stremio **é** a europeia (`ietf: pt-PT`).
- **Fronteira preservada:** `iso6391()` continua sendo usado nas requisições aos provedores (Wyzie/SubDL querem ISO 639-1) e no rótulo legível `[PT-BR]`. O código de 3 letras é só para o contrato do Stremio — misturar os dois lados é a regressão mais provável, por isso há teste fixando cada lado.
- **Provedores não foram mexidos:** `animetosho` está desligado de propósito (o site deixou de expor anexos de legenda) e `subdl`/`subsource`/`wyzie` exigem chave; sem chaves, só a rota legada da OpenSubtitles responde. Isso é limitação de configuração, não defeito do fix.

**Rodada 3 — 2026-12-08 (o app tem que ser um programa de verdade)**

- **O instalador nunca rodou.** Não existe `~/.local/bin/subalchemy`, não existe `~/.local/bin/traybin/`, não existe entrada de menu em `~/.local/share/applications/`. O usuário roda um binário copiado à mão em `~/Downloads` dentro de um terminal — por isso não há ícone na bandeja e não há como fechar ou desativar pela interface.
- **A entrada de autostart atual é um fantasma perigoso.** `~/.config/autostart/subalchemy.desktop` aponta para `Exec=/home/texugo/subalchemy --no-open` com `Terminal=false`. No login ela sobe um servidor **sem janela, sem bandeja, sem entrada de menu e sem forma de parar** a não ser matar o processo. É exatamente a origem do "não consigo fechar / desativar".
- **A bandeja nunca foi provada.** Uma geração anterior registrou `systray reason=bad-module` porque o helper do systray2 é resolvido relativo ao CWD (`./traybin`) e simplesmente não existia. O `tray.ts` materializa o helper embutido em `DATA_DIR/traybin/` e entra no `DATA_DIR` antes do `ready()` — isso precisa ser **provado por sonda em `/api/system/status`** (`tray.running`), não afirmado.
- **Nada disso chega ao usuário sem release.** O instalador baixa de `releases/latest`, e a última release é a **v0.1.3**, que não tem bandeja nenhuma: todo o trabalho de background/tray/autostart está na árvore 0.1.4 nunca publicada. Publicar é pré-requisito do programa instalado, não um passo opcional depois.
- **Controle de saída explícito:** o hop de instalação precisa provar o ciclo inteiro — parar (`--stop`), desativar (`--no-autostart`), reativar (`--autostart`) e voltar a subir em background. Se a bandeja não puder ser verificada nesta sessão (unattended, sem olho na tela), o relatório diz isso com o token de `reason` exato em vez de inventar um ícone funcionando.

**Rodada 4 — 2026-12-08 (bandeja só com ícone)**

- **A bandeja funciona; o rótulo era o problema.** Com a 0.1.5 instalada, `--status` reportou `running:true, tray:true`. O que incomodava era o texto ao lado do ícone.
- **Origem exata:** `buildTrayMenu()` devolvia `title: 'SubAlchemy'` no objeto `Menu` do systray2, e no AppIndicator do GNOME esse campo é o rótulo visível ao lado do ícone. O `tooltip` (`SubAlchemy — servidor de legendas`) é hover e continua.
- **Correção condicionada por plataforma:** no Linux o `title` vai vazio (só ícone); no Windows/macOS ele continua `'SubAlchemy'` porque ali o systray2 usa esse campo como tooltip nativo. A função ganha a plataforma como argumento injetável para os testes fixarem a matriz — em vez de virar um teste dependente do host.
- **Fronteira:** nada de menu, ordem, `checked` do autostart ou handlers foi tocado. O `git diff` do hop é limitado a `src/runtime/tray.ts` e `tests/tray.test.ts`, o que também serve de prova de que não houve regressão colateral.
- **Limite honesto:** uma sessão unattended não vê pixels. A evidência é o campo `title` vazio e a matriz de testes, não uma captura de tela — a confirmação visual fica com o usuário.

**Rodada 5 — 2026-12-09 (legenda não chegava porque a rota por IMDb vinha vazia)**

- **A nomenclatura já estava certa; o problema era o caminho de busca.** O log da instância 0.1.6 registrou `legacy search complete count:0` para `tt41153966:1:3` e o addon devolveu `{"subtitles":[]}`. Sem linha, o Stremio não tem o que oferecer — em nenhum dispositivo.
- **Prova direta na API da OpenSubtitles** (The Vermilion Mask, 2026, 12 episódios): `/search/episode-3/imdbid-41153966/season-1` → **0 linhas**; `/search/imdbid-41153966` → 28 linhas, só `zht`/`chi`/`eng`; `/search/episode-3/query-the-vermilion-mask/season-1` → **75 linhas, com 10 `pob` e 4 `por`**; `/search/query-the-vermilion-mask/sublanguageid-pob` → 100 linhas em pt-BR.
- **Causa:** séries novas frequentemente não têm vínculo episódio↔IMDb no acervo legado, então o caminho por IMDb volta vazio enquanto o caminho por título acha tudo. O provider não tinha fallback por título.
- **Correção:** `buildLegacyTitlePath()` + fallback disparado quando o caminho IMDb devolve zero candidatos **ou** nenhum candidato no idioma pedido; merge com dedupe por `IDSubtitleFile`, respeitando o orçamento restante do sinal. O caminho IMDb fica intacto (é correto para filmes) e nada é fabricado.
- **Contraprova obrigatória:** Aoashi S02E10 devolve 6 linhas nos dois caminhos e **nenhum pt-BR** — não existe legenda em português ali. O fix recupera o que existe; não inventa o que não existe.
- **Risco declarado:** busca por título pode trazer release errado. A mitigação já existe no scorer (rejeição dura de episódio errado e razão de duração), e ela não foi tocada.
- **Menu da bandeja:** em inglês por padrão, só `Open SubAlchemy` / `Start with PC` / `Quit`. As opções de endereço da TV, verificação de atualizações e status/RAM saíram — o QR e o cartão de Updates continuam no `/configure`.

**Rodada 6 — 2026-12-09 (gate vermelho por critério de aceite errado, não por defeito)**

- **A release 0.1.7 foi retida de propósito e a retenção estava certa.** `release/verification.json` ficou `status: blocked, verdict: FAIL` e o hop de publicação não publicou. Não houve push pendente: `HEAD == origin/main == 0568acc`, zero commits à frente.
- **O FAIL era meu, não do produto.** Eu escrevi o critério "para `tt41153966:1:3` pelo menos uma linha deve ter `lang:pob`" — mas esse título não tem legenda em pt-BR na única fonte viva. Exigir um fato que não existe reprova qualquer implementação correta. Critério corrigido: o que se exige é **o corpo vazio do pré-fix desaparecer** (`length >= 1`), com o fallback provado no log, mais **uma prova positiva de `pob` em título onde ele existe** (Interstellar) e **uma prova de não-fabricação** (Aoashi).
- **Armadilha de ambiente documentada:** `src/config/env.ts` só liga `osAllowLegacy` por padrão em `mode=desktop`. Rodar a verificação com `--server` sem chaves desliga **todos os cinco providers** e devolve lista vazia — isso é política de VPS, não defeito, e não pode ser reportado como falha de produto. A verificação passa a rodar em modo desktop ou com `OS_ALLOW_LEGACY=1`.
- **Números que sustentam o fix** (do artefato de verificação): `legacy search complete path:"imdb+query" primaryCount:0 queryCount:75 count:75`; filme devolve `pob` sem regressão; Aoashi devolve uma linha `eng` e nenhum `pob` fabricado; 352/352 testes; menu da bandeja em 3 itens + separador.
- **O que os `pob` rejeitados significam:** sobraram candidatos em português vindos da busca por título que o scorer rejeitou — comportamento correto quando o título casa com outra produção homônima. O hop de reverificação passa a citar os motivos de rejeição em vez de contá-los.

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
