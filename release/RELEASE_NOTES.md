# Notas de release — SubAlchemy v0.1.11

**Data: 15/12/2026** · canal `stable` · addon `org.subalchemy.addon`

## O que mudou (pt-BR)

**Segurança inbound (SA-1).** O servidor agora valida o cabeçalho `Host`
contra uma allowlist (localhost, loopback/LAN, `BASE_URL`, `SA_ALLOWED_HOSTS`
e hosts de deployment da Vercel) e responde **421** para domínios estranhos.
Em `/api/*`, `Origin` estrangeiro é **403**, métodos que alteram estado exigem
`Origin` same-origin e `Sec-Fetch-Site: cross-site` é recusado; CORS `*` fica
restrito às rotas do Stremio. `SA_HOST_GUARD=0` é o escape de debug.
Medido no deploy de 2026-12-14: `Origin` estrangeiro/ausente em
`/api/test-key` → 403; save same-origin → 200; manifest via LAN → 200.

**Proxy confiável e cookies (SA-5/SA-7).** `X-Forwarded-*` só são aceitos
com `VERCEL=1` ou `SA_TRUST_PROXY=1`; `sa_lang` passou a `HttpOnly;
SameSite=Lax; Secure` sob HTTPS confiável.

**GC do config store (SA-3).** TTL padrão de 90 dias e teto de 2000 arquivos,
com evicção dos mais antigos; limites numéricos de ZIP/XZ documentados e
cobertos por fixtures de zip bomb.

**Superfície pública mínima (SEC-04).** Em `mode=server` (Vercel/VPS), as
rotas desktop-only `/api/system/*` respondem **404** — sem RSS, uptime,
selftest, autostart, updater ou shutdown no domínio público. `/healthz` e
`/api/version` continuam públicos.

**Downloads verificáveis (SA-2).** A landing e o README baixam
`checksums.txt` e verificam o SHA-256 (`sha256sum -c`, `shasum -a 256 -c`,
PowerShell `Get-FileHash`) antes de executar; o comando Docker constrói a
imagem do código-fonte em vez de usar `:latest`. Template
`.env.production.example` corrigido com `ENCRYPTION_KEY=` e variáveis reais.

**Auto-update desktop.** O app desktop (instalado como binário) checa
`releases/latest/download/update-manifest.json` no boot e a cada 24h ±1h;
quando há versão estável mais nova, o cartão *Atualizações* oferece o
download verificado por SHA-256 e a troca com rollback. Auto-instalação
continua opt-in (`UPDATE_AUTOINSTALL=1`); `mode=server` nunca se auto-atualiza.

### Verificação

`bun run typecheck` exit 0 · `bun test` **438 pass / 0 fail** (26 arquivos) ·
5 binários cross-compilados (`linux-x64`, `linux-arm64`, `darwin-x64`,
`darwin-arm64`, `windows-x64`) · `release/update-manifest.json` **0.1.11**
com SHA-256 + bytes dos 5 artefatos · `sha256sum -c dist/checksums.txt`
**5/5 OK** · `release/checksums.txt` sincronizado.

### Atualização

Baixe o binário da sua plataforma em
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.11> e confira o
SHA-256 em `checksums.txt`. No desktop já instalado, use o cartão
*Atualizações* em `/configure` (ou aguarde a checagem automática). O addon no
Stremio não muda de URL: a mesma manifestação `org.subalchemy.addon` passa a
reportar `0.1.11`.

---

# Release notes — SubAlchemy v0.1.11

**Date: 2026-12-15** · channel `stable` · addon `org.subalchemy.addon`

## What changed (English)

**Inbound security (SA-1).** The server validates the `Host` header against
an allowlist (localhost, loopback/LAN literals, `BASE_URL`,
`SA_ALLOWED_HOSTS`, Vercel deployment hosts) and answers **421** otherwise.
On `/api/*`, a foreign `Origin` gets **403**, state-changing methods require
a same-origin `Origin`, and `Sec-Fetch-Site: cross-site` is refused; CORS `*`
is confined to Stremio routes. `SA_HOST_GUARD=0` is the debug escape hatch.
Measured on the 2026-12-14 deploy: foreign/absent `Origin` on
`/api/test-key` → 403; same-origin save → 200; manifest over LAN → 200.

**Trusted proxy and cookies (SA-5/SA-7).** `X-Forwarded-*` is honoured only
with `VERCEL=1` or `SA_TRUST_PROXY=1`; `sa_lang` is now `HttpOnly;
SameSite=Lax; Secure` on trusted HTTPS.

**Config-store GC (SA-3).** Default 90-day TTL and 2000-file cap with
oldest-mtime eviction; numeric ZIP/XZ limits documented and covered by
zip-bomb fixtures.

**Minimal public surface (SEC-04).** In `mode=server` (Vercel/VPS), all
desktop-only `/api/system/*` routes return **404** — no RSS, uptime,
selftest, autostart, updater or shutdown on the public domain. `/healthz` and
`/api/version` stay public.

**Verifiable downloads (SA-2).** The landing page and README download
`checksums.txt` and verify SHA-256 (`sha256sum -c`, `shasum -a 256 -c`,
PowerShell `Get-FileHash`) before running; the Docker command builds the
image from source instead of using `:latest`. The production env template now
carries the real variable names including `ENCRYPTION_KEY=`.

**Desktop auto-update.** Installed desktop binaries check
`releases/latest/download/update-manifest.json` at boot and every 24h ±1h.
When a newer stable version exists, the Updates card offers the SHA-256
verified download and atomic swap with rollback. Auto-install stays opt-in
(`UPDATE_AUTOINSTALL=1`); `mode=server` never self-updates.

### Verification

`bun run typecheck` exit 0 · `bun test` **438 pass / 0 fail** (26 files) ·
5 cross-compiled binaries (`linux-x64`, `linux-arm64`, `darwin-x64`,
`darwin-arm64`, `windows-x64`) · `release/update-manifest.json` **0.1.11**
with SHA-256 + bytes for all 5 artifacts · `sha256sum -c dist/checksums.txt`
**5/5 OK** · `release/checksums.txt` synced.

### Updating

Download your platform binary from
<https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.11> and verify
its SHA-256 against `checksums.txt`. On an installed desktop app use the
Updates card in `/configure` (or wait for the automatic check). The Stremio
addon URL is unchanged: the same `org.subalchemy.addon` manifest now reports
`0.1.11`.
