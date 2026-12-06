# SubAlchemy installer for Windows — single-file binary from GitHub
# Releases into %LOCALAPPDATA%\SubAlchemy plus a per-user Start Menu
# shortcut. No admin rights, no service, no background task: the app is a
# foreground server you start yourself (or from the shortcut).
#
# Usage (PowerShell, from the repo or a checkout of desktop/):
#   powershell -ExecutionPolicy Bypass -File install.ps1
#   $env:SUBALCHEMY_VERSION = 'v0.1.0'; -File install.ps1   # pinned release

$ErrorActionPreference = 'Stop'

$Repo = if ($env:SUBALCHEMY_REPO) { $env:SUBALCHEMY_REPO } else { 'texugo7badger/subalchemy' }
$Version = if ($env:SUBALCHEMY_VERSION) { $env:SUBALCHEMY_VERSION } else { 'latest' }
$Asset = 'subalchemy-windows-x64.exe'   # v0.1.0 ships x64 only
$InstallDir = Join-Path $env:LOCALAPPDATA 'SubAlchemy'
$Dest = Join-Path $InstallDir 'subalchemy.exe'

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

# Per-user Start Menu shortcut (no admin required).
$Programs = [Environment]::GetFolderPath('Programs')
$LnkPath = Join-Path $Programs 'SubAlchemy.lnk'
$Shell = New-Object -ComObject WScript.Shell
$Shortcut = $Shell.CreateShortcut($LnkPath)
$Shortcut.TargetPath = $Dest
$Shortcut.WorkingDirectory = $InstallDir
$Shortcut.Description = 'Servidor local de legendas para Stremio (primeiro plano)'
$Shortcut.Save()

Write-Host ''
Write-Host "SubAlchemy instalado: $Dest"
Write-Host ''
Write-Host 'Para rodar:'
Write-Host '  subalchemy.exe                # ou use o atalho no Menu Iniciar'
Write-Host '  subalchemy.exe --help         # todas as opcoes'
Write-Host ''
Write-Host 'A URL de configuracao e impressa ao iniciar (padrao http://localhost:7777).'
Write-Host 'Na TV/Stremio, use o endereco da rede local (mesma Wi-Fi) do banner.'
Write-Host 'Se o Windows Firewall perguntar, permita para "Redes privadas".'
Write-Host ''
Write-Host 'Para desinstalar (apaga o binario e o atalho, preserva seus dados):'
Write-Host "  Remove-Item '$Dest', '$LnkPath'"
Write-Host "  Remove-Item '$InstallDir' -Recurse   # apenas se quiser apagar os dados tambem"
