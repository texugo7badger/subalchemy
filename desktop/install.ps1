# SubAlchemy installer for Windows — single-file binary from GitHub
# Releases into %LOCALAPPDATA%\Programs\SubAlchemy plus a per-user Start
# Menu shortcut carrying the app icon. No admin rights, no service, no
# background task: the app is a foreground server you start yourself.
#
# The binary is renamed to subalchemy.exe — that is what makes Task Manager
# show the process as "subalchemy" instead of a random release asset name.
#
# Autostart is OPT-IN (default OFF) and per-user (HKCU ...\Run, never HKLM).
#
# Usage (PowerShell, from the repo or a checkout of desktop/):
#   powershell -ExecutionPolicy Bypass -File install.ps1
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Autostart
#   powershell -ExecutionPolicy Bypass -File install.ps1 -DesktopShort
#   powershell -ExecutionPolicy Bypass -File install.ps1 -NoAutostart
#   $env:SUBALCHEMY_VERSION = 'v0.1.2'; -File install.ps1   # pinned release

[CmdletBinding()]
param(
    [switch]$Autostart,
    [switch]$NoAutostart,
    [switch]$DesktopShort
)

$ErrorActionPreference = 'Stop'

$Repo = if ($env:SUBALCHEMY_REPO) { $env:SUBALCHEMY_REPO } else { 'texugo7badger/subalchemy' }
$Version = if ($env:SUBALCHEMY_VERSION) { $env:SUBALCHEMY_VERSION } else { 'latest' }
$Asset = 'subalchemy-windows-x64.exe'   # ships x64 only

# Programs dir = Start Menu (per-user, no admin).
$InstallDir = Join-Path $env:LOCALAPPDATA 'Programs\SubAlchemy'
$Dest = Join-Path $InstallDir 'subalchemy.exe'
$IconFile = Join-Path $InstallDir 'icon.ico'

# HKCU Run key — the SAME value name the app itself uses ("SubAlchemy").
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$RunValue = 'SubAlchemy'

$BaseUrl = "https://github.com/$Repo/releases"
$Url = if ($Version -eq 'latest') {
  "$BaseUrl/latest/download/$Asset"
} else {
  "$BaseUrl/download/$Version/$Asset"
}

Write-Host "Instalando SubAlchemy em $InstallDir"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

Write-Host "Baixando $Asset..."
try {
  Invoke-WebRequest -Uri $Url -OutFile $Dest -UseBasicParsing
} catch {
  throw "Download falhou: $Url — verifique a conexao com a Internet e a versao pedida ($Version)."
}
if (-not (Test-Path $Dest) -or (Get-Item $Dest).Length -eq 0) {
  throw "Arquivo baixado vazio: $Url"
}

# --- icon -----------------------------------------------------------------
# Ship the committed .ico next to the binary; the shortcut points at it.
$IconSource = Join-Path $PSScriptRoot 'icons\icon.ico'
if (Test-Path $IconSource) {
  Copy-Item -Force $IconSource $IconFile
} elseif (-not (Test-Path $IconFile)) {
  Write-Host "aviso: icone nao encontrado em $IconSource — atalho ficara sem icone"
}

# --- Start Menu shortcut ---------------------------------------------------
$Programs = [Environment]::GetFolderPath('Programs')
$LnkPath = Join-Path $Programs 'SubAlchemy.lnk'
$Shell = New-Object -ComObject WScript.Shell
$Shortcut = $Shell.CreateShortcut($LnkPath)
$Shortcut.TargetPath = $Dest
$Shortcut.WorkingDirectory = $InstallDir
$Shortcut.Arguments = '--no-open'
$Shortcut.Description = 'Servidor local de legendas para Stremio (primeiro plano)'
if (Test-Path $IconFile) {
  # IconLocation = "path,index" — index 0 = the icon.ico we just copied.
  $Shortcut.IconLocation = "$IconFile,0"
}
$Shortcut.Save()
Write-Host "Atalho no Menu Iniciar: $LnkPath"

# --- optional desktop shortcut --------------------------------------------
if ($DesktopShort) {
  $DeskPath = Join-Path ([Environment]::GetFolderPath('Desktop')) 'SubAlchemy.lnk'
  $D = $Shell.CreateShortcut($DeskPath)
  $D.TargetPath = $Dest
  $D.WorkingDirectory = $InstallDir
  $D.Arguments = '--no-open'
  $D.Description = 'Servidor local de legendas para Stremio (primeiro plano)'
  if (Test-Path $IconFile) { $D.IconLocation = "$IconFile,0" }
  $D.Save()
  Write-Host "Atalho na Area de Trabalho: $DeskPath"
}

# --- autostart (opt-in, default OFF) ---------------------------------------
if ($Autostart -and $NoAutostart) {
  throw 'Use -Autostart OU -NoAutostart, nao os dois.'
}

if ($Autostart) {
  # Same key + value name as src/runtime/autostart.ts so the app's own
  # status/toggle never fights the installer.
  $data = '"' + $Dest + '" --no-open'
  & reg.exe ADD $RunKey /v $RunValue /t REG_SZ /d $data /f | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "falha ao gravar $RunKey\$RunValue" }
  Write-Host "Inicio com o PC: ATIVADO ($RunKey\$RunValue)"
} elseif ($NoAutostart) {
  & reg.exe DELETE $RunKey /v $RunValue /f 2>&1 | Out-Null
  Write-Host 'Inicio com o PC: DESATIVADO (padrao).'
} else {
  # Default OFF — never silently enabled. Make sure no stale value survives
  # from an older install, but only our own value name.
  & reg.exe QUERY $RunKey /v $RunValue 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) {
    Write-Host "Inicio com o PC: ja estava ativo (mantido). Para remover: -NoAutostart"
  } else {
    Write-Host 'Inicio com o PC: desligado (padrao). Para ativar: -Autostart'
  }
}

Write-Host ''
Write-Host "SubAlchemy instalado: $Dest"
if (Test-Path $IconFile) { Write-Host "Icone: $IconFile" }
Write-Host ''
Write-Host 'Para rodar:'
Write-Host '  subalchemy.exe                # ou use o atalho no Menu Iniciar'
Write-Host '  subalchemy.exe --help         # todas as opcoes'
Write-Host ''
Write-Host 'No Gerenciador de Tarefas o processo aparece como: subalchemy'
Write-Host 'Para ver a memoria (RSS): coluna "Memoria" em Detalhes, ou'
Write-Host '  Get-Process subalchemy | Select-Object Name, @{n="RSS_MB";e={[math]::Round($_.WorkingSet64/1MB,1)}}'
Write-Host ''
Write-Host 'A URL de configuracao e impressa ao iniciar (padrao http://localhost:7777).'
Write-Host 'Na TV/Stremio, use o endereco da rede local (mesma Wi-Fi) do banner.'
Write-Host 'Se o Windows Firewall perguntar, permita para "Redes privadas".'
Write-Host ''
Write-Host 'Para desinstalar (atalho, pasta do programa e inicio com o PC; preserva dados):'
Write-Host "  powershell -ExecutionPolicy Bypass -File desktop\uninstall.ps1"
Write-Host "  powershell -ExecutionPolicy Bypass -File desktop\uninstall.ps1 -Purge   # apaga dados tambem"
