#!/bin/sh
# SubAlchemy uninstaller — removes only our own paths: binary, menu entry,
# icon and the autostart entry. User data (config, cache, logs) is never
# touched unless --purge is given.
#
# Usage:
#   sh uninstall.sh               # binary + menu entry + icon + autostart
#   sh uninstall.sh --purge       # + data directory
#   sh uninstall.sh --macos       # also tear down ~/Applications/SubAlchemy.app
#   sh uninstall.sh --macos --purge
set -eu

BIN_PATH="$HOME/.local/bin/subalchemy"
SHORTCUT_PATH="$HOME/.local/share/applications/subalchemy.desktop"
ICON_PATH="$HOME/.local/share/subalchemy/icon-256.png"
DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/subalchemy"
AUTOSTART_ENTRY="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/subalchemy.desktop"
LAUNCH_AGENT="$HOME/Library/LaunchAgents/com.texugo7badger.subalchemy.plist"
APP_DIR="$HOME/Applications/SubAlchemy.app"

PURGE=0
MACOS=0
for arg in "$@"; do
  case "$arg" in
    --purge) PURGE=1 ;;
    --macos) MACOS=1 ;;
    -h | --help)
      printf '%s\n' \
        "Uso: sh uninstall.sh [--purge] [--macos]" \
        "  --purge   apaga tambem os dados (padrao: preserva)" \
        "  --macos   remove tambem o bundle ~/Applications/SubAlchemy.app"
      exit 0
      ;;
    *) printf 'erro: opcao desconhecida: %s\n' "$arg" >&2; exit 1 ;;
  esac
done

removed=0

remove_file() {
  if [ -e "$1" ]; then
    rm -f "$1"
    printf 'removido: %s\n' "$1"
    removed=1
  fi
}

remove_file "$BIN_PATH"
remove_file "$SHORTCUT_PATH"
remove_file "$ICON_PATH"
# Autostart entry — ours only (subalchemy.desktop), opt-in when installed.
remove_file "$AUTOSTART_ENTRY"

if [ "$MACOS" -eq 1 ]; then
  remove_file "$LAUNCH_AGENT"
  if [ -d "$APP_DIR" ]; then
    rm -rf "$APP_DIR"
    printf 'removido: %s\n' "$APP_DIR"
    removed=1
  fi
  if command -v launchctl >/dev/null 2>&1; then
    launchctl bootout "gui/$(id -u)" "$LAUNCH_AGENT" 2>/dev/null || true
  fi
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
fi

if [ "$removed" -eq 0 ]; then
  printf 'nada para remover (caminhos do SubAlchemy ja ausentes).\n'
fi

if [ "$PURGE" -eq 1 ]; then
  if [ -d "$DATA_DIR" ]; then
    rm -rf "$DATA_DIR"
    printf 'removido (dados): %s\n' "$DATA_DIR"
  else
    printf 'sem dados para apagar em %s\n' "$DATA_DIR"
  fi
else
  if [ -d "$DATA_DIR" ]; then
    printf 'dados preservados em %s (use --purge para apagar tambem).\n' "$DATA_DIR"
  fi
fi

printf 'SubAlchemy desinstalado.\n'
