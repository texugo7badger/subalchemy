#!/bin/sh
# SubAlchemy installer — downloads the matching single-file binary from
# GitHub Releases and sets it up per-user. POSIX sh, no sudo, no service:
# the binary is a foreground server you run yourself (or launch from the
# menu shortcut, which opens it in a terminal).
#
# Usage:
#   sh install.sh                          # latest release
#   SUBALCHEMY_VERSION=v0.1.0 sh install.sh
set -eu

REPO="texugo7badger/subalchemy"
BIN_DIR="$HOME/.local/bin"
BIN_PATH="$BIN_DIR/subalchemy"
SHORTCUT_DIR="$HOME/.local/share/applications"
SHORTCUT_PATH="$SHORTCUT_DIR/subalchemy.desktop"
VERSION="${SUBALCHEMY_VERSION:-latest}"

info() { printf '%s\n' "$1"; }
die() { printf 'erro: %s\n' "$1" >&2; exit 1; }

# --- detect OS/arch -------------------------------------------------------
os_raw=$(uname -s)
arch_raw=$(uname -m)

case "$os_raw" in
  Linux) os_name="linux" ;;
  Darwin) os_name="darwin" ;;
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
mv -f "$tmp" "$BIN_PATH"
trap - EXIT
chmod +x "$BIN_PATH"

# --- menu shortcut (best effort; never fatal) -----------------------------
if mkdir -p "$SHORTCUT_DIR" 2>/dev/null; then
  cat > "$SHORTCUT_PATH" <<EOF
[Desktop Entry]
Type=Application
Name=SubAlchemy
GenericName=Servidor de legendas
Comment=Servidor local de legendas para Stremio (primeiro plano, sem serviço)
Exec=$BIN_PATH
Terminal=true
Categories=AudioVideo;Utility;
StartupNotify=false
EOF
  command -v update-desktop-database >/dev/null 2>&1 &&
    update-desktop-database "$SHORTCUT_DIR" >/dev/null 2>&1 || true
fi

# --- done -----------------------------------------------------------------
info ""
info "SubAlchemy instalado: $BIN_PATH"
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) info "atenção: $BIN_DIR não está no PATH — adicione ao seu shell profile:" ;;
esac
info ""
info "Para rodar:"
info "  subalchemy                 # ou: $BIN_PATH"
info "  subalchemy --help          # todas as opções"
info ""
info "A URL de configuração é impressa ao iniciar (padrão http://localhost:7777)."
info "Na TV/Stremio, use o endereço da rede local (mesma Wi-Fi) que o banner mostra."
info ""
info "Para desinstalar (apaga o binário e o atalho, preserva seus dados):"
info "  sh desktop/uninstall.sh"
info "  sh desktop/uninstall.sh --purge   # apaga também os dados em ~/.local/share/subalchemy"
