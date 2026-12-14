# AGENTS.md — SubAlchemy

## Contexto
Addon de legendas para Stremio: um binário Bun/Hono (desktop/LAN) e a lane
pública Vercel (`subalchemy.7badger.com`). Fonte de segurança:
[`docs/security.md`](docs/security.md) — o ledger de riscos residuais é
honesto; estenda-o, nunca apague.

## Regras OLYMPUS (obrigatórias)
- **Probe-verified claims:** nada é narrado como "rodando" sem probe. Capture o
  resultado (HTTP, teste, log) e cite o comando.
- **Tags de evidência:** todo número leva `MEASURED`, `MEASURED-STATIC`,
  `TO-MEASURE` ou `DESIGN`. Sem fonte, não é número.
- **Economia:** leia slices, diffs pequenos, um objetivo por mudança; não
  reescreva arquivos inteiros sem necessidade.
- **Atos externos** (push, tag, release, deploy, DNS) exigem aprovação humana
  explícita.
- **Nunca quebrar:** fluxo da TV fora da caixa (LAN/HTTP), modo keyless,
  atualização consent-first, identidade por cookie (sem conta), binários
  verificáveis por SHA-256 e o ledger de riscos residuais.

## Invariantes de segurança
- Allowlist de `Host` + rejeição de `Origin` estrangeiro em `/api/*`;
  CORS `*` só nas rotas Stremio (`/manifest.json`, `/subtitles/*`, `/srt/*`).
- `X-Forwarded-*` só atrás de edge confiável (`VERCEL=1` ou
  `SA_TRUST_PROXY=1`); porta do container nunca publicada.
- Chaves só em POST body, criptografadas em repouso (AES-256-GCM, 0600),
  nunca logadas; config só volta para o cookie `sa_uid` que a salvou.
- Cookies sempre host-only (`sa_uid`, `sa_lang`): nunca `Domain=7badger.com`.
- Config store limitado (TTL 90d, teto 2000 arquivos); zip/xz com limites
  numéricos (200 entradas, 64 MB, razão 100:1).
- Landing mostra verificação SHA-256 antes de executar; sem tag móvel
  `:latest`; segurança em `/.well-known/security.txt`.

## Comandos
```bash
bun run typecheck
bun test
```
