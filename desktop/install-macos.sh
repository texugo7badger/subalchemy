#!/bin/sh
# SubAlchemy installer for macOS — builds a minimal .app bundle so the app
# shows up with its icon in Finder/Launchpad/Dock, installs the binary as
# "subalchemy" (the process name), and wires the LaunchAgent autostart.
#
# No sudo, no service, no login-item prompt trickery: the bundle is a plain
# container and autostart is an opt-in LaunchAgent (default OFF).
#
# Usage:
#   sh install-macos.sh                    # latest release, autostart OFF
#   sh install-macos.sh --autostart        # register start-with-PC
#   sh install-macos.sh --no-autostart     # explicit default
#   SUBALCHEMY_VERSION=v0.1.2 sh install-macos.sh
set -eu

REPO="texugo7badger/subalchemy"
VERSION="${SUBALCHEMY_VERSION:-latest}"
APP_NAME="SubAlchemy"
BUNDLE_ID="com.texugo7badger.subalchemy"
APPS_DIR="$HOME/Applications"
APP_DIR="$APPS_DIR/$APP_NAME.app"
CONTENTS="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS/MacOS"
RES_DIR="$CONTENTS/Resources"
BIN_PATH="$MACOS_DIR/subalchemy"
LAUNCH_AGENT="$HOME/Library/LaunchAgents/$BUNDLE_ID.plist"
AUTOSTART="off"

for arg in "$@"; do
  case "$arg" in
    --autostart) AUTOSTART="on" ;;
    --no-autostart) AUTOSTART="off" ;;
    -h | --help)
      printf '%s\n' \
        "Uso: sh install-macos.sh [--autostart|--no-autostart]" \
        "  --autostart    registra inicio com o PC (padrao: desligado)" \
        "  --no-autostart remove o registro de inicio com o PC" \
        "  SUBALCHEMY_VERSION=vX.Y.Z fixa a versao"
      exit 0
      ;;
    *) printf 'erro: opcao desconhecida: %s\n' "$arg" >&2; exit 1 ;;
  esac
done

info() { printf '%s\n' "$1"; }
die() { printf 'erro: %s\n' "$1" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || die "este instalador e apenas para macOS (use install.sh no Linux)"

case "$(uname -m)" in
  arm64) arch_name="arm64" ;;
  x86_64) arch_name="x64" ;;
  *) die "arquitetura nao suportada: $(uname -m)" ;;
esac

asset="subalchemy-darwin-$arch_name"
base_url="https://github.com/$REPO/releases"
if [ "$VERSION" = "latest" ]; then
  url="$base_url/latest/download/$asset"
else
  url="$base_url/download/$VERSION/$asset"
fi

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

# --- download -------------------------------------------------------------
mkdir -p "$MACOS_DIR" "$RES_DIR"
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT

info "baixando $asset de $url"
curl -fsSL -o "$tmp" "$url" || die "download falhou: $url (ou use wget)"
[ -s "$tmp" ] || die "arquivo baixado vazio: $url"
mv -f "$tmp" "$BIN_PATH"
trap - EXIT
chmod +x "$BIN_PATH"

# --- icon -----------------------------------------------------------------
# Contents/Resources/icon.icns — the same container scripts/make-icons.ts
# commits. Best effort: the bundle still works without it.
ICNS_SRC="$SCRIPT_DIR/icons/icon.icns"
if [ -f "$ICNS_SRC" ]; then
  cp -f "$ICNS_SRC" "$RES_DIR/icon.icns"
  info "icone: $RES_DIR/icon.icns"
else
  info "aviso: $ICNS_SRC nao encontrado — bundle sem icone"
fi

# --- Info.plist -----------------------------------------------------------
cat > "$CONTENTS/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>$APP_NAME</string>
  <key>CFBundleDisplayName</key>
  <string>$APP_NAME</string>
  <key>CFBundleIdentifier</key>
  <string>$BUNDLE_ID</string>
  <key>CFBundleVersion</key>
  <string>${VERSION#v}</string>
  <key>CFBundleShortVersionString</key>
  <string>${VERSION#v}</string>
  <key>CFBundleExecutable</key>
  <string>subalchemy</string>
  <key>CFBundleIconFile</key>
  <string>icon</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>LSMinimumSystemVersion</key>
  <string>11.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>LSUIElement</key>
  <false/>
</dict>
</plist>
EOF

# Gatekeeper quarantine on our own downloaded binary — best effort.
xattr -d com.apple.quarantine "$BIN_PATH" 2>/dev/null || true

# --- autostart (opt-in, default OFF) --------------------------------------
# The app owns the LaunchAgent (src/runtime/autostart.ts writes the same
# label/plist path). We pass flags and let it write/remove its own file.
if [ "$AUTOSTART" = "on" ]; then
  "$BIN_PATH" --autostart --no-open >/dev/null 2>&1 || true
  if [ -f "$LAUNCH_AGENT" ]; then
    launchctl bootstrap "gui/$(id -u)" "$LAUNCH_AGENT" 2>/dev/null || true
    info "inicio com o PC: ATIVADO ($LAUNCH_AGENT)"
  else
    info "inicio com o PC: pedido enviado (o binario grava o plist)"
  fi
else
  "$BIN_PATH" --no-autostart --no-open >/dev/null 2>&1 || true
  launchctl bootout "gui/$(id -u)" "$LAUNCH_AGENT" 2>/dev/null || true
  rm -f "$LAUNCH_AGENT"
  info "inicio com o PC: desligado (padrao). Para ativar: sh install-macos.sh --autostart"
fi

# --- done -----------------------------------------------------------------
info ""
info "SubAlchemy instalado: $APP_DIR"
info "  binario: $BIN_PATH"
info "  processo no Activity Monitor: subalchemy (bundle: $APP_NAME)"
info "  RSS (memoria): Activity Monitor -> subalchemy -> Memory"
info ""
info "Para rodar:"
info "  open -a '$APP_DIR'            # abre o servidor em terminal"
info "  $BIN_PATH                     # direto no shell"
info "  $BIN_PATH --help              # todas as opcoes"
info ""
info "A URL de configuracao e impressa ao iniciar (padrao http://localhost:7777)."
info "Na TV/Stremio, use o endereco da rede local (mesma Wi-Fi) que o banner mostra."
info ""
info "Para desinstalar:"
info "  sh desktop/uninstall.sh --macos          # preserva dados"
info "  sh desktop/uninstall.sh --macos --purge  # apaga dados tambem"
