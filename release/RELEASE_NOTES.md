# Notas de release — SubAlchemy v0.1.1

**Data: 06/12/2026** · canal `stable` · addon `org.subalchemy.addon`

## O que mudou

**v0.1.1 é o hotfix da instalação local.** No v0.1.0 o modal do Stremio
mostrava `Failed to get addon manifest from https://localhost:7777/...`:
o addon gerava um deep link `stremio://`, o Stremio o convertia em HTTPS e o
servidor desktop é HTTP puro — e `localhost` numa TV significa a própria TV.

- **Instalação local sem HTTPS e sem adivinhação.** Em HTTP o servidor devolve
  URLs de manifesto copiáveis (`http-copy`): nada de `stremio://` onde o
  Stremio não pode usá-lo.
- **Duas URLs explícitas.** *URL Desktop* (`http://127.0.0.1:<porta>`, para
  Stremio no mesmo PC) e *URL LAN/TV* (`http://<ip-privado>:<porta>`, para a
  TV na rede de casa) — cada uma com botão de copiar.
- **QR da URL LAN, nunca localhost.** O QR aponta para o endereço que a TV
  consegue alcançar; se o servidor estiver preso em loopback, a UI avisa
  (`--lan`) em vez de gerar um QR quebrado.
- **Deep link só com HTTPS público real.** O fluxo VPS continua emitindo
  `stremio://<host>/<config>/manifest.json` exatamente como antes — apenas
  origens HTTPS públicas chegam lá.
- **Identidade preservada.** Space Grotesk auto-hospedada, camadas escuras
  `#05060F` / `#0B0E1E` / `#131A33` e o único acento dourado `#F0B429`;
  nenhum novo direcionamento de design.

### Verificação

`bun run typecheck` limpo · `bun test` verde (210+ testes, incluindo
`tests/install-url.test.ts` com os três modos) · 5/5 binários reconstruídos
(Bun 1.4.5, cross-target) · `release/verification.json` na versão 0.1.1 com a
checagem `install-local` rodando no binário compilado.

### English summary

v0.1.1 fixes local installation. The install modal no longer builds a
`stremio://` deep link on plain-HTTP desktop servers (Stremio forces those to
HTTPS, which fails). HTTP origins now return copy-first manifest URLs — a
Desktop URL (`http://127.0.0.1:<port>`) and a LAN/TV URL (`http://<private-ip>:<port>`)
plus a QR of the LAN URL (never `localhost`) — while the `stremio://` deep
link is reserved for real public HTTPS origins, so the VPS flow is unchanged.
Typecheck clean, 210+ tests green, 5/5 binaries rebuilt.

---

# Notas de release — SubAlchemy v0.1.0

**Data alvo: 15/12/2026** · canal `stable` · addon `org.subalchemy.addon`

---

## O que mudou

**SubAlchemy v0.1.0 é uma reescrita completa.** O addon agrega legendas de
cinco fontes — OpenSubtitles, AnimeTosho, SubDL, SubSource e Wyzie — e
converte VTT/ASS/SSA/ZIP/XZ/GZ em SRT limpo em tempo real, com os cabeçalhos
seguros para Tizen e Android TV.

- **Matching de qualidade preservado.** Episódio errado é rejeitado em duro,
  offset do primeiro cue ≤ 180 s, razão de duração 0,45–1,30, escore de
  episódio dominante, penalidade SDH e 23+ variantes de idioma
  (pt-br, pt-pt, pob, ptg...). Inglês só entra como fallback quando nenhum
  idioma pedido existe. A melhor legenda é devolvida **por idioma pedido**
  (até 3), não uma só.
- **Bilingue.** `/` e `/configure` em pt-BR (padrão), `/en` e `/en/configure`
  em inglês, com seletor PT | EN no cabeçalho, `hreflang` alternates
  (`pt-BR`, `en`, `x-default`) e paridade de 119 chaves de tradução por
  idioma — uma chave ausente vira erro de compilação, nunca texto cru na tela.
- **Mesmo binário, três mundos.** Windows, Linux e macOS como servidor local
  em primeiro plano (sem serviço, sem tray, sem daemon) — a TV e o Stremio
  usam pela LAN — e deploy em VPS com Docker.
- **Identidade visual nova.** Observatório cósmico navy/violeta, selo circular
  dourado #F0B429, caldeirão + chapéu de feiticeiro e a trilha
  VTT/ASS/SSA → SRT; Space Grotesk auto-hospedada, tema escuro com três
  camadas de elevação.
- **Compressão HTTP.** Respostas de texto/JSON (manifest, UI, listas) saem em
  gzip quando o cliente pede, com `Vary: Accept-Encoding`; o proxy de SRT
  continua com o gzip pré-comprimido da loja. Nenhuma chave de API aparece
  no log.
- **Auditoria limpa.** `bun audit`: 0 vulnerabilidade (72 pacotes) ·
  typecheck `tsc --noEmit` limpo · 210 testes passando, 0 falhando ·
  design-review geral 9/10 (piso 8).

---

## Como instalar no PC

O servidor roda em primeiro plano no seu PC — é você quem liga e desliga.

**Linux / macOS**

```sh
sh install.sh                      # baixa o binário do GitHub Releases
subalchemy                         # sobe em http://localhost:7777 e abre o navegador
```

**Windows (PowerShell)**

```powershell
.\install.ps1
subalchemy
```

**Manual:** baixe o binário da sua plataforma em
`https://github.com/texugo7badger/subalchemy/releases`, dê permissão de
execução e rode:

```sh
./subalchemy --open                      # padrão: abre o navegador
./subalchemy --local-only --port 4319    # só a máquina local, porta fixa
./subalchemy --lan                       # expõe para a TV na rede de casa
```

Flags úteis: `--no-open` (não abre navegador), `--lan` **ou** `--local-only`
(nunca os dois), `--port <n>`, `--data-dir <pasta>`. Para atualizar, baixe a
nova versão por cima da antiga e rode de novo — nada de serviço instalado.

---

## Como subir na VPS

Requisitos: Docker + Docker Compose no Linux. O deploy é idempotente, com
health check e rollback.

```sh
# 1. prepare o ambiente uma vez
cp .env.production.example .env.production   # preencha as chaves de API
$EDITOR .env.production

# 2. suba (ou atualize) — health check antes de considerar ok
./deploy/update-vps.sh                        # puxa a tag atual
./deploy/update-vps.sh --tag 0.1.0            # tag explícita
./deploy/update-vps.sh --build                # builda a imagem localmente

# 3. se algo der errado
./deploy/update-vps.sh --rollback
```

A imagem publicada é `ghcr.io/texugo7badger/subalchemy:v0.1.0`. O
`docker-compose.yml` já define o health check, e o `deploy/update-vps.sh`
espera até 60 s pelo `/healthz` antes de declarar sucesso; sem resposta,
ele volta para a tag anterior sozinho. Detalhes: `docs/DEPLOY.md` e
`docs/UPDATE.md`.

---

## Como instalar no Stremio

1. Abra o Stremio e vá em **Addons → Community addons → Add addon by URL**.
2. Cole o endereço do manifesto:

```
https://subalchemy.7badger.com/manifest.json
```

3. Instale. Na tela de configuração escolha os idiomas (até 3 serão
   consultados por pedido) e, se quiser, informe chaves de API opcionais —
   elas ficam no **seu** servidor, nunca no manifesto público.

Se o addon estiver rodando na sua máquina, use o link de instalação exibido
na própria página `/configure` apontando para o endereço da sua LAN.
Payload de submissão ao catálogo: `release/stremio-submission.json`.

---

## Data alvo

**15/12/2026** — publicação dos binários, tag `v0.1.0` e submissão do addon
ao catálogo do Stremio. Runbook de atualização: `docs/UPDATE.md` ·
changelog completo: `CHANGELOG.md`.

---

## English (summary)

**SubAlchemy v0.1.0 — full ground-up rebuild.** Five providers, on-the-fly
VTT/ASS/SSA/ZIP/XZ/GZ → clean SRT, TV-safe headers, strict matching
(wrong-episode hard reject, cue offset ≤ 180 s, duration ratio 0.45–1.30,
episode-score dominance, SDH penalty, 23+ variants), best result **per
requested language** (up to 3) with English only as fallback.

- **PC:** `sh install.sh` (Linux/macOS) or `install.ps1` (Windows), then run
  `subalchemy` — a foreground server, no service, no tray.
- **VPS:** `cp .env.production.example .env.production`, then
  `./deploy/update-vps.sh` (health-gated, `--rollback` available).
- **Stremio:** add by URL → `https://subalchemy.7badger.com/manifest.json`.
- **Bilingual UI:** `/` (pt-BR default) and `/en`, with hreflang alternates.

**Target date: 15/12/2026.** Verification evidence: `release/verification.json`
(21/21 checks, 210 tests, audit 0 high / 0 critical, design 9/10).
