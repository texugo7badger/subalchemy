' SubAlchemy — launcher silencioso para o Windows.
' wscript.exe executa isto: nenhum console, nenhuma janela. O binário roda
' em segundo plano (--background) com ícone de bandeja (--tray) e sem abrir
' navegador (--no-open); o servidor da TV/Stremio continua de pé escondido.
' Instalado por desktop/install.ps1 em %LOCALAPPDATA%\Programs\SubAlchemy.
Option Explicit
Dim sh, dir
Set sh = CreateObject("WScript.Shell")
dir = Left(WScript.ScriptFullName, InStrRev(WScript.ScriptFullName, "\"))
sh.Run """" & dir & "subalchemy.exe"" --background --tray --no-open", 0, False
Set sh = Nothing
