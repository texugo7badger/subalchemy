# Publicação — SubAlchemy v0.1.1

> Registro de release. Hotfix da instalação local sobre HTTP (copy-first, URLs Desktop e LAN/TV).
> Publication record for the local-install hotfix. Nothing here is aspirational — every line below was observed on 2026-12-07.

## Identidade do release

| Campo | Valor |
|---|---|
| Versão | **v0.1.1** |
| Commit do release (destino da tag) | `0e5b5dba06863c950b3bbea44609b56e0f267259` |
| Tag anotada | `v0.1.1` → objeto `f7b054c9a6dca5d822347fba7b376dbfea406b2b` → commit `0e5b5db` |
| HEAD de `main` após este registro | `b3c655d` (apenas docs deste arquivo; tag permanece em `0e5b5db`) |
| Repositório | https://github.com/texugo7badger/subalchemy |
| Release | https://github.com/texugo7badger/subalchemy/releases/tag/v0.1.1 |
| Canal | `stable` |
| Draft / prerelease | não / não |
| Mensagem do commit | `fix: local install over HTTP (copy-first, LAN/TV URLs)` |

## O que foi publicado

Correção do modal do Stremio (`Failed to get addon manifest from https://localhost:7777/...`):

- URLs de manifesto **HTTP explícitas**; `stremio://` apenas em origens HTTPS reais.
- Duas URLs separadas: **Desktop** `http://127.0.0.1:<porta>` e **LAN/TV** `http://<ip-privado>:<porta>`.
- **QR aponta para a URL LAN**, nunca `localhost`; aviso quando o servidor está em loopback (`--lan`).
- UI **copy-first** (copiar antes de abrir).
- Fluxo VPS/HTTPS preservado.

## Assets publicados (9)

| Asset | Bytes |
|---|---:|
| `subalchemy-linux-x64` | 110 098 608 |
| `subalchemy-linux-arm64` | 110 152 696 |
| `subalchemy-darwin-x64` | 99 135 792 |
| `subalchemy-darwin-arm64` | 90 051 714 |
| `subalchemy-windows-x64.exe` | 116 258 304 |
| `checksums.txt` | 447 |
| `update-manifest.json` | 1 527 |
| `stremio-submission.json` | 744 |
| `CHECKLIST.md` | 1 796 |

`release/checksums.txt` foi conferido contra `sha256sum dist/subalchemy-*`: as cinco linhas batem byte a byte. Binários ficam fora do Git (`dist/` é ignorado) e viajam apenas como assets do release.

## Verificação executada

| Verificação | Resultado |
|---|---|
| `bun test` (Bun 1.4.5) | **215 pass / 0 fail**, 1432 asserts, 11 arquivos |
| `git ls-remote --tags origin v0.1.1` | `f7b054c…` presente no remoto |
| `git ls-remote origin refs/heads/main` | `0e5b5db…` — main remoto == commit local |
| `gh release view v0.1.1` | publicado, **9 assets**, não-draft, não-prerelease |
| `curl -I` assets (`checksums.txt`, `update-manifest.json`) | **HTTP 200** |
| `raw.githubusercontent.com/.../main/README.md` | serve o README inglês-first atualizado |

## Arquivos de release no repositório

`release/RELEASE_NOTES.md` (pt-BR), `release/checksums.txt`, `release/update-manifest.json` (versão `0.1.1`, 5 artefatos com sha256), `release/stremio-submission.json`, `release/CHECKLIST.md`, `release/verification.json`.

## Passos manuais residuais (fora do alcance deste hop)

1. **Imagem Docker** — `update-manifest.json` aponta para `ghcr.io/texugo7badger/subalchemy:v0.1.1`; confirmar build/push da imagem (não executado nesta janela).
2. **Catálogo Stremio** — abrir o PR de submissão com `release/stremio-submission.json` (processo da comunidade Stremio, manual).
3. **Domínio próprio** — `https://subalchemy.7badger.com/manifest.json` precisa servir o manifesto v0.1.1 no VPS; o fluxo HTTPS não foi alterado, mas o deploy do site não é deste hop.
4. **Assinatura de binários** — artefatos não são assinados/notarizados; macOS Gatekeeper e SmartScreen exibirão aviso até haver certificado.
5. **Tarballs** `dist/att/subalchemy-0.1.1.{tar.gz,zip}` — presentes localmente, **não** enviados (fora do escopo de assets deste hop; os 5 binários cobrem todas as plataformas).

## Guardrails respeitados

- Sem `--force` em nenhum push; nenhum repo/arquivo legado apagado.
- Nenhum arquivo de runtime (`.opencode`, `opencode.json`, `opencode.demigods.json`, `dispatch-plan.json`, `.olympus-*`, `project.md`, `_handoff.md`, `_delegations`) entrou no commit — checagem de paths staged antes do commit retornou `clean`.
- Nenhum `.env` real commitado (apenas `.env.example` / `.env.production.example`, já rastreados).
- Nenhuma API key logada; locale padrão continua **pt-BR**, inglês em `/en`.
