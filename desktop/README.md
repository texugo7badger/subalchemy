# SubAlchemy — instaladores desktop

Instaladores por usuário, sem sudo e sem administrador: o SubAlchemy é um
servidor de **primeiro plano** — sem tray, sem serviço, sem daemon. Você
inicia, ele roda; Ctrl+C encerra.

## Arquivos

| Arquivo          | Plataforma        | Destino                                  |
| ---------------- | ----------------- | ---------------------------------------- |
| `install.sh`     | Linux e macOS     | `~/.local/bin/subalchemy` + atalho `.desktop` |
| `install.ps1`    | Windows           | `%LOCALAPPDATA%\SubAlchemy\subalchemy.exe` + atalho no Menu Iniciar |
| `uninstall.sh`   | Linux e macOS     | remove binário e atalho; `--purge` apaga dados |

## Uso

Linux / macOS:

```sh
sh desktop/install.sh                          # última release
sh desktop/install.sh v0.1.0                    # versão fixada (tag)
sh desktop/uninstall.sh                        # remover (preserva dados)
```

Windows (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -File desktop\install.ps1
```

Os binários vêm das GitHub Releases de `texugo7badger/subalchemy`, gerados
por `.github/workflows/release.yml` a partir de `scripts/build-desktop.ts` e
verificados por `dist/checksums.txt`.

## Depois de instalar

1. Rode `subalchemy` (ou o atalho) e leia a URL do banner.
2. Na TV/Stremio, use o endereço da rede local — mesmo Wi-Fi, porta 7777.
3. Abra `http://localhost:7777/configure` para configurar idiomas e chaves.

Passos detalhados (firewall, SmartScreen, quarentena do macOS, onde ficam os
dados): [`docs/INSTALL.md`](../docs/INSTALL.md).
