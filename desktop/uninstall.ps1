# SubAlchemy uninstaller for Windows — removes only our own paths: the
# Start Menu shortcut, the optional desktop shortcut, the program directory
# (which holds subalchemy.exe and icon.ico) and the HKCU autostart value.
# User data (config, cache, logs) is never touched unless -Purge is given.
#
# Usage (PowerShell, from the repo or a checkout of desktop/):
#   powershell -ExecutionPolicy Bypass -File uninstall.ps1
#   powershell -ExecutionPolicy Bypass -File uninstall.ps1 -Purge
#   powershell -ExecutionPolicy Bypass -File uninstall.ps1 -DesktopShort

[CmdletBinding()]
param(
    [switch]$Purge,
    [switch]$DesktopShort
)

$ErrorActionPreference = 'SilentlyContinue'

$InstallDir = Join-Path $env:LOCALAPPDATA 'Programs\SubAlchemy'
$Dest = Join-Path $InstallDir 'subalchemy.exe'
$Programs = [Environment]::GetFolderPath('Programs')
$LnkPath = Join-Path $Programs 'SubAlchemy.lnk'
$DeskPath = Join-Path ([Environment]::GetFolderPath('Desktop')) 'SubAlchemy.lnk'
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$RunValue = 'SubAlchemy'
$DataDir = Join-Path $env:LOCALAPPDATA 'SubAlchemy'

$removed = 0

function Remove-Own([string]$Path, [string]$Label) {
    if (Test-Path $Path) {
        Remove-Item -Force -Recurse -Path $Path
        Write-Host "removido ($Label): $Path"
        $script:removed++
    }
}

Remove-Own $LnkPath 'atalho Menu Iniciar'
if ($DesktopShort) { Remove-Own $DeskPath 'atalho Area de Trabalho' }

# Autostart value — ours only ("SubAlchemy"), HKCU, never HKLM.
$probe = & reg.exe QUERY $RunKey /v $RunValue 2>&1
if ($LASTEXITCODE -eq 0) {
    & reg.exe DELETE $RunKey /v $RunValue /f 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "removido (inicio com o PC): $RunKey\$RunValue"
        $removed++
    }
}

# Program directory: subalchemy.exe + icon.ico. Only our own dir.
Remove-Own $InstallDir 'pasta do programa'

if ($removed -eq 0) {
    Write-Host 'nada para remover (caminhos do SubAlchemy ja ausentes).'
}

if ($Purge) {
    if (Test-Path $DataDir) {
        Remove-Item -Force -Recurse -Path $DataDir
        Write-Host "removido (dados): $DataDir"
    } else {
        Write-Host "sem dados para apagar em $DataDir"
    }
} elseif (Test-Path $DataDir) {
    Write-Host "dados preservados em $DataDir (use -Purge para apagar tambem)."
}

Write-Host 'SubAlchemy desinstalado.'
