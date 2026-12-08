#!/bin/sh
# SubAlchemy installer (Linux) — single-file binary from GitHub Releases,
# installed per-user with a menu entry, an icon, a system-tray helper and an
# OPT-IN autostart. Also the uninstaller (--uninstall).
#
# The installed app runs in the BACKGROUND with a tray icon: the menu entry
# and the autostart entry both launch `subalchemy --background --tray`, so no
# terminal and no window need to stay open — the TV/Stremio server keeps
# serving while the app is hidden.
#
# Usage:
#   sh install.sh                          # latest release, autostart OFF
#   sh install.sh --autostart              # also register start-with-PC
#   sh install.sh --no-autostart           # explicit default (no-op)
#   sh install.sh --uninstall [--purge]    # remove app; --purge also data
#   SUBALCHEMY_VERSION=v0.1.4 sh install.sh
set -eu

REPO="texugo7badger/subalchemy"
BIN_DIR="$HOME/.local/bin"
BIN_PATH="$BIN_DIR/subalchemy"
TRAY_DIR="$BIN_DIR/traybin"
TRAY_PATH="$TRAY_DIR/tray_linux_release"
DATA_DIR="$HOME/.local/share/subalchemy"
ICON_DIR="$DATA_DIR"
ICON_PATH="$ICON_DIR/icon-256.png"
SHORTCUT_DIR="$HOME/.local/share/applications"
SHORTCUT_PATH="$SHORTCUT_DIR/subalchemy.desktop"
AUTOSTART_ENTRY="$HOME/.config/autostart/subalchemy.desktop"
[ -n "${XDG_CONFIG_HOME:-}" ] && AUTOSTART_ENTRY="$XDG_CONFIG_HOME/autostart/subalchemy.desktop"
VERSION="${SUBALCHEMY_VERSION:-latest}"
AUTOSTART="off"
UNINSTALL=0
PURGE=0

for arg in "$@"; do
  case "$arg" in
    --autostart) AUTOSTART="on" ;;
    --no-autostart) AUTOSTART="off" ;;
    --uninstall) UNINSTALL=1 ;;
    --purge) PURGE=1 ;;
    -h | --help)
      printf '%s\n' \
        "Uso: sh install.sh [--autostart|--no-autostart|--uninstall [--purge]]" \
        "  --autostart    registra início com o PC (padrão: desligado)" \
        "  --no-autostart remove o registro de início com o PC" \
        "  --uninstall    para o app e remove binário/tray/ícone/entradas" \
        "  --purge        com --uninstall, apaga também os dados" \
        "  SUBALCHEMY_VERSION=vX.Y.Z fixa a versão"
      exit 0
      ;;
    *) printf 'erro: opção desconhecida: %s\n' "$arg" >&2; exit 1 ;;
  esac
done

info() { printf '%s\n' "$1"; }
die() { printf 'erro: %s\n' "$1" >&2; exit 1; }

# --- detect OS/arch -------------------------------------------------------
os_raw=$(uname -s)
arch_raw=$(uname -m)

case "$os_raw" in
  Linux) os_name="linux" ;;
  Darwin)
    die "use desktop/install-macos.sh no macOS (gera o bundle .app com ícone)"
    ;;
  *) die "sistema não suportado: $os_raw (no Windows, use install.ps1)" ;;
esac

case "$arch_raw" in
  x86_64 | amd64) arch_name="x64" ;;
  aarch64 | arm64) arch_name="arm64" ;;
  *) die "arquitetura não suportada: $arch_raw" ;;
esac

# --- uninstall mode -------------------------------------------------------
if [ "$UNINSTALL" = "1" ]; then
  info "desinstalando SubAlchemy..."
  # Stop first: PID file → clean shutdown, fallback to the process name.
  if [ -x "$BIN_PATH" ]; then "$BIN_PATH" --stop >/dev/null 2>&1 || true; fi
  pkill -x subalchemy >/dev/null 2>&1 || true
  rm -f "$SHORTCUT_PATH"
  rm -f "$AUTOSTART_ENTRY"
  rm -f "$BIN_PATH"
  rm -rf "$TRAY_DIR"
  # Icons live inside the data dir; remove only them so config/cache/logs stay.
  rm -f "$ICON_DIR"/icon-*.png "$ICON_DIR"/icon.ico "$ICON_DIR"/icon.icns
  command -v update-desktop-database >/dev/null 2>&1 &&
    update-desktop-database "$SHORTCUT_DIR" >/dev/null 2>&1 || true
  if [ "$PURGE" = "1" ]; then
    rm -rf "$DATA_DIR"
    info "dados apagados: $DATA_DIR"
  elif [ -d "$DATA_DIR" ]; then
    info "dados preservados em $DATA_DIR (use --purge para apagar também)."
  fi
  info "SubAlchemy removido."
  exit 0
fi

asset="subalchemy-$os_name-$arch_name"
base_url="https://github.com/$REPO/releases"
if [ "$VERSION" = "latest" ]; then
  url="$base_url/latest/download/$asset"
else
  url="$base_url/download/$VERSION/$asset"
fi

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

# --- download -------------------------------------------------------------
mkdir -p "$BIN_DIR"
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT

info "baixando $asset de $url"
if command -v curl >/dev/null 2>&1; then
  curl -fsSL -o "$tmp" "$url" || die "download falhou: $url"
elif command -v wget >/dev/null 2>&1; then
  wget -qO "$tmp" "$url" || die "download falhou: $url"
else
  die "é preciso curl ou wget para baixar o binário"
fi

[ -s "$tmp" ] || die "arquivo baixado vazio: $url"
# Rename to "subalchemy": this is what makes `ps`/htop show "subalchemy".
mv -f "$tmp" "$BIN_PATH"
trap - EXIT
chmod +x "$BIN_PATH"

# --- tray helper ----------------------------------------------------------
# systray2 native helper next to the executable (tray.ts prefers this copy;
# the binary also embeds a verified fallback, so a missing file is not fatal).
TRAY_SRC=""
for candidate in \
  "$SCRIPT_DIR/../node_modules/systray2/traybin/tray_linux_release" \
  "$SCRIPT_DIR/traybin/tray_linux_release"; do
  [ -f "$candidate" ] && TRAY_SRC="$candidate" && break
done
if [ -n "$TRAY_SRC" ]; then
  mkdir -p "$TRAY_DIR"
  cp -f "$TRAY_SRC" "$TRAY_PATH"
  chmod 755 "$TRAY_PATH"
  info "tray helper: $TRAY_PATH"
else
  info "aviso: tray_linux_release não encontrado no checkout — o binário usa o helper embutido"
fi

# --- icon -----------------------------------------------------------------
# Ship the 256px PNG next to the data dir; the .desktop entry points at it.
ICON_SRC="$SCRIPT_DIR/icons/icon-256.png"
if [ -f "$ICON_SRC" ]; then
  mkdir -p "$ICON_DIR" 2>/dev/null || true
  cp -f "$ICON_SRC" "$ICON_PATH" 2>/dev/null || true
fi
[ -f "$ICON_PATH" ] || ICON_PATH=""

# --- menu entry (background + tray; no terminal, no window) ---------------
if mkdir -p "$SHORTCUT_DIR" 2>/dev/null; then
  if [ -n "$ICON_PATH" ]; then
    icon_line="Icon=$ICON_PATH"
  else
    icon_line="Icon=subalchemy"
  fi
  cat > "$SHORTCUT_PATH" <<EOF
[Desktop Entry]
Type=Application
Name=SubAlchemy
GenericName=Servidor de legendas
Comment=Servidor local de legendas para Stremio (segundo plano, com bandeja)
Exec=subalchemy --background --tray
Terminal=false
StartupWMClass=subalchemy
StartupNotify=false
$icon_line
Categories=AudioVideo;
Actions=Open;Stop;

[Desktop Action Open]
Name=Abrir configuração
Exec=subalchemy --open

[Desktop Action Stop]
Name=Parar
Exec=subalchemy --stop
EOF
  chmod 644 "$SHORTCUT_PATH" 2>/dev/null || true
  command -v update-desktop-database >/dev/null 2>&1 &&
    update-desktop-database "$SHORTCUT_DIR" >/dev/null 2>&1 || true
  command -v gtk-update-icon-cache >/dev/null 2>&1 &&
    gtk-update-icon-cache -f -t "$HOME/.local/share/icons" >/dev/null 2>&1 || true
fi

# --- autostart (opt-in, default OFF) --------------------------------------
# The binary owns the entry (~/.config/autostart/subalchemy.desktop), so we
# only pass flags and let it write/remove its own file. The entry it writes
# runs `--background --tray --no-open` — hidden, with tray, no browser.
if [ "$AUTOSTART" = "on" ]; then
  "$BIN_PATH" --autostart --no-open >/dev/null 2>&1 || true
  if [ -f "$AUTOSTART_ENTRY" ]; then
    info "início com o PC: ATIVADO ($AUTOSTART_ENTRY)"
  else
    info "início com o PC: pedido enviado (o binário grava a entrada ao iniciar)"
  fi
else
  "$BIN_PATH" --no-autostart --no-open >/dev/null 2>&1 || true
  info "início com o PC: desligado (padrão). Para ativar: sh install.sh --autostart"
fi

# --- GNOME tray warning ---------------------------------------------------
# ubuntu-appindicators/libayatana ship the D-Bus side; GNOME also needs the
# Shell extension enabled or the tray icon simply never appears.
case "${XDG_CURRENT_DESKTOP:-}" in
  *GNOME* | *gnome*)
    if command -v gnome-extensions >/dev/null 2>&1; then
      if ! gnome-extensions list --enabled 2>/dev/null | grep -qi appindicator; then
        if gnome-extensions list 2>/dev/null | grep -qi appindicator; then
          info "atenção: extensão AppIndicator instalada mas DESABILITADA — rode:"
          info "  gnome-extensions enable \$(gnome-extensions list | grep -i appindicator | head -1)"
        else
          info "atenção: GNOME sem extensão AppIndicator — o ícone de bandeja pode não aparecer."
          info "  Ubuntu: sudo apt install gnome-shell-extension-appindicator && reinicie a sessão."
        fi
      fi
    fi
    ;;
esac

# --- done -----------------------------------------------------------------
info ""
info "SubAlchemy instalado: $BIN_PATH"
[ -n "$ICON_PATH" ] && info "Ícone: $ICON_PATH"
info "Menu: $SHORTCUT_PATH (Exec=subalchemy --background --tray, Terminal=false)"
info "  ações: 'Abrir configuração' (--open) e 'Parar' (--stop)"
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) info "atenção: $BIN_DIR não está no PATH — adicione ao seu shell profile:" ;;
esac
info ""
info "Para rodar (segundo plano, com ícone de bandeja, sem janela):"
info "  subalchemy --background --tray"
info "  subalchemy --open              # abre /configure no navegador"
info "  subalchemy --stop               # encerra o serviço escondido"
info "  subalchemy --status             # pid/porta/url do processo em background"
info "  subalchemy --help               # todas as opções"
info ""
info "No gerenciador de tarefas o processo aparece como: subalchemy"
info "O RSS (memória) fica visível em: htop, btop ou ps -o rss= -C subalchemy"
info ""
info "A URL de configuração é impressa ao iniciar (padrão http://localhost:7777)."
info "Na TV/Stremio, use o endereço da rede local (mesma Wi-Fi) que o banner mostra."
info "Mesmo com a app fechada da vista, o servidor continua servindo a TV."
info ""
info "Para desinstalar (para o app; apaga binário, tray, ícone e entradas; preserva dados):"
info "  sh desktop/install.sh --uninstall"
info "  sh desktop/install.sh --uninstall --purge   # apaga também os dados"
