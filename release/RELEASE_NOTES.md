# Notas de release — SubAlchemy v0.1.9

**Data: 10/12/2026** · canal `stable` · addon `org.subalchemy.addon`

## O que mudou (pt-BR)

**Busca por título antes do episódio no AnimeTosho.** O provedor de anime
consulta primeiro a página do título (`q=<título>`) e casa os anexos do
episódio a partir dela, em vez de depender do caminho direto por episódio.
Medido no gate `evidence/animetosho-title-first-0.1.9.json` (**PASS**): a
página viva de Psyren expõe **11 âncoras de anexo do episódio 07 em pt-BR**,
todas mapeadas para `pob`, e um `.ass.xz` baixado converteu para **393 cues de
SRT limpo** com diálogo em português — o caminho antigo (`q=Psyren 1`)
devolvia **0 âncoras** e só uma linha `eng`.

**Guarda de episódio.** A seleção recusa arquivo de episódio errado. No gate
`evidence/anime-langs-0.1.9.json` (**PASS**), o `pob` servido para
`tt39181351:1:7` (Psyren S01E07) **não é** o arquivo do E06: sha256 distinto,
393 vs 386 cues e apenas ~2,6% de linhas em comum (só o cold-open) — o mesmo
vale para `eng` e `spa`.

**Dedupe de variantes.** Linhas que o usuário não consegue diferenciar (mesmo
`lang` + mesma identidade de release; marcadores `(Forced)`, `CC`, `SDH` e
`Hearing Impaired` são dobrados na identidade) não são emitidas em duplicata,
e a ordem final não depende da ordem de chegada dos provedores. No gate:
**0 chaves duplicadas em 7 respostas** verificadas.

**A cobertura de pt-BR depende da fonte.** A legenda `pob` aparece apenas
quando a fonte tem a legenda para aquele título. **Nem todo título tem
pt-BR** — nada aqui promete cobertura universal.

### Verificação

`bun run typecheck` limpo (exit 0) · `bun test` verde (**421 pass / 0 fail /
2692 expects / 25 arquivos**, 5,02s) · `bun run scripts/verify.ts` **5/5** ·
gates `evidence/animetosho-title-first-0.1.9.json` e
`evidence/anime-langs-0.1.9.json` (**verdict PASS** nos dois) · cinco alvos
reconstruídos com ícone do Windows aplicado (`build 5/5`) ·
`release/update-manifest.json` (**0.1.9**, 5/5 sha256+bytes) ·
`dist/checksums.txt` e `release/checksums.txt` regenerados dos binários
reais · `sha256sum -c dist/checksums.txt` **5/5 OK**.

### Atualização

Baixe o binário da sua plataforma em
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.9> e confira o
SHA-256 em `release/checksums.txt`. O addon não muda: mesma manifestação
`org.subalchemy.addon`, mesma URL — só a versão reportada sobe para 0.1.9.

---

# Release notes — SubAlchemy v0.1.9

**Date: 2026-12-10** · channel `stable` · addon `org.subalchemy.addon`

## What changed (English)

**AnimeTosho now searches title-first.** The anime provider queries the title
page (`q=<title>`) first and matches episode attachments from it, instead of
relying on the direct episode path. Measured on gate
`evidence/animetosho-title-first-0.1.9.json` (**PASS**): the live Psyren page
exposes **11 Brazilian Portuguese episode-07 attachment anchors**, all mapped
to `pob`, and one downloaded `.ass.xz` converted to **393 cues of clean SRT**
with Portuguese dialogue — the old path (`q=Psyren 1`) returned **0 anchors**
and a single `eng` row.

**Episode guard.** Selection refuses to serve the wrong episode's file. On
gate `evidence/anime-langs-0.1.9.json` (**PASS**), the `pob` served for
`tt39181351:1:7` (Psyren S01E07) is **not** the E06 file: distinct sha256,
393 vs 386 cues and only ~2.6% shared lines (cold-open only) — same holds for
`eng` and `spa`.

**Variant dedupe.** Rows a user cannot tell apart (same `lang` + same release
identity; `(Forced)`, `CC`, `SDH` and `Hearing Impaired` markers are folded
into identity) are no longer emitted twice, and final order no longer depends
on provider completion order. On the gate: **0 duplicate keys across 7
verified responses**.

**pt-BR coverage depends on the source.** The `pob` subtitle appears only when
the source has a subtitle for that title. **Not every title has pt-BR** —
nothing here promises universal coverage.

### Verification

`bun run typecheck` clean (exit 0) · `bun test` green (**421 pass / 0 fail /
2692 expects / 25 files**, 5.02s) · `bun run scripts/verify.ts` **5/5** ·
gates `evidence/animetosho-title-first-0.1.9.json` and
`evidence/anime-langs-0.1.9.json` (**verdict PASS** on both) · all five
targets rebuilt with the Windows icon applied (`build 5/5`) ·
`release/update-manifest.json` (**0.1.9**, 5/5 sha256+bytes) ·
`dist/checksums.txt` and `release/checksums.txt` regenerated from the real
binaries · `sha256sum -c dist/checksums.txt` **5/5 OK**.

### Updating

Grab your platform binary from
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.9> and check
its SHA-256 against `release/checksums.txt`. The addon is unchanged: same
`org.subalchemy.addon` manifest, same URL — only the reported version moves to
0.1.9.

---

# Notas de release — SubAlchemy v0.1.8

**Data: 09/12/2026** · canal `stable` · addon `org.subalchemy.addon`

## O que mudou (pt-BR)

**Legendas de anime voltam — AnimeTosho `.net`.** O provedor de anime usa o
host primário `animetosho.net` (fallback `.org`), baixa anexos **ASS e XZ** e
converte para **SRT limpo** no mesmo caminho das demais fontes. Medido ao vivo
em instância descartável (porta 7798): `tt15792808:2:10` (Aoashi) e
`tt9335498:1:1` (Demon Slayer) devolvem linha `lang:"pob"` — **8 dos 136
candidatos** desta consulta vêm só do `animetosho`, e o SRT servido passou em
todas as checagens (346 cues, 22.767 bytes, sem marcação de ASS, UTF-8 válido).

**A bandeja segue o idioma da interface.** Os rótulos passam a ser `Abrir
SubAlchemy` / `Iniciar com o PC` / `Sair` em pt-BR — e `Open SubAlchemy` /
`Start with PC` / `Quit` em inglês — conforme o idioma escolhido na tela de
configuração, em vez de fixos em inglês em qualquer locale.

**O trocador de idioma não entra em loop.** `/en/configure` →
`/configure?lang=pt-BR` → `/configure?lang=en` termina cada etapa no URL
certo com o cookie `sa_lang` correspondente (0 redirecionos ao trocar para
pt-BR, 1 ao voltar para `/en/configure`), e a preferência persiste nas
requisições seguintes.

**A cobertura de pt-BR depende da fonte.** A legenda `pob` aparece apenas
quando a fonte tem a legenda para aquele título. **Nem todo título tem
pt-BR** — nada aqui promete cobertura universal.

### Verificação

`bun run typecheck` limpo (exit 0) · `bun test` verde (**394 pass / 0 fail /
2620 expects / 23 arquivos**) · `bun run scripts/verify.ts` **5/5** · gate
`evidence/anime-e2e-0.1.8.json` (**verdict PASS**, 5/5 critérios: anime,
SRT, contrato de idioma, troca de idioma, build+testes) · cinco alvos
reconstruídos com ícone do Windows aplicado · `release/update-manifest.json`
(0.1.8, 5/5 sha256+bytes), `dist/checksums.txt` e `release/checksums.txt`
regenerados dos binários reais · `sha256sum -c dist/checksums.txt` **5/5 OK**.

### Atualização

Baixe o binário da sua plataforma em
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.8> e confira o
SHA-256 em `release/checksums.txt`. O addon não muda: mesma manifestação
`org.subalchemy.addon`, mesma URL — só a versão reportada sobe para 0.1.8.

---

# Release notes — SubAlchemy v0.1.8

**Date: 2026-12-09** · channel `stable` · addon `org.subalchemy.addon`

## What changed (English)

**Anime subtitles are back — AnimeTosho `.net`.** The anime provider uses the
primary host `animetosho.net` (fallback `.org`), downloads **ASS and XZ**
attachments and converts them to **clean SRT** on the same path as every other
source. Measured live on a throwaway instance (port 7798): `tt15792808:2:10`
(Aoashi) and `tt9335498:1:1` (Demon Slayer) both return a `lang:"pob"` row —
**8 of the 136 candidates** for that query come from `animetosho` alone — and
the served SRT passed every check (346 cues, 22,767 bytes, no ASS markup,
valid UTF-8).

**The tray follows the UI language.** Labels are now `Abrir SubAlchemy` /
`Iniciar com o PC` / `Sair` in pt-BR — and `Open SubAlchemy` / `Start with PC`
/ `Quit` in English — matching the language chosen on the configure screen,
instead of being pinned to English in every locale.

**The language switcher no longer loops.** `/en/configure` →
`/configure?lang=pt-BR` → `/configure?lang=en` ends each step on the right URL
with the matching `sa_lang` cookie (0 redirects switching to pt-BR, 1 coming
back to `/en/configure`), and the preference persists on subsequent requests.

**pt-BR coverage depends on the source.** The `pob` subtitle appears only when
the source has a subtitle for that title. **Not every title has pt-BR** —
nothing here promises universal coverage.

### Verification

`bun run typecheck` clean (exit 0) · `bun test` green (**394 pass / 0 fail /
2620 expects / 23 files**) · `bun run scripts/verify.ts` **5/5** · gate
`evidence/anime-e2e-0.1.8.json` (**verdict PASS**, 5/5 criteria: anime, SRT,
language contract, language switch, build+tests) · all five targets rebuilt
with the Windows icon applied · `release/update-manifest.json` (0.1.8, 5/5
sha256+bytes), `dist/checksums.txt` and `release/checksums.txt` regenerated
from the real binaries · `sha256sum -c dist/checksums.txt` **5/5 OK**.

### Updating

Grab your platform binary from
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.8> and check
its SHA-256 against `release/checksums.txt`. The addon is unchanged: same
`org.subalchemy.addon` manifest, same URL — only the reported version moves to
0.1.8.

---

# Notas de release — SubAlchemy v0.1.7

**Data: 09/12/2026** · canal `stable` · addon `org.subalchemy.addon`

## O que mudou (pt-BR)

**Recuperação pelo caminho do título quando o IMDb não devolve nada.** Quando
o caminho IMDb da OpenSubtitles retorna 0 resultados, o provider agora consulta
**por título/episódio** — `/search/episode-<n>/query-<slug>/season-<s>` ou
`/search/query-<slug>` — e **mescla os resultados sem duplicatas**. Medido ao
vivo: de **0 para 75 candidatos** no id `tt41153966:1:3` (o caminho legado roda
com `path:"imdb+query"`, `primaryCount:0`, `queryCount:75`).

**Menu da bandeja em inglês, 3 itens.** `Open SubAlchemy` / `Start with PC` /
`Quit`, com separador antes de `Quit`. Os rótulos são inglês por design em
qualquer locale — a bandeja não é superfície de tradução.

**A cobertura de pt-BR depende da fonte.** A legenda `pob` aparece apenas
quando a fonte tem a legenda para aquele título. **Nem todo título tem
pt-BR** — nada aqui promete cobertura universal.

### Verificação

`bun run typecheck` limpo (exit 0) · `bun test` verde (**365 pass / 0 fail /
2500 expects / 20 arquivos**) · prova ao vivo em instância descartável (porta
7799, `DATA_DIR` novo): `tt0816692` devolve `lang:"pob"` (positivo),
`tt15792808:2:10` não devolve `pob` (não-fabricação), `tt41153966:1:3`
responde HTTP 200 com 0 linhas de outro show e o log mostra o caminho de
título rodando · cinco alvos reconstruídos · `release/update-manifest.json`,
`dist/checksums.txt` e `release/checksums.txt` regenerados dos binários reais.

### Atualização

Baixe o binário da sua plataforma em
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.7> e confira o
SHA-256 em `release/checksums.txt`. O addon não muda: mesma manifestação
`org.subalchemy.addon`, mesma URL — só a versão reportada sobe para 0.1.7.

---

# Release notes — SubAlchemy v0.1.7

**Date: 2026-12-09** · channel `stable` · addon `org.subalchemy.addon`

## What changed (English)

**Title-path recovery when IMDb returns nothing.** When OpenSubtitles' IMDb
path returns 0 results, the provider now queries **by title/episode**
(`/search/episode-<n>/query-<slug>/season-<s>` or `/search/query-<slug>`) and
**merges the results without duplicates**. Measured live: **0 → 75
candidates** on id `tt41153966:1:3` (the legacy path runs with
`path:"imdb+query"`, `primaryCount:0`, `queryCount:75`).

**Tray menu in English, three items.** `Open SubAlchemy` / `Start with PC` /
`Quit`, with a separator before `Quit`. Labels are English by design in every
locale — the tray is not a translation surface.

**pt-BR coverage depends on the source.** The `pob` subtitle appears only when
the source has a subtitle for that title. **Not every title has pt-BR** —
nothing here promises universal coverage.

### Verification

`bun run typecheck` clean (exit 0) · `bun test` green (**365 pass / 0 fail /
2500 expects / 20 files**) · live proof on a throwaway instance (port 7799,
fresh `DATA_DIR`): `tt0816692` returns `lang:"pob"` (positive),
`tt15792808:2:10` returns no `pob` (non-fabrication), `tt41153966:1:3`
answers HTTP 200 with 0 wrong-show rows and the log shows the title path
running · all five targets rebuilt · `release/update-manifest.json`,
`dist/checksums.txt` and `release/checksums.txt` regenerated from the real
binaries.

### Updating

Grab your platform binary from
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.7> and check
its SHA-256 against `release/checksums.txt`. The addon is unchanged: same
`org.subalchemy.addon` manifest, same URL — only the reported version moves to
0.1.7.

---

# Notas de release — SubAlchemy v0.1.6

**Data: 08/12/2026** · canal `stable` · addon `org.subalchemy.addon`

## O que mudou (pt-BR)

**A bandeja mostra apenas o ícone.** O texto ao lado do ícone (`SubAlchemy`)
na barra de status do GNOME era o rótulo do AppIndicator — chamativo e
estranho ao lado de todos os outros ícones. Esse rótulo saiu: no Linux
`buildTrayMenu()` agora envia `title: ''`. **O tooltip continua no hover**
(`SubAlchemy — servidor de legendas`) e, no Windows/macOS, o `title` continua
`SubAlchemy`, porque ali o mesmo campo é o tooltip nativo do sistema. O menu,
a ordem dos itens, o `checked` do autostart e os handlers não mudaram.

- **Só ícone no Linux.** `title: ''` no AppIndicator; o `tooltip` de hover
  permanece igual.
- **Windows/macOS intactos.** Lá `title` é o texto nativo do hover, então
  segue `SubAlchemy`.
- **A bandeja volta a subir no binário compilado.** `defaultCtor()` agora
  desembrulha o `default` aninhado que o `bun build --compile` cria em volta
  do systray2 — a causa do `bad-module` que derrubava a bandeja no executável
  publicado. É a correção que faltava na 0.1.5.

### Verificação

`bun run typecheck` limpo · `bun test` verde · `bun run scripts/verify.ts`
passa · cinco alvos reconstruídos · `release/update-manifest.json` e
`release/checksums.txt` regenerados dos binários reais · reinstalação nesta
máquina via `desktop/install.sh --autostart` (servidor respondendo em
`/healthz` e `/api/system/status` depois da troca) · evidência em
`evidence/tray-icon-only-ship.json`.

### Atualização

Baixe o binário da sua plataforma em
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.6> e confira o
SHA-256 em `release/checksums.txt`. O addon não muda: mesma manifestação
`org.subalchemy.addon`, mesma URL — só a versão reportada sobe para 0.1.6.

---

# Release notes — SubAlchemy v0.1.6

**Date: 2026-12-08** · channel `stable` · addon `org.subalchemy.addon`

## What changed (English)

**The tray is icon-only.** The word next to the icon in the GNOME status bar
was the AppIndicator label — loud and odd beside every other icon. It's gone:
on Linux `buildTrayMenu()` now sends `title: ''`. **The tooltip survives on
hover** (`SubAlchemy — servidor de legendas`), and on Windows/macOS `title`
stays `SubAlchemy` because there the same field *is* the native hover text.
The menu, item order, autostart check state and handlers did not change.

- **Icon only on Linux.** Empty AppIndicator label; hover tooltip unchanged.
- **Windows/macOS untouched.** `title` remains the native hover text.
- **The tray starts again in the compiled binary.** `defaultCtor()` unwraps
  the nested `default` that `bun build --compile` wraps around systray2 —
  the cause of the `bad-module` that killed the tray in the published
  executable. This is the fix the 0.1.5 release was missing.

### Verification

`bun run typecheck` clean · `bun test` green · `bun run scripts/verify.ts`
passes · all five targets rebuilt · `release/update-manifest.json` and
`release/checksums.txt` regenerated from the real binaries · reinstalled on
this machine with `desktop/install.sh --autostart` (server answering
`/healthz` and `/api/system/status` after the swap) · evidence in
`evidence/tray-icon-only-ship.json`.

### Updating

Grab your platform binary from
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.6> and check
its SHA-256 against `release/checksums.txt`. The addon is unchanged: same
`org.subalchemy.addon` manifest, same URL — only the reported version moves
to 0.1.6.

---

# Notas de release — SubAlchemy v0.1.5

**Data: 08/12/2026** · canal `stable` · addon `org.subalchemy.addon`

## O que mudou (pt-BR)

Duas coisas que você sente na hora.

**1) As legendas voltam a aparecer no Stremio.** O addon passou a anunciar os
códigos de idioma **nativos do Stremio** (`pob` para português do Brasil,
`eng` para inglês), em vez de `pt-br`/`en`. O Stremio compara o campo `lang`
da legenda com a própria tabela de idiomas e com a sua preferência
(`pob`); `pt-br` nunca casava — a legenda era encontrada no servidor mas não
chegava ao player. Agora chega, e a auto-seleção volta a funcionar no PC e na
TV. O português europeu (`ptg`) mapeia para `por`, que no Stremio é o
português de Portugal. As requisições aos provedores continuam em ISO 639-1
(`pt-br`, `en`) — o contrato deles é outro.

**2) O app agora é um programa de verdade.** Antes era um servidor que você
abria no terminal. Agora roda em segundo plano com **ícone na bandeja**
(status bar), abre e fecha pela bandeja, **liga junto com o PC** (opcional,
nunca ligado sozinho) e **se atualiza** — baixa, confere o SHA-256, valida
HTTPS e só instala com confirmação. É a geração de background/tray que nunca
havia sido publicada, a razão de você não ter ícone na barra de status.

- **Bandeja + segundo plano.** `--background --tray --no-open` sobem o app
  sem janela; o helper de bandeja vai embutido no binário (Linux, macOS,
  Windows). Em host sem `libappindicator` o app degrada de forma honesta: o
  servidor continua servindo as legendas e o motivo fica registrado.
- **Abrir/fechar pelo ícone.** O menu da bandeja abre a tela de configuração
  no navegador e encerra o processo sem deixar porta presa.
- **Autostart opt-in.** O toggle em *Sistema* liga/desliga "iniciar com o
  PC"; desligar remove o arquivo de autostart. Padrão desligado.
- **Atualização segura.** O app consulta `releases/latest/download/update-manifest.json`,
  baixa o binário da sua plataforma, confere o SHA-256 do próprio manifest,
  recusa URL não-HTTPS e só troca o binário com confirmação (rollback
  documentado).
- **Ícone do app em todo SO.** `icon.ico` (Windows, cunhado no PE e lido de
  volta para provar), `icon.icns` (macOS) e PNGs 16–512 px (Linux).

### Verificação

`bun run typecheck` limpo · `bun test` verde · `bun run scripts/verify.ts`
passa · builds 5/5 recusados do zero · `release/update-manifest.json` e
`release/checksums.txt` regenerados dos binários reais · smoke do linux-x64
servindo `lang: pob/eng` e carregando o helper de bandeja · evidência em
`evidence/release-0.1.5.json`.

### Atualização

Baixe o binário da sua plataforma em
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.5> e confira o
SHA-256 em `release/checksums.txt`. O addon Stremio não muda de URL: mesma
manifestação `org.subalchemy.addon`, mesma instalação — só a versão reportada
sobe para 0.1.5.

---

# Release notes — SubAlchemy v0.1.5

**Date: 2026-12-08** · channel `stable` · addon `org.subalchemy.addon`

## What changed (English)

Two things you notice immediately.

**1) Subtitles show up in Stremio again.** The addon now advertises
Stremio's **native language codes** (`pob` for Brazilian Portuguese, `eng`
for English) instead of `pt-br`/`en`. Stremio matches a subtitle row's `lang`
against its own language table and your preference (`pob`); `pt-br` never
matched — the subtitle was fetched server-side but never reached the player.
Now it does, and auto-select works on desktop and TV again. European
Portuguese (`ptg`) maps to `por`, which in Stremio is Portugal's Portuguese.
Provider requests stay ISO 639-1 (`pt-br`, `en`) — that contract is different.

**2) The app is a real desktop program now.** It used to be a server you
started in a terminal. Now it runs in the background with a **tray icon**
(status bar), opens and quits from the tray, **starts with your PC**
(opt-in, never enabled silently) and **updates itself** — downloads, verifies
SHA-256, enforces HTTPS and only installs on confirmation. This is the
background/tray generation that was never released — the reason you had no
status-bar icon.

- **Tray + background.** `--background --tray --no-open` start the app with
  no window; the tray helper ships inside the binary (Linux, macOS, Windows).
  On a host without `libappindicator` it degrades honestly: the server keeps
  serving subtitles and the reason is recorded.
- **Open/quit from the icon.** The tray menu opens the configure screen in
  your browser and stops the process without leaving the port held.
- **Opt-in autostart.** The *System* toggle turns "start with PC" on/off;
  turning it off removes the autostart file. Off by default.
- **Secure update.** The app checks `releases/latest/download/update-manifest.json`,
  downloads your platform binary, verifies the manifest's SHA-256, rejects
  non-HTTPS URLs and only swaps the binary on confirmation (rollback
  documented).
- **App icon on every OS.** `icon.ico` (Windows, stamped into the PE and read
  back to prove it), `icon.icns` (macOS) and 16–512 px PNGs (Linux).

### Verification

`bun run typecheck` clean · `bun test` green · `bun run scripts/verify.ts`
passes · all five targets rebuilt from scratch · `release/update-manifest.json`
and `release/checksums.txt` regenerated from the real binaries · linux-x64
smoke serving `lang: pob/eng` and loading the tray helper · evidence in
`evidence/release-0.1.5.json`.

### Updating

Grab your platform binary from
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.5> and check
its SHA-256 against `release/checksums.txt`. The Stremio addon URL is
unchanged: same `org.subalchemy.addon` manifest, same install — only the
reported version moves to 0.1.5.

---

# Notas de release — SubAlchemy v0.1.3

**Data: 07/12/2026** · canal `stable` · addon `org.subalchemy.addon`

## O que mudou

**v0.1.3 é a geração funcional:** a legenda aparece na TV, sem chave de API e
dentro do prazo de 10 s dos provedores. Nada aqui toca a camada visual.

- **Keyless é o padrão no desktop.** Filmes e séries voltam legenda sem
  nenhuma chave: o caminho legado da OpenSubtitles nasce ligado quando não há
  chave e o modo é desktop (`resolveAllowLegacy`). Escolha explícita e
  `OS_ALLOW_LEGACY` continuam mandando; VPS continua API-only. O toggle
  avançado *allowLegacy* não joga mais o usuário para 0 legendas.
- **Anime Kitsu funciona.** Os quatro formatos de id do Stremio são aceitos
  (`kitsu:<id>`, `kitsu:<id>:<ep>`, `kitsu:<id>:<season>:<ep>`,
  `kitsu-<id>`); `kitsu:<id>:<ep>` vira temporada 1 + episódio e a busca é
  por título na OpenSubtitles legada.
- **Slug legado com hífens.** `%20` na query redireciona 302 e volta vazio;
  o slug colapsa em hífens — `query-naruto-shippuden` devolve 20 resultados
  no ep. 1 e 8 no ep. 52 (medido ao vivo).
- **AnimeTosho degradado e desligado por padrão.** A fonte pública parou de
  servir anexos; em vez de gastar ~5 s do deadline para devolver 0, o
  provider nasce desligado com o motivo no health (`ANIMETOSHO_ENABLE=1`
  reativa).
- **Conexão da TV diagnosticável.** Card *Conexão da TV* mostra o último
  pedido recebido e o botão *Testar legenda* consulta as fontes de verdade —
  separa "a TV não chegou no servidor" de "os provedores retornaram 0".
- **Documentação honesta.** `docs/INSTALL.md`, `README.md` e
  `README.pt-BR.md` ganham o troubleshooting "TV sem legendas" (LAN nunca
  `localhost`, mesma Wi-Fi, TCP 7777, keyless, Kitsu, AnimeTosho) e dizem
  claramente: **nem todo título tem legenda** — sem promessa de cobertura.

### Verificação

`bun run typecheck` limpo · `bun test` verde (289 testes, 1859 expects, 0
falhas) · build desktop 5/5 · manifest e checksums (5/5) regenerados dos
binários reais · evidência em `evidence/functional-release.json`.

### Atualização

Baixe o binário da sua plataforma em
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.3> e confira o
SHA-256 em `release/checksums.txt`. O addon Stremio não muda: mesma
manifestação `org.subalchemy.addon`, mesma URL, mesma assinatura.

---

# Release notes — SubAlchemy v0.1.3

**Date: 2026-12-07** · channel `stable` · addon `org.subalchemy.addon`

**v0.1.3 is the functional generation** — subtitles actually reach the TV,
keyless, inside the 10 s provider deadline. The visual layer is untouched.

- **Keyless by default on desktop.** Movies and series return subtitles with
  no API key: the OpenSubtitles legacy path starts ON when there is no key
  and the mode is desktop. Explicit choice and `OS_ALLOW_LEGACY` still win;
  VPS stays API-only.
- **Kitsu anime works.** All four Stremio id shapes are accepted
  (`kitsu:<id>`, `kitsu:<id>:<ep>`, `kitsu:<id>:<season>:<ep>`,
  `kitsu-<id>`); the seasonless form maps to season 1 + episode and searches
  by title through OpenSubtitles legacy.
- **Hyphenated legacy slugs.** `%20` in the query 302-redirects to nothing;
  slugs collapse to hyphens (`query-naruto-shippuden` → 20 results at ep. 1,
  8 at ep. 52, measured live).
- **AnimeTosho degraded and off by default.** The public source stopped
  serving attachments; instead of burning ~5 s of the deadline for 0 results,
  the provider starts disabled with the reason in its health
  (`ANIMETOSHO_ENABLE=1` re-enables it).
- **TV connection is diagnosable.** The *TV connection* card shows the last
  request received and *Test subtitle* runs a real provider query — it
  separates "the TV never reached the server" from "the providers returned 0".
- **Honest docs.** `docs/INSTALL.md`, `README.md` and `README.pt-BR.md` gain
  the "TV shows no subtitles" troubleshooting (LAN URL never `localhost`,
  same Wi-Fi, TCP 7777, keyless mode, Kitsu, AnimeTosho) and state plainly:
  **some titles have no subtitle at all** — no coverage promises.

### Verification

`typecheck` clean · `bun test` green (289 tests, 1859 expects, 0 failures) ·
desktop build 5/5 · manifest and checksums (5/5) regenerated from the actual
binaries · evidence in `evidence/functional-release.json`.

### Updating

Grab your platform binary from
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.3> and check
its SHA-256 against `release/checksums.txt`. The Stremio addon is unchanged:
same `org.subalchemy.addon` manifest, same URL, same signature.

---

# Notas de release — SubAlchemy v0.1.2

**Data: 07/12/2026** · canal `stable` · addon `org.subalchemy.addon`

## O que mudou

**v0.1.2 é a geração de integração com o PC:** o SubAlchemy agora parece um
app de verdade no Windows, Linux e macOS — e você pode ver o que ele consome.

- **Ícone do app em qualquer sistema.** A insígnia da caldeira dourada vira
  `icon.ico` (Windows), `icon.icns` (macOS) e PNGs 16–512 (Linux), gerados por
  `scripts/make-icons.ts`. Mesma marca, nenhum segundo logo.
- **Autostart opcional (padrão OFF).** Um toggle no card *Sistema* da tela de
  configuração liga/desliga a inicialização junto com o PC. Nada é ativado em
  silêncio: desligar remove o arquivo de autostart; o default continua sendo
  não incomodar.
- **Visibilidade de RAM.** O card *Sistema* mostra o RSS real em MB, medido no
  momento da consulta (`process.memoryUsage().rss` via `GET /api/system/status`)
  e conferido contra `ps` — **44,5 MB medidos** (faixa 43,0–44,8; heap 3,3 MB).
- **Processo `subalchemy` em qualquer sistema.** O nome aparece assim no
  gerenciador de tarefas (`ps -o comm` e `/proc/<pid>/stat` verificados).
- **Instalação desktop:** `desktop/install.sh` (Linux), `desktop/install.ps1`
  (Windows) e `desktop/install-macos.sh` copiam o binário, aplicam o ícone e
  registram o app; `uninstall` reverte tudo.
- **Superfície bilingue:** pt-BR por padrão, inglês em `/en` — o card Sistema
  existe nos dois idiomas, sem chaves cruas de i18n e sem `https://localhost`.

### Identidade

Space Grotesk auto-hospedada, camadas escuras `#05060F` / `#0B0E1E` /
`#131A33`, um único acento dourado `#F0B429` (hover `#FFC94D`); violeto só
como atmosfera de fundo; `prefers-reduced-motion` respeitado.

### Verificação

`bun run typecheck` limpo · `bun test` verde (250 testes, 1654 expect) ·
binários dos 5 alvos reconstruídos · manifestos e checksums (5/5) regenerados a
partir dos artefatos reais · evidência completa em `evidence/system-verify.json`
e `release/verification.json`.

### Atualização

Baixe o binário da sua plataforma em
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.2> e confira o
SHA-256 em `release/checksums.txt`. O addon Stremio não muda: mesma
manifestação `org.subalchemy.addon`, mesma URL.

---

# Release notes — SubAlchemy v0.1.2

**Date: 2026-12-07** · channel `stable` · addon `org.subalchemy.addon`

**v0.1.2 is the PC-integration generation** — the app now looks native on
Windows, Linux and macOS, and you can see what it consumes.

- **App icon on any OS.** The gold-rimmed cauldron badge ships as `icon.ico`
  (Windows), `icon.icns` (macOS) and 16–512 px PNGs (Linux), generated by
  `scripts/make-icons.ts`. One mark, no second logo.
- **Opt-in autostart (default OFF).** A toggle in the *System* card of the
  configure screen turns startup-with-PC on or off. Never silently enabled;
  disabling removes the autostart file.
- **RAM visibility.** The *System* card shows real-time RSS in MB
  (`process.memoryUsage().rss` via `GET /api/system/status`, cross-checked
  against `ps`) — **measured 44.5 MB** (range 43.0–44.8; heap 3.3 MB).
- **Process named `subalchemy` on any OS** (verified via `ps -o comm` and
  `/proc/<pid>/stat`).
- **Desktop installers:** `desktop/install.sh` (Linux), `desktop/install.ps1`
  (Windows), `desktop/install-macos.sh` (macOS) — copy the binary, apply the
  icon, register the app; matching `uninstall` scripts revert everything.

### Verification

`typecheck` clean · `bun test` green (250 tests, 1654 expects) · all five
binaries rebuilt · manifest and checksums (5/5) regenerated from the actual
artifacts · full evidence in `evidence/system-verify.json`.

### Updating

Grab your platform binary from
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.2> and check its
SHA-256 against `release/checksums.txt`. The Stremio addon is unchanged.
