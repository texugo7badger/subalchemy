#!/bin/sh
# SubAlchemy installer (Linux) — single-file binary from GitHub Releases,
# installed per-user with a menu entry, an icon, and an OPT-IN autostart.
#
# No sudo, no service: the binary is a foreground server. The desktop entry
# opens it in a terminal so the banner (LAN URL) is visible.
#
# Usage:
#   sh install.sh                          # latest release, autostart OFF
#   sh install.sh --autostart              # also register start-with-PC
#   sh install.sh --no-autostart           # explicit default (no-op)
#   SUBALCHEMY_VERSION=v0.1.2 sh install.sh
set -eu

REPO="texugo7badger/subalchemy"
BIN_DIR="$HOME/.local/bin"
BIN_PATH="$BIN_DIR/subalchemy"
DATA_DIR="$HOME/.local/share/subalchemy"
ICON_DIR="$DATA_DIR"
ICON_PATH="$ICON_DIR/icon-256.png"
SHORTCUT_DIR="$HOME/.local/share/applications"
SHORTCUT_PATH="$SHORTCUT_DIR/subalchemy.desktop"
VERSION="${SUBALCHEMY_VERSION:-latest}"
AUTOSTART="off"

for arg in "$@"; do
  case "$arg" in
    --autostart) AUTOSTART="on" ;;
    --no-autostart) AUTOSTART="off" ;;
    -h | --help)
      printf '%s\n' \
        "Uso: sh install.sh [--autostart|--no-autostart]" \
        "  --autostart    registra início com o PC (padrão: desligado)" \
        "  --no-autostart remove o registro de início com o PC" \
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

asset="subalchemy-$os_name-$arch_name"
base_url="https://github.com/$REPO/releases"
if [ "$VERSION" = "latest" ]; then
  url="$base_url/latest/download/$asset"
else
  url="$base_url/download/$VERSION/$asset"
fi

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

# --- icon -----------------------------------------------------------------
# Ship the 256px PNG next to the data dir; the .desktop entry points at it.
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ICON_SRC="$SCRIPT_DIR/icons/icon-256.png"
if [ -f "$ICON_SRC" ]; then
  mkdir -p "$ICON_DIR" 2>/dev/null || true
  cp -f "$ICON_SRC" "$ICON_PATH" 2>/dev/null || true
fi
[ -f "$ICON_PATH" ] || ICON_PATH=""

# --- menu entry (best effort; never fatal) --------------------------------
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
Comment=Servidor local de legendas para Stremio (primeiro plano, sem serviço)
Exec=$BIN_PATH --no-open
Terminal=true
$icon_line
Categories=AudioVideo;
StartupNotify=false
EOF
  chmod 644 "$SHORTCUT_PATH" 2>/dev/null || true
  command -v update-desktop-database >/dev/null 2>&1 &&
    update-desktop-database "$SHORTCUT_DIR" >/dev/null 2>&1 || true
  command -v gtk-update-icon-cache >/dev/null 2>&1 &&
    gtk-update-icon-cache -f -t "$HOME/.local/share/icons" >/dev/null 2>&1 || true
fi

# --- autostart (opt-in, default OFF) --------------------------------------
# The binary owns the entry (~/.config/autostart/subalchemy.desktop), so we
# only pass flags and let it write/remove its own file. Idempotent.
AUTOSTART_ENTRY="$HOME/.config/autostart/subalchemy.desktop"
[ -n "${XDG_CONFIG_HOME:-}" ] && AUTOSTART_ENTRY="$XDG_CONFIG_HOME/autostart/subalchemy.desktop"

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

# --- done -----------------------------------------------------------------
info ""
info "SubAlchemy instalado: $BIN_PATH"
[ -n "$ICON_PATH" ] && info "Ícone: $ICON_PATH"
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) info "atenção: $BIN_DIR não está no PATH — adicione ao seu shell profile:" ;;
esac
info ""
info "Para rodar:"
info "  subalchemy                 # ou: $BIN_PATH"
info "  subalchemy --help          # todas as opções"
info ""
info "No gerenciador de tarefas o processo aparece como: subalchemy"
info "O RSS (memória) fica visível em: htop, btop ou ps -o rss= -C subalchemy"
info ""
info "A URL de configuração é impressa ao iniciar (padrão http://localhost:7777)."
info "Na TV/Stremio, use o endereço da rede local (mesma Wi-Fi) que o banner mostra."
info ""
info "Para desinstalar (apaga binário, atalho, ícone e início com o PC; preserva dados):"
info "  sh desktop/uninstall.sh"
info "  sh desktop/uninstall.sh --purge   # apaga também os dados em ~/.local/share/subalchemy"
