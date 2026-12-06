# Runbook de release — SubAlchemy v0.1.0 (execução 15/12)

Fluxo completo: bump → testes → release → upload → VPS → verificação →
submissão → rollback. Todos os comandos são executados na raiz do lane
(`/home/texugo/OLYMPUS-VAULT/02_Projects/subalchemy`).

## 0. Pré-condições

```bash
bun --version          # >= 1.1 — ausente? curl -fsSL https://bun.sh/install | bash
git status             # limpo, na branch de release
docker --version       # necessário só para a imagem da VPS
```

Chaves de API **nunca** entram no git: só em `.env.production` na VPS
(template sem segredos: `.env.production.example`).

## 1. Bump de versão

```bash
bun run release -- --version 0.1.1    # na primeira entrega já estamos em 0.1.0
cat VERSION                           # 0.1.1
jq -r .version package.json           # 0.1.1
head -5 CHANGELOG.md                  # ## [0.1.1] - Unreleased
```

`--version` atualiza `VERSION`, `package.json` e insere o heading no
`CHANGELOG.md`. Depois, rode o passo 2 e o passo 3 com a versão nova.

## 2. Testes (gate — não pule)

```bash
bun run typecheck && bun test
```

Falhou → não segue para upload. Corrija antes de qualquer artefato sair.

## 3. Release

```bash
# preview: escreve apenas release/update-manifest.json (não compila, não empacota)
bun run release -- --dry-run --skip-build

# completo: embed -> typecheck -> build-desktop (5 alvos) -> manifestos -> att archives
bun run release
```

Artefatos gerados:

| Artefato | Caminho |
|---|---|
| Binários (5 alvos) | `dist/subalchemy-{linux-x64,linux-arm64,darwin-x64,darwin-arm64}`, `dist/subalchemy-windows-x64.exe` |
| Checksums | `dist/checksums.txt` |
| Pacote de att | `dist/att/subalchemy-0.1.0.tar.gz` e `.zip` (binários + manifest + checksums + README + `.env.production.example`, sem segredos) |
| Manifesto de update | `release/update-manifest.json` (canal `stable`, sha256 por artefato, tag Docker `v0.1.0`) |

## 4. Upload dos artefatos

```bash
git tag v0.1.0 && git push origin v0.1.0

gh release create v0.1.0 \
  dist/att/subalchemy-0.1.0.tar.gz dist/att/subalchemy-0.1.0.zip \
  dist/subalchemy-* dist/checksums.txt \
  --title "SubAlchemy v0.1.0" \
  --notes-file release/RELEASE_NOTES.md
```

## 5. Imagem Docker (VPS)

```bash
docker build -t ghcr.io/texugo7badger/subalchemy:v0.1.0 .
docker push ghcr.io/texugo7badger/subalchemy:v0.1.0
docker tag  ghcr.io/texugo7badger/subalchemy:v0.1.0 ghcr.io/texugo7badger/subalchemy:latest
docker push ghcr.io/texugo7badger/subalchemy:latest
```

## 6. Atualização da VPS

```bash
ssh <vps> 'cd /opt/subalchemy && sudo ./deploy/update-vps.sh --tag v0.1.0 --wait 180'
```

O script grava `.previous-tag` **antes** de trocar, espera `/healthz` e
imprime a versão em `/api/version`. Health check falhou → ele sai com
erro e o rollback já está à mão.

## 7. Verificação

```bash
# manifest público na nova versão
curl -fsS https://subalchemy.7badger.com/manifest.json | jq -r .version   # -> 0.1.0
curl -fsS -o /dev/null -w '%{http_code}\n' https://subalchemy.7badger.com/manifest.json   # 200

# páginas de configuração (pt-BR e o novo locale /en)
curl -fsS -o /dev/null -w '%{http_code}\n' https://subalchemy.7badger.com/configure      # 200
curl -fsS -o /dev/null -w '%{http_code}\n' https://subalchemy.7badger.com/en/configure   # 200

# dentro da VPS
ssh <vps> 'curl -fsS http://127.0.0.1:10000/healthz && curl -fsS http://127.0.0.1:10000/api/version'
```

**Install URL no Stremio** (cola no Addon Manager / "Install from URL"):

```
https://subalchemy.7badger.com/manifest.json
```

## 8. Submissão / refresh em stremio-addons.net

1. Abra o formulário em <https://stremio-addons.net> e cole o payload de
   `release/stremio-submission.json` (campo a campo, pronto para colar).
2. Envio inicial: mantenha `"submittedAt": null`; após publicar, registre a
   data no JSON.
3. Release novo: atualize apenas `version` (e `submittedAt`) e reenvie para
   o refresh do diretório.
4. `release/stremio-addons.config.json` (issuer + signature) é cópia exata
   de `src/config/constants.ts` — **nunca regenere nem altere**.

## 9. Rollback

```bash
# VPS: volta para a tag anterior registrada em .previous-tag
ssh <vps> 'cd /opt/subalchemy && sudo ./deploy/update-vps.sh --rollback'

# ou pin explícito da versão anterior
ssh <vps> 'cd /opt/subalchemy && sudo ./deploy/update-vps.sh --tag <versão-anterior>'

# GitHub: o release anterior continua publicado; não apague artefatos antigos.
# Stremio: o manifest volta a servir a versão anterior assim que a VPS rolar.
```

## Checklist

- [ ] `VERSION` = `package.json` = heading do `CHANGELOG.md` = tag `vX.Y.Z`
- [ ] `bun run typecheck && bun test` verdes
- [ ] `release/update-manifest.json`: `channel: stable`, sha256 dos 5 alvos
- [ ] `dist/att/*` contém README + `.env.production.example` **sem chaves**
- [ ] GitHub Release publicado com att archives + `dist/checksums.txt`
- [ ] Imagem `ghcr.io/texugo7badger/subalchemy:vX.Y.Z` e `:latest` no ar
- [ ] `/manifest.json` responde a nova versão
- [ ] `/configure` e `/en/configure` respondem 200
- [ ] Install URL testada no Stremio
- [ ] Payload de submissão atualizado em stremio-addons.net
- [ ] `.previous-tag` confirmado na VPS (rollback à mão)
