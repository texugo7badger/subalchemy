#!/bin/sh
# SubAlchemy installer for macOS — v0.1.4: a real .app that lives in the
# MENU BAR (LSUIElement=true — no Dock icon), with our own .icns.
#
# Builds ~/Applications/SubAlchemy.app:
#   Contents/MacOS/SubAlchemy        launcher (execs the binary hidden)
#   Contents/MacOS/subalchemy       the real server (process name)
#   Contents/MacOS/subalchemy.png    tray icon (runtime candidate)
#   Contents/Resources/icon.icns    bundle icon (CFBundleIconFile=icon)
#   Contents/Resources/traybin/tray_darwin_release   systray2 helper
#   Contents/Info.plist             CFBundleIdentifier com.texugo7badger.subalchemy
#
# The launcher passes --background --tray --no-open: the server detaches with
# a tray icon and never opens a browser — TV/Stremio keeps serving with every
# window closed. Autostart is an opt-in LaunchAgent (default OFF).
#
# Uso:
#   sh install-macos.sh                    # release latest, autostart OFF
#   sh install-macos.sh --autostart        # inicia com o PC
#   sh install-macos.sh --no-autostart     # remove (padrão)
#   sh install-macos.sh --uninstall [--purge]
#   SUBALCHEMY_VERSION=v0.1.4 sh install-macos.sh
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
LAUNCHER="$MACOS_DIR/$APP_NAME"
LAUNCH_AGENT="$HOME/Library/LaunchAgents/$BUNDLE_ID.plist"
DATA_DIR="$HOME/Library/Application Support/SubAlchemy"
AUTOSTART="off"
UNINSTALL="off"
PURGE="off"

for arg in "$@"; do
  case "$arg" in
    --autostart) AUTOSTART="on" ;;
    --no-autostart) AUTOSTART="off" ;;
    --uninstall) UNINSTALL="on" ;;
    --purge) PURGE="on" ;;
    -h | --help)
      printf '%s\n' \
        "Uso: sh install-macos.sh [--autostart|--no-autostart] [--uninstall [--purge]]" \
        "  --autostart     registra início com o PC (padrão: desligado)" \
        "  --no-autostart   remove o registro de início com o PC" \
        "  --uninstall      para e remove o .app, o LaunchAgent e os atalhos" \
        "  --purge          com --uninstall: apaga também ~/Library/Application Support/SubAlchemy" \
        "  SUBALCHEMY_VERSION=vX.Y.Z fixa a versão"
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

# --- uninstall mode --------------------------------------------------------
if [ "$UNINSTALL" = "on" ]; then
  info "parando a instancia em execucao (se houver)..."
  if [ -x "$BIN_PATH" ]; then
    "$BIN_PATH" --stop >/dev/null 2>&1 || true
  fi
  pkill -x subalchemy 2>/dev/null || true
  launchctl bootout "gui/$(id -u)" "$LAUNCH_AGENT" 2>/dev/null || true
  rm -f "$LAUNCH_AGENT"
  rm -rf "$APP_DIR"
  info "removido: $APP_DIR, LaunchAgent"
  if [ "$PURGE" = "on" ]; then
    rm -rf "$DATA_DIR"
    info "dados apagados: $DATA_DIR (--purge)"
  else
    info "dados preservados em: $DATA_DIR (apagar: sh install-macos.sh --uninstall --purge)"
  fi
  exit 0
fi
[ "$PURGE" = "on" ] && die "--purge exige --uninstall"

# --- download the binary into the bundle ----------------------------------
mkdir -p "$MACOS_DIR" "$RES_DIR/traybin"
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT

info "baixando $asset de $url"
curl -fsSL -o "$tmp" "$url" || die "download falhou: $url (ou use wget)"
[ -s "$tmp" ] || die "arquivo baixado vazio: $url"
mv -f "$tmp" "$BIN_PATH"
trap - EXIT
chmod +x "$BIN_PATH"

# --- launcher: the bundle executable is a tiny shell script ---------------
# `open -a SubAlchemy` runs THIS; it execs the binary hidden with a tray icon,
# so the app never opens a terminal or a browser window.
cat > "$LAUNCHER" <<'EOF'
#!/bin/sh
# SubAlchemy.app — starts the server hidden (background + tray, no window).
DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec "$DIR/subalchemy" --background --tray --no-open "$@"
EOF
chmod +x "$LAUNCHER"

# --- icon (bundle + tray) -------------------------------------------------
ICNS_SRC="$SCRIPT_DIR/icons/icon.icns"
if [ -f "$ICNS_SRC" ]; then
  cp -f "$ICNS_SRC" "$RES_DIR/icon.icns"
  info "icone: $RES_DIR/icon.icns"
else
  info "aviso: $ICNS_SRC nao encontrado — bundle sem icone"
fi
# Tray icon: the runtime probes join(execPath, '..', 'subalchemy.png').
if [ -f "$SCRIPT_DIR/icons/icon-32.png" ]; then
  cp -f "$SCRIPT_DIR/icons/icon-32.png" "$MACOS_DIR/subalchemy.png"
fi

# --- tray helper (systray2) ----------------------------------------------
# Resources/traybin/ per spec; a symlink makes it visible at the runtime
# candidate too (dirname(execPath)/traybin). Falls back to the release asset,
# then to the helper embedded in the binary.
install_tray_helper() {
  for candidate in \
    "$SCRIPT_DIR/traybin/tray_darwin_release" \
    "$SCRIPT_DIR/../node_modules/systray2/traybin/tray_darwin_release"; do
    if [ -f "$candidate" ]; then
      cp -f "$candidate" "$RES_DIR/traybin/tray_darwin_release"
      return 0
    fi
  done
  local url
  if [ "$VERSION" = "latest" ]; then
    url="$base_url/latest/download/tray_darwin_release"
  else
    url="$base_url/download/$VERSION/tray_darwin_release"
  fi
  curl -fsSL -o "$RES_DIR/traybin/tray_darwin_release" "$url" 2>/dev/null ||
    rm -f "$RES_DIR/traybin/tray_darwin_release"
  [ -f "$RES_DIR/traybin/tray_darwin_release" ]
}
if install_tray_helper; then
  chmod 755 "$RES_DIR/traybin/tray_darwin_release"
  ln -sfn ../Resources/traybin "$MACOS_DIR/traybin"
  info "helper da bandeja: $RES_DIR/traybin/tray_darwin_release"
else
  info "aviso: helper da bandeja nao encontrado — o binario usa o helper embutido"
fi

# --- Info.plist -----------------------------------------------------------
# LSUIElement=true => the app is a MENU BAR agent: no Dock icon, no window.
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
  <string>$APP_NAME</string>
  <key>CFBundleIconFile</key>
  <string>icon</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>LSMinimumSystemVersion</key>
  <string>11.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
EOF

# Gatekeeper quarantine on our own downloaded files — best effort.
xattr -d com.apple.quarantine "$BIN_PATH" "$LAUNCHER" 2>/dev/null || true

# --- tray icon in the data dir (runtime candidate) -----------------------
mkdir -p "$DATA_DIR" 2>/dev/null || true
if [ -f "$SCRIPT_DIR/icons/icon-32.png" ]; then
  cp -f "$SCRIPT_DIR/icons/icon-32.png" "$DATA_DIR/icon-32.png" 2>/dev/null || true
fi

# --- autostart (opt-in, default OFF) --------------------------------------
# The binary owns the LaunchAgent (src/runtime/autostart.ts writes the same
# label/plist path and the --background --tray --no-open arguments).
if [ "$AUTOSTART" = "on" ]; then
  "$BIN_PATH" --autostart --install-path "$BIN_PATH" --no-open >/dev/null 2>&1 || true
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
info "  launcher: $LAUNCHER (exec: --background --tray --no-open)"
info "  menu bar (LSUIElement): sem icone no Dock; bandeja com o selo"
info "  processo no Activity Monitor: subalchemy (bundle: $APP_NAME)"
info ""
info "Para rodar (sem janela, com icone na barra de menus):"
info "  open -a '$APP_DIR'                 # inicia escondido com tray"
info "  $BIN_PATH --background --tray     # mesmo caminho, direto"
info "  $BIN_PATH --open                  # abre a pagina de configuracao"
info "  $BIN_PATH --status | --stop       # estado / encerra"
info "  botao direito no icone da bandeja -> Sair"
info ""
info "A URL de configuracao fica no log e em: subalchemy --status (padrao http://localhost:7777)."
info "Na TV/Stremio, use o endereco da rede local (mesma Wi-Fi) que o banner mostra."
info ""
info "Para desinstalar (preserva dados):"
info "  sh install-macos.sh --uninstall"
info "  sh install-macos.sh --uninstall --purge   # apaga tambem $DATA_DIR"
