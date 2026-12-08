# SubAlchemy — instaladores desktop

Instaladores por usuário, sem sudo e sem administrador. O SubAlchemy é um
**app de bandeja**: você abre uma vez e ele roda escondido em segundo plano com
ícone na bandeja/menu bar. Fechar todas as janelas **não** para o servidor — a
TV/Stremio continua recebendo legendas. Para parar: `subalchemy --stop` (ou o
ícone da bandeja).

## Arquivos

| Arquivo | Plataforma | O que instala |
| --- | --- | --- |
| `install.sh` | Linux | `~/.local/bin/subalchemy`, `traybin/tray_linux_release`, ícones em `~/.local/share/subalchemy/icons/`, `.desktop` com ações **Abrir configuração** e **Parar**, autostart XDG opt-in |
| `install.ps1` | Windows | `%LOCALAPPDATA%\Programs\SubAlchemy\` com `subalchemy.exe`, `traybin\tray_windows_release.exe`, `icon.ico`, `launcher.vbs`; atalhos via `wscript.exe` (sem console); autostart HKCU opt-in; `-Uninstall [-Purge]` |
| `install-macos.sh` | macOS | `~/Applications/SubAlchemy.app` (`LSUIElement=true`, menu bar), `traybin/tray_darwin_release`, LaunchAgent opt-in; `--uninstall [--purge]` |
| `launcher.vbs` | Windows | conteúdo canônico do launcher silencioso (o `install.ps1` grava uma cópia idêntica) |
| `uninstall.sh` / `uninstall.ps1` | Linux/macOS e Windows | aliases legados; o caminho atual é `install.sh --uninstall` / `install.ps1 -Uninstall` |
| `icons/icon.ico` | Windows | contêiner ICO (16/32/48/64/256) — gravado no PE do `.exe`, não só no atalho |
| `icons/icon.icns` | macOS | contêiner ICNS — `Contents/Resources/icon.icns` |
| `icons/icon-*.png` | Linux | PNGs 16…512 — `.desktop` aponta para o 256 |

## Uso

Linux:

```sh
sh desktop/install.sh                          # última release, autostart OFF
sh desktop/install.sh --autostart              # inicia escondido no login
sh desktop/install.sh --uninstall              # para + remove app (dados ficam)
sh desktop/install.sh --uninstall --purge      # apaga dados também
```

macOS:

```sh
sh desktop/install-macos.sh                    # autostart OFF
sh desktop/install-macos.sh --autostart
sh desktop/install-macos.sh --uninstall --purge
```

Windows (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -File desktop\install.ps1
powershell -ExecutionPolicy Bypass -File desktop\install.ps1 -Autostart
powershell -ExecutionPolicy Bypass -File desktop\install.ps1 -DesktopShort
powershell -ExecutionPolicy Bypass -File desktop\install.ps1 -Uninstall -Purge
```

## Ícone no executável (Windows)

`bun build --compile` embute o ícone padrão do Bun. Depois de cada build,
`scripts/build-desktop.ts` chama `scripts/patch-exe-icon.ts` (resedit, JS puro),
que substitui o grupo de ícones do PE pelo `desktop/icons/icon.ico` e **relê o
recurso do disco** para provar o resultado (grupo + quantidade de imagens). Os
checksums são refeitos depois do patch, então descrevem o `.exe` final.

```sh
bun run icon:patch            # dist/subalchemy-windows-x64.exe
bun run icon:patch --check    # só lê o grupo, não grava
```

## Depois de instalar

1. Abra pelo menu/aplicativos (não abre terminal).
2. Clique no ícone da bandeja → **Abrir configuração** (`--open`).
3. Na TV/Stremio, use o endereço da rede local — mesma Wi-Fi, porta 7777.
4. Para parar: ícone da bandeja → **Parar** (`--stop`).

No GNOME, o ícone da bandeja exige a extensão **AppIndicator**
(`ubuntu-appindicators` no Ubuntu); o instalador avisa se ela não estiver ativa.
Sem ela o app roda, mas o ícone pode ficar invisível.

Passos detalhados (firewall, SmartScreen, quarentena do macOS, onde ficam os
dados): [`docs/INSTALL.md`](../docs/INSTALL.md).
