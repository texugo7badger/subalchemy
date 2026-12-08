# Instalação — SubAlchemy

O SubAlchemy é um **app de bandeja**: você abre uma vez, ele roda escondido em
segundo plano com um ícone na bandeja/menu bar, e TV + Stremio continuam usando
o servidor pela rede local **mesmo com todas as janelas fechadas**. Nenhum
terminal fica aberto. Este documento cobre Windows, macOS, Linux, LAN/TV,
firewall, como abrir/parar e onde ficam os dados.

## Windows

1. Rode o instalador (PowerShell, sem administrador):

   ```powershell
   powershell -ExecutionPolicy Bypass -File desktop\install.ps1
   ```

   Ele instala em `%LOCALAPPDATA%\Programs\SubAlchemy`:
   `subalchemy.exe`, `traybin\tray_windows_release.exe`, `icon.ico` e
   `launcher.vbs`; cria um atalho no Menu Iniciar (e outro na Área de Trabalho
   com `-DesktopShort`). O atalho chama `wscript.exe launcher.vbs` — **nenhuma
   janela de console aparece**, nem ao abrir nem no login.
2. **SmartScreen**: o binário é auto-compilado e ainda sem assinatura. Na
   primeira execução o Windows pode mostrar *"Proteção do seu computador"*.
   Clique em **Mais informações → Executar mesmo assim**.
3. Se o firewall perguntar, permita o acesso em **Redes privadas**.
4. O ícone do **.exe em si** (Explorer, barra de tarefas, Gerenciador de
   Tarefas) é gravado no recurso PE pelo build — não é só o atalho.

```powershell
# abrir a configuração no navegador (inicia em background se preciso)
subalchemy.exe --open
# parar o servidor (ou botão direito no ícone da bandeja)
subalchemy.exe --stop
# estado em JSON (código 0 = rodando, 3 = parado)
subalchemy.exe --status
```

## macOS

1. Rode `sh desktop/install-macos.sh`. Ele monta
   `~/Applications/SubAlchemy.app` com ícone em `Contents/Resources/icon.icns`,
   binário + `traybin/tray_darwin_release`, e `LSUIElement=true`: o app vive na
   **menu bar**, sem ícone no Dock.
2. O launcher do bundle executa o binário com `--background --tray --no-open`.
3. **Gatekeeper**: o instalador remove a quarentena e aplica assinatura
   ad-hoc (`codesign -s -`). Se o macOS ainda bloquear, use **Ajustes do
   Sistema → Privacidade e Segurança → Abrir mesmo assim**.

```sh
open -a "$HOME/Applications/SubAlchemy.app"   # inicia escondido, com tray
"$HOME/Applications/SubAlchemy.app/Contents/MacOS/subalchemy" --open
"$HOME/Applications/SubAlchemy.app/Contents/MacOS/subalchemy" --stop
```

## Linux

```sh
sh desktop/install.sh            # instala binário, tray helper, ícone e menu
sh desktop/install.sh --autostart
```

Instala em `~/.local/bin/subalchemy` e `~/.local/bin/traybin/tray_linux_release`,
o ícone em `~/.local/share/subalchemy/icons/`, e
`~/.local/share/applications/subalchemy.desktop` com
`Terminal=false`, `StartupWMClass=subalchemy` e as ações **Abrir configuração**
(`--open`) e **Parar** (`--stop`). O item de menu inicia com
`--background --tray`: fecha o terminal, o servidor continua.

> **GNOME:** o ícone da bandeja precisa da extensão **AppIndicator**
> (`gnome-shell-extension-appindicator` / pacote `ubuntu-appindicators` no
> Ubuntu). O instalador avisa se ela não estiver ativa; sem ela o app roda
> normalmente, mas o ícone pode ficar invisível. Faça logout/login após ativar.

Sem o instalador, manualmente:

```sh
chmod +x subalchemy-linux-x64
./subalchemy-linux-x64 --background --tray
```

Verifique a integridade com o checksum da release:

```sh
sha256sum -c checksums.txt
```

## Ícone, bandeja e segundo plano

O ícone é o **selo do caldeirão com aro dourado** — a mesma marca do site,
gerada de `public/assets/logo.svg` por `bun run icons` e gravada em
`desktop/icons/` (`icon-16.png` … `icon-512.png`, `icon.ico`, `icon.icns`).

| SO | Instalação | Ícone | Onde fica ao rodar |
| --- | --- | --- | --- |
| Linux | `sh desktop/install.sh` | `~/.local/share/subalchemy/icons/icon-256.png` + `subalchemy.desktop` (`Exec=… --background --tray`, `Terminal=false`, ações Open/Stop) | bandeja do sistema (`--tray`) |
| Windows | `desktop\install.ps1` | ícone **no PE** de `subalchemy.exe` + `IconLocation=…\icon.ico` no atalho; atalho → `wscript.exe launcher.vbs` | bandeja, sem console |
| macOS | `sh desktop/install-macos.sh` | `SubAlchemy.app` (`CFBundleIconFile=icon`, `LSUIElement=true`) | menu bar, sem Dock |

Em todos os SO o binário é instalado **com o nome `subalchemy`** — é isso
que faz o processo aparecer assim no `htop`, no Gerenciador de Tarefas e no
Activity Monitor. O build do Windows roda `scripts/patch-exe-icon.ts` (resedit,
JS puro) depois de compilar e relê o recurso para provar que o grupo de ícones
tem as 5 imagens do `icon.ico`.

### Início com o PC (opt-in, padrão OFF)

```sh
sh desktop/install.sh --autostart        # Linux: ~/.config/autostart/subalchemy.desktop
sh desktop/install.sh --no-autostart     # remove (padrão)
sh desktop/install-macos.sh --autostart  # macOS: LaunchAgent
sh desktop/install-macos.sh --no-autostart
```

```powershell
desktop\install.ps1 -Autostart           # Windows: HKCU\...\Run "SubAlchemy"
desktop\install.ps1 -NoAutostart         # remove (padrão)
```

As entradas são idempotentes, só tocam o SubAlchemy e iniciam **escondido**
(`--background --tray --no-open`), nunca abrindo navegador ou terminal. No
Windows o valor do registro aponta para `wscript.exe "…\launcher.vbs"`, então
o login também não pisca console.

### Quanto de RAM ele usa?

É um processo único em segundo plano, sem serviço e sem daemon — a memória
(RSS) fica visível em:

- **Linux:** `htop`/`btop` → proc `subalchemy`, ou `ps -o rss= -C subalchemy`.
- **Windows:** Gerenciador de Tarefas → Detalhes → `subalchemy.exe` → coluna
  *Memória*, ou PowerShell:

  ```powershell
  Get-Process subalchemy | Select-Object Name, @{n="RSS_MB";e={[math]::Round($_.WorkingSet64/1MB,1)}}
  ```

- **macOS:** Monitor de Atividade → `subalchemy` → Memória.

O número medido é reportado junto da release — não há valor estimado aqui.

## LAN / TV (Stremio)

1. PC e TV na **mesma rede** (mesma Wi-Fi ou cabo).
2. Inicie o SubAlchemy sem flags: ele escuta em `0.0.0.0` e o banner imprime
   `Local` e `Rede`. Use o endereço **Rede** (ex.: `http://192.168.1.10:7777`)
   no Stremio da TV.
3. Para testar no navegador do PC: `http://localhost:7777/configure`.
4. Só precisa da TV alcançar a porta **7777** (ou a que você escolheu com
   `--port`; o fallback cobre 7777–7787).
5. Servidor em nuvem (VPS): modo `--server` + Docker — ver `docs/` do repo.

### Firewall

- **Linux (ufw):** `sudo ufw allow from 192.168.0.0/16 to any port 7777 proto tcp`
- **Windows:** no prompt do firewall, permita "Redes privadas" para o
  `subalchemy.exe` (ou `New-NetFirewallRule -DisplayName SubAlchemy -Direction Inbound -Protocol TCP -LocalPort 7777 -Profile Private`).
- **macOS:** `sudo /usr/libexec/ApplicationFirewall/socketfilterfw --add ./subalchemy-darwin-arm64`

Se estiver numa rede **pública** (sem endereço 192.168/10./172.16-31), o
SubAlchemy avisa uma única vez — use `--local-only` se não quiser exposição.

## Instalação local (HTTP) — Desktop e TV

O servidor local é **HTTP puro** — de propósito. O botão de deep link
`stremio://` só é oferecido em origem **HTTPS real** (a VPS com
`BASE_URL=https://…`), porque o Stremio converte `stremio://` em HTTPS e o
servidor local HTTP não responde a esse fetch. Instale local assim:

1. Rode o binário e abra `http://127.0.0.1:7777/configure`
   (`/en/configure` para inglês). Escolha os idiomas e **salve**.
2. **Copie** o URL certo para o aparelho (a página mostra os dois, e a LAN
   também como QR):

   - **Stremio desktop (mesmo PC):** `http://127.0.0.1:<porta>/<config>/manifest.json`
   - **TV / outro aparelho:** `http://<IP-LAN-do-PC>:<porta>/<config>/manifest.json`
     (o QR aponta sempre para o IP da LAN, **nunca** para `localhost`).

3. **Desktop Stremio:** Addons → **Adicionar addon** → cole o URL HTTP.
   Não use o botão `stremio://` para instalação local.
4. **TV:** Stremio → **Addons** → **Instalar de URL** → cole o URL da LAN
   (ou escaneie o QR). PC ligado, TV e PC na mesma rede, porta TCP `<porta>`
   liberada no firewall (ver [Firewall](#firewall)).

### Erro: "Failed to get addon manifest from https://localhost:7777/... — Failed to fetch: Load failed"

Esse é o sintoma clássico de ter usado o deep link `stremio://` numa origem
HTTP local. O Stremio **converte `stremio://` em `https://`**, mas o servidor
local fala apenas HTTP — logo o fetch falha. Em TV há um segundo problema:
`localhost` na TV significa **a própria TV**, não o PC. A correção é sempre a
mesma: ignore o `stremio://`, copie o **URL HTTP** — `http://127.0.0.1:…` para
o desktop, `http://<IP-LAN-do-PC>:…` para a TV — e cole em *Instalar de URL*.

O fluxo HTTPS/VPS continua intacto: com `BASE_URL=https://…`, o manifest
público e o deep link `stremio://` funcionam como projetados.

## A TV não mostra nenhuma legenda? — diagnóstico

Separe os dois problemas antes de suspeitar dos provedores: **a TV não chegou
no servidor** e **os provedores retornaram 0** são falhas diferentes, com
sintomas e correções diferentes.

1. **Instale com o URL da LAN, nunca `localhost`.** No Stremio da TV use
   `http://<IP-do-PC>:7777/<config>/manifest.json` — o card *Conexão da TV*
   da página `/configure` mostra esse endereço e oferece QR. `localhost` na
   TV aponta para a própria TV, não para o PC.
2. **Mesma rede e porta liberada.** PC e TV na mesma Wi-Fi (ou cabo) e o
   firewall do PC permitindo **TCP 7777** (ver [Firewall](#firewall)).
3. **Use o card *Conexão da TV* e o botão *Testar legenda*.** O card mostra o
   *último pedido da TV* recebido pelo servidor; *Testar legenda* faz uma
   consulta real nas fontes (`Filme · The Matrix`, `Anime · Naruto Shippuden`)
   sem abrir o Stremio. Se o teste passa no PC mas o card continua dizendo
   *Nenhum pedido da TV*, a TV não está chegando no servidor — problema de
   rede/instalação, não de legenda. O log do servidor registra cada
   `/subtitles/...` recebido (`subtitles_resolved` com contagens), nunca
   chaves.
4. **Modo keyless: filmes e séries não exigem chave de API.** Sem chave, o
   caminho legado da OpenSubtitles nasce **ligado por padrão no desktop** —
   o toggle avançado *allowLegacy* só precisa ser desligado se você quiser
   forçar modo API-only. Chaves de API **melhoram a cobertura**, mas não são
   obrigatórias para usar o addon.
5. **Anime (Kitsu): suportado por id de episódio.** `kitsu:<id>`,
   `kitsu:<id>:<ep>` e `kitsu:<id>:<season>:<ep>` são aceitos; a busca é por
   título na OpenSubtitles legada. O AnimeTosho está **degradado e desligado
   por padrão** (a fonte pública parou de servir anexos de legenda) —
   `ANIMETOSHO_ENABLE=1` reativa, sabendo que pode não retornar nada.
6. **Cobertura é honesta: nem todo título tem legenda.** Se o card *Conexão
   da TV* prova que a TV chegou e o *Testar legenda* volta
   *nenhuma fonte devolveu legenda*, aquele título não tem legenda
   disponível nas fontes atuais — trocar de idioma ou adicionar chaves de API
   amplia a busca. O addon não promete cobertura universal.

## Como parar

- **Bandeja/menu bar:** botão direito (ou clique) no ícone → **Parar/Sair**.
- `subalchemy --stop` encerra a instância registrada no PID file (POSIX sinaliza
  o grupo; Windows usa `taskkill /PID`). Código 0 = parou, 3 = já estava parado.
- No Linux, a ação **Parar** do item de menu faz o mesmo.
- Desinstalar também para o processo antes de remover arquivos:
  `sh desktop/install.sh --uninstall`, `sh desktop/install-macos.sh --uninstall`
  ou `desktop\install.ps1 -Uninstall`.
- `--local-only` restringe a sessão a este PC; `--no-open` não abre o
  navegador; `--port <n>` fixa a porta.

## Onde ficam os dados

| SO      | Diretório                                                        |
| ------- | ---------------------------------------------------------------- |
| Linux   | `~/.local/share/subalchemy` (ou `$XDG_DATA_HOME/subalchemy`)     |
| macOS   | `~/Library/Application Support/SubAlchemy`                       |
| Windows | `%LOCALAPPDATA%\SubAlchemy`                                     |

Ali ficam configuração, cache, logs, o helper de bandeja extraído e o
`subalchemy.lock` (instância única; removido no `--stop` e substituído se
estiver obsoleto). Nenhuma chave de API é registrada em log.

Desinstalar **não** apaga esses dados: use `--purge`
(`sh desktop/install.sh --uninstall --purge`,
`sh desktop/install-macos.sh --uninstall --purge`,
`desktop\install.ps1 -Uninstall -Purge`) ou remova a pasta manualmente no
Windows apenas se quiser começar do zero.
