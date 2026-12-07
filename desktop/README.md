# SubAlchemy — instaladores desktop

Instaladores por usuário, sem sudo e sem administrador: o SubAlchemy é um
servidor de **primeiro plano** — sem tray, sem serviço, sem daemon. Você
inicia, ele roda; Ctrl+C encerra.

## Arquivos

| Arquivo            | Plataforma        | Destino                                                         |
| ------------------ | ----------------- | --------------------------------------------------------------- |
| `install.sh`       | Linux             | `~/.local/bin/subalchemy` + entrada `.desktop` + `icon-256.png`  |
| `install.ps1`      | Windows           | `%LOCALAPPDATA%\Programs\SubAlchemy\subalchemy.exe` + atalho com `icon.ico` |
| `install-macos.sh` | macOS             | `~/Applications/SubAlchemy.app` (`icon.icns`) + LaunchAgent      |
| `uninstall.sh`     | Linux e macOS     | remove binário, entrada, ícone e autostart; `--purge` apaga dados |
| `uninstall.ps1`    | Windows           | remove atalho, pasta do programa e valor de autostart; `-Purge`   |
| `icons/icon.ico`   | Windows           | contêiner ICO (16/32/48/64/256) — `bun run icons`                |
| `icons/icon.icns`  | macOS             | contêiner ICNS (ic07…ic12) — `bun run icons`                      |

## Uso

Linux:

```sh
sh desktop/install.sh                          # última release, autostart OFF
sh desktop/install.sh --autostart              # também registra início com o PC
sh desktop/uninstall.sh                        # remover (preserva dados)
sh desktop/uninstall.sh --purge                # apaga dados também
```

macOS (bundle `.app` com o ícone):

```sh
sh desktop/install-macos.sh                    # autostart OFF
sh desktop/install-macos.sh --autostart
sh desktop/uninstall.sh --macos
```

Windows (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -File desktop\install.ps1
powershell -ExecutionPolicy Bypass -File desktop\install.ps1 -Autostart
powershell -ExecutionPolicy Bypass -File desktop\install.ps1 -DesktopShort
powershell -ExecutionPolicy Bypass -File desktop\uninstall.ps1
```

Ícone: `bun run icons` regenera `icons/` a partir de
`public/assets/logo.svg` (o selo do caldeirão — sem segunda marca). É
determinístico e idempotente: rodar de novo produz os mesmos bytes.

Os binários vêm das GitHub Releases de `texugo7badger/subalchemy`, gerados
por `.github/workflows/release.yml` a partir de `scripts/build-desktop.ts` e
verificados por `dist/checksums.txt`.

## Depois de instalar

1. Rode `subalchemy` (ou o atalho) e leia a URL do banner.
2. Na TV/Stremio, use o endereço da rede local — mesmo Wi-Fi, porta 7777.
3. Abra `http://localhost:7777/configure` para configurar idiomas e chaves.

Passos detalhados (firewall, SmartScreen, quarentena do macOS, onde ficam os
dados): [`docs/INSTALL.md`](../docs/INSTALL.md).
