# SubAlchemy installer for Windows — v0.1.4: an APP, not a script.
#
# Installs per-user into %LOCALAPPDATA%\Programs\SubAlchemy (no admin):
#   subalchemy.exe                 the server (process name: subalchemy)
#   traybin\tray_windows_release.exe   systray2 tray helper (best effort)
#   icon.ico                       the SubAlchemy seal (multi-res)
#   launcher.vbs                   starts the server HIDDEN (window style 0)
#
# Start Menu (and optional Desktop) shortcuts target wscript.exe + launcher.vbs
# with IconLocation=icon.ico — no console window ever. The process runs in the
# background with a tray icon; the TV/Stremio server keeps serving with every
# window closed.
#
# Autostart is OPT-IN (default OFF), per-user (HKCU ...\Run, never HKLM):
#   HKCU\...\Run\SubAlchemy = "C:\...\wscript.exe" "C:\...\launcher.vbs"
#
# Usage (PowerShell, from the repo or a checkout of desktop/):
#   powershell -ExecutionPolicy Bypass -File install.ps1
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Autostart
#   powershell -ExecutionPolicy Bypass -File install.ps1 -DesktopShort
#   powershell -ExecutionPolicy Bypass -File install.ps1 -NoAutostart
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall          # keeps data
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall -Purge    # wipes data
#   $env:SUBALCHEMY_VERSION = 'v0.1.4'; -File install.ps1   # pinned release

[CmdletBinding()]
param(
    [switch]$Autostart,
    [switch]$NoAutostart,
    [switch]$DesktopShort,
    [switch]$Uninstall,
    [switch]$Purge
)

$ErrorActionPreference = 'Stop'

$Repo = if ($env:SUBALCHEMY_REPO) { $env:SUBALCHEMY_REPO } else { 'texugo7badger/subalchemy' }
$Version = if ($env:SUBALCHEMY_VERSION) { $env:SUBALCHEMY_VERSION } else { 'latest' }
$Asset = 'subalchemy-windows-x64.exe'   # ships x64 only

# --- layout ----------------------------------------------------------------
$InstallDir = Join-Path $env:LOCALAPPDATA 'Programs\SubAlchemy'
$Dest       = Join-Path $InstallDir 'subalchemy.exe'
$IconFile   = Join-Path $InstallDir 'icon.ico'
$VbsFile    = Join-Path $InstallDir 'launcher.vbs'
$TrayDir    = Join-Path $InstallDir 'traybin'
$TrayExe    = Join-Path $TrayDir 'tray_windows_release.exe'
$DataDir    = Join-Path $env:LOCALAPPDATA 'SubAlchemy'
$WScript    = Join-Path $env:SystemRoot 'System32\wscript.exe'

# HKCU Run key — the SAME value name the app itself uses ("SubAlchemy").
$RunKey   = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$RunValue = 'SubAlchemy'

$Programs = [Environment]::GetFolderPath('Programs')
$StartLnk = Join-Path $Programs 'SubAlchemy.lnk'
$DeskLnk  = Join-Path ([Environment]::GetFolderPath('Desktop')) 'SubAlchemy.lnk'

$BaseUrl = "https://github.com/$Repo/releases"
$Url = if ($Version -eq 'latest') {
  "$BaseUrl/latest/download/$Asset"
} else {
  "$BaseUrl/download/$Version/$Asset"
}

# launcher.vbs fallback — byte-identical intent to desktop\launcher.vbs.
$VbsSource = @'
' SubAlchemy launcher — starts the server HIDDEN (no console window at all).
Option Explicit
Dim sh, fso, dir, exe, cmdline
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
exe = dir & "\subalchemy.exe"
If Not fso.FileExists(exe) Then
  MsgBox "subalchemy.exe nao encontrado em:" & vbCrLf & dir, vbCritical, "SubAlchemy"
  WScript.Quit 1
End If
sh.CurrentDirectory = dir
cmdline = """" & exe & """ --background --tray --no-open"
sh.Run cmdline, 0, False
Set fso = Nothing
Set sh = Nothing
'@

function Remove-SubAlchemyAutostart {
    if (Test-Path $RunKey) {
        $existing = Get-ItemProperty -Path $RunKey -Name $RunValue -ErrorAction SilentlyContinue
        if ($null -ne $existing) {
            & reg.exe DELETE $RunKey /v $RunValue /f 2>&1 | Out-Null
            Write-Host "Inicio com o PC: REMOVIDO ($RunKey\$RunValue)"
        }
    }
}

function Stop-SubAlchemy {
    # Graceful first (PID file + tray teardown), force as belt and braces.
    if (Test-Path $Dest) {
        try { & $Dest --stop 2>&1 | Out-Null } catch { }
    }
    Start-Sleep -Milliseconds 600
    $procs = Get-Process -Name 'subalchemy' -ErrorAction SilentlyContinue
    if ($procs) {
        $procs | Stop-Process -Force -ErrorAction SilentlyContinue
        Write-Host 'Processo subalchemy.exe encerrado.'
    } else {
        Write-Host 'Nenhum processo subalchemy.exe em execucao.'
    }
}

# --- uninstall -------------------------------------------------------------
if ($Uninstall) {
    Write-Host 'Desinstalando SubAlchemy...'
    Remove-SubAlchemyAutostart
    Stop-SubAlchemy
    foreach ($lnk in @($StartLnk, $DeskLnk)) {
        if (Test-Path $lnk) { Remove-Item -Force $lnk }
    }
    if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir }
    Write-Host "Removido: atalhos, autostart e $InstallDir"
    if ($Purge) {
        if (Test-Path $DataDir) { Remove-Item -Recurse -Force $DataDir }
        Write-Host "Dados apagados: $DataDir (-Purge)"
    } else {
        Write-Host "Dados preservados em: $DataDir (apagar: -Uninstall -Purge)"
    }
    return
}
if ($Purge) { throw '-Purge exige -Uninstall.' }

# --- install ---------------------------------------------------------------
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

# --- icon (Explorer / Task Manager get it from the .exe itself) ------------
# scripts/patch-exe-icon.ts stamps the .exe at build time; the .ico next to it
# feeds the shortcuts and the tray fallback.
$IconSource = Join-Path $PSScriptRoot 'icons\icon.ico'
if (Test-Path $IconSource) {
    Copy-Item -Force $IconSource $IconFile
} elseif (-not (Test-Path $IconFile)) {
    Write-Host "aviso: icone nao encontrado em $IconSource — atalho ficara sem icone"
}

# --- tray helper (systray2) ------------------------------------------------
# Order: repo checkout's node_modules -> release asset -> skip (the binary
# embeds the helper and verifies it into %LOCALAPPDATA%\SubAlchemy\traybin).
New-Item -ItemType Directory -Force -Path $TrayDir | Out-Null
$TraySource = Join-Path $PSScriptRoot '..\node_modules\systray2\traybin\tray_windows_release.exe'
$TrayUrlAsset = 'tray_windows_release.exe'
$TrayUrl = if ($Version -eq 'latest') {
  "$BaseUrl/latest/download/$TrayUrlAsset"
} else {
  "$BaseUrl/download/$Version/$TrayUrlAsset"
}
$haveTray = $false
if (Test-Path $TraySource) {
    Copy-Item -Force $TraySource $TrayExe
    $haveTray = $true
} else {
    try {
        Invoke-WebRequest -Uri $TrayUrl -OutFile $TrayExe -UseBasicParsing
        if ((Test-Path $TrayExe) -and ((Get-Item $TrayExe).Length -gt 0)) { $haveTray = $true }
    } catch { }
}
if ($haveTray) {
    Write-Host "Helper da bandeja: $TrayExe"
} else {
    if (Test-Path $TrayExe) { Remove-Item -Force $TrayExe }
    Write-Host 'aviso: helper da bandeja nao encontrado — o binario usa o helper embutido'
}

# --- launcher.vbs ----------------------------------------------------------
# Repo copy wins; otherwise the embedded fallback above writes the same file.
$VbsRepo = Join-Path $PSScriptRoot 'launcher.vbs'
if (Test-Path $VbsRepo) {
    Copy-Item -Force $VbsRepo $VbsFile
} else {
    Set-Content -Path $VbsFile -Value $VbsSource -Encoding ASCII
}
Write-Host "Launcher: $VbsFile"

# --- shortcuts: wscript.exe + launcher.vbs -> zero console windows ---------
$Shell = New-Object -ComObject WScript.Shell
$StartShortcut = $Shell.CreateShortcut($StartLnk)
$StartShortcut.TargetPath = $WScript
$StartShortcut.Arguments = '"' + $VbsFile + '"'
$StartShortcut.WorkingDirectory = $InstallDir
$StartShortcut.Description = 'SubAlchemy — servidor de legendas em segundo plano (icone na bandeja)'
if (Test-Path $IconFile) { $StartShortcut.IconLocation = "$IconFile,0" }
$StartShortcut.Save()
Write-Host "Atalho no Menu Iniciar: $StartLnk"

if ($DesktopShort) {
    $D = $Shell.CreateShortcut($DeskLnk)
    $D.TargetPath = $WScript
    $D.Arguments = '"' + $VbsFile + '"'
    $D.WorkingDirectory = $InstallDir
    $D.Description = 'SubAlchemy — servidor de legendas em segundo plano (icone na bandeja)'
    if (Test-Path $IconFile) { $D.IconLocation = "$IconFile,0" }
    $D.Save()
    Write-Host "Atalho na Area de Trabalho: $DeskLnk"
}

# --- autostart (opt-in, default OFF) ---------------------------------------
if ($Autostart -and $NoAutostart) {
    throw 'Use -Autostart OU -NoAutostart, nao os dois.'
}

if ($Autostart) {
    # Same value name as src/runtime/autostart.ts so the app's own toggle
    # never fights the installer. wscript.exe -> no console at login.
    $data = '"' + $WScript + '" "' + $VbsFile + '"'
    & reg.exe ADD $RunKey /v $RunValue /t REG_SZ /d $data /f | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "falha ao gravar $RunKey\$RunValue" }
    Write-Host "Inicio com o PC: ATIVADO ($RunKey\$RunValue)"
} elseif ($NoAutostart) {
    Remove-SubAlchemyAutostart
} else {
    # Default OFF — never silently enabled; only our own value name is touched.
    $existing = Get-ItemProperty -Path $RunKey -Name $RunValue -ErrorAction SilentlyContinue
    if ($null -ne $existing) {
        Write-Host 'Inicio com o PC: ja estava ativo (mantido). Para remover: -NoAutostart'
    } else {
        Write-Host 'Inicio com o PC: desligado (padrao). Para ativar: -Autostart'
    }
}

Write-Host ''
Write-Host "SubAlchemy instalado: $Dest"
if (Test-Path $IconFile) { Write-Host "Icone: $IconFile" }
Write-Host ''
Write-Host 'Para rodar (sem janela, com icone na bandeja):'
Write-Host '  Menu Iniciar -> SubAlchemy            # inicia escondido via launcher.vbs'
Write-Host '  subalchemy.exe --background --tray    # mesmo caminho, direto'
Write-Host '  subalchemy.exe --open                 # abre a pagina de configuracao'
Write-Host '  subalchemy.exe --status | --stop      # estado / encerra'
Write-Host '  botao direito no icone da bandeja -> Sair'
Write-Host ''
Write-Host 'No Gerenciador de Tarefas o processo aparece como: subalchemy.exe'
Write-Host 'A URL de configuracao fica no log e em: subalchemy.exe --status'
Write-Host 'Na TV/Stremio, use o endereco da rede local do PC. Se o Firewall perguntar,'
Write-Host 'permita para "Redes privadas".'
Write-Host ''
Write-Host 'Para desinstalar (preserva dados):'
Write-Host '  powershell -ExecutionPolicy Bypass -File desktop\install.ps1 -Uninstall'
Write-Host '  powershell -ExecutionPolicy Bypass -File desktop\install.ps1 -Uninstall -Purge'
