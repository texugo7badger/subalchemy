# Release checklist — v0.1.0

## Pré-release

- [ ] `bun --version` >= 1.1; `git status` limpo
- [ ] `VERSION` = `0.1.0` = `package.json.version` = heading do `CHANGELOG.md`
- [ ] `bun run typecheck && bun test` verdes
- [ ] `release/stremio-addons.config.json` bate byte a byte com
      `STREMIO_ADDONS_CONFIG` em `src/config/constants.ts` (issuer + signature)
- [ ] `.env.production.example` sem chaves (só placeholders vazios)

## Build

- [ ] `bun run release -- --dry-run --skip-build` → `release/update-manifest.json` válido
- [ ] `bun run release` → 5 alvos em `dist/`, `dist/checksums.txt` presente
- [ ] sha256 de cada artefato em `release/update-manifest.json` confere com
      `sha256sum dist/subalchemy-*`
- [ ] `dist/att/subalchemy-0.1.0.tar.gz` e `.zip` contêm: binários,
      `update-manifest.json`, `checksums.txt`, `README.md`,
      `.env.production.example` — e nada de `.env*` real

## Publicação

- [ ] Tag `v0.1.0` criada e pushada
- [ ] GitHub Release com att archives + checksums + `release/RELEASE_NOTES.md`
- [ ] Imagem `ghcr.io/texugo7badger/subalchemy:v0.1.0` e `:latest` pushadas
- [ ] VPS atualizada: `sudo ./deploy/update-vps.sh --tag v0.1.0 --wait 180`

## Verificação

- [ ] `https://subalchemy.7badger.com/manifest.json` → `"version": "0.1.0"`
- [ ] `/configure` e `/en/configure` respondem 200
- [ ] Install URL cola no Stremio e o addon carrega
- [ ] `curl http://127.0.0.1:10000/healthz` na VPS (via ssh)

## Submissão

- [ ] Payload de `release/stremio-submission.json` enviado em
      stremio-addons.net (`submittedAt` preenchido após publicar)
- [ ] `docs/UPDATE.md` seções 1–9 executadas na ordem

## Rollback à mão

- [ ] `.previous-tag` gravado na VPS
- [ ] `sudo ./deploy/update-vps.sh --rollback` testado ou documentado
