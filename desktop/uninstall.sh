#!/bin/sh
# SubAlchemy uninstaller — removes the binary and the menu shortcut only.
# User data (config, cache, logs) is never touched unless --purge is given.
#
# Usage:
#   sh uninstall.sh            # binary + shortcut
#   sh uninstall.sh --purge    # + data directory
set -eu

BIN_PATH="$HOME/.local/bin/subalchemy"
SHORTCUT_PATH="$HOME/.local/share/applications/subalchemy.desktop"
DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/subalchemy"

removed=0

if [ -f "$BIN_PATH" ]; then
  rm -f "$BIN_PATH"
  printf 'removido: %s\n' "$BIN_PATH"
  removed=1
fi

if [ -f "$SHORTCUT_PATH" ]; then
  rm -f "$SHORTCUT_PATH"
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
  fi
  printf 'removido: %s\n' "$SHORTCUT_PATH"
  removed=1
fi

if [ "$removed" -eq 0 ]; then
  printf 'nada para remover (binario e atalho ja ausentes).\n'
fi

if [ "${1:-}" = "--purge" ]; then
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
