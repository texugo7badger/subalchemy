# Instalação — SubAlchemy

O SubAlchemy é um **servidor local de legendas em primeiro plano**: sem tray,
sem serviço, sem daemon. Você inicia o binário, ele roda até o Ctrl+C, e TV +
Stremio o usam pela rede local. Este documento cobre Windows, macOS, Linux,
os passos de LAN/TV, o firewall, como parar e onde ficam os dados.

## Windows

1. Baixe `subalchemy-windows-x64.exe` da [release](https://github.com/texugo7badger/subalchemy/releases)
   (ou rode `powershell -ExecutionPolicy Bypass -File desktop\install.ps1`,
   que instala em `%LOCALAPPDATA%\SubAlchemy` e cria um atalho no Menu Iniciar).
2. **SmartScreen**: o binário é auto-compilado e ainda sem assinatura. Na
   primeira execução o Windows pode mostrar *"Proteção do seu computador"*.
   Clique em **Mais informações → Executar mesmo assim**. É esperado enquanto
   o projeto não tiver certificado de código.
3. Se o firewall perguntar, permita o acesso em **Redes privadas**.

```powershell
subalchemy.exe
```

## macOS

1. Baixe `subalchemy-darwin-arm64` (Apple Silicon) ou `subalchemy-darwin-x64`
   (Intel).
2. **Quarentena (Gatekeeper)**: downloads via navegador recebem o atributo
   `com.apple.quarantine` e o macOS bloqueia binários não assinados. Remova:

   ```sh
   xattr -d com.apple.quarantine subalchemy-darwin-arm64
   chmod +x subalchemy-darwin-arm64
   ./subalchemy-darwin-arm64
   ```

   Alternativa: **Ctrl+C** no Finder sobre o arquivo → **Abrir** → **Abrir**
   (aproveita uma vez; depois não pergunta).

## Linux

```sh
sh desktop/install.sh          # instala em ~/.local/bin/subalchemy
subalchemy                     # inicia
```

Sem o instalador, manualmente:

```sh
chmod +x subalchemy-linux-x64
./subalchemy-linux-x64
```

Verifique a integridade com o checksum da release:

```sh
sha256sum -c checksums.txt
```

## Ícone e início com o PC

O ícone do SubAlchemy é o **selo do caldeirão com aro dourado** — a mesma
marca do site, gerada de `public/assets/logo.svg` por `bun run icons` e
gravada em `desktop/icons/` (`icon-16.png` … `icon-512.png`, `icon.ico`,
`icon.icns`). Os instaladores aplicam esse ícone e oferecem **início com o
PC opcional — padrão DESLIGADO**, nunca ativado por conta própria.

| SO | Instalação | Ícone | Processo |
| --- | --- | --- | --- |
| Linux | `sh desktop/install.sh [--autostart]` | `~/.local/share/subalchemy/icon-256.png` + entrada `~/.local/share/applications/subalchemy.desktop` (`Name=SubAlchemy`, `Exec=subalchemy --no-open`, `Terminal=true`) | `subalchemy` |
| Windows | `desktop\install.ps1 [-Autostart] [-DesktopShort]` | atalho no Menu Iniciar com `IconLocation=…\icon.ico` em `%LOCALAPPDATA%\Programs\SubAlchemy\` | `subalchemy.exe` |
| macOS | `sh desktop/install-macos.sh [--autostart]` | `~/Applications/SubAlchemy.app` (`CFBundleIconFile=icon`, `Contents/Resources/icon.icns`) | `subalchemy` |

Em todos os SO o binário é instalado **com o nome `subalchemy`** — é isso
que faz o processo aparecer assim no `htop`, no Gerenciador de Tarefas e no
Activity Monitor.

### Início com o PC (opt-in, padrão OFF)

```sh
sh desktop/install.sh --autostart        # Linux: registra o autostart
sh desktop/install.sh --no-autostart     # remove (padrão)
sh desktop/install-macos.sh --autostart  # macOS
```

```powershell
desktop\install.ps1 -Autostart           # Windows: HKCU\...\Run "SubAlchemy"
desktop\install.ps1 -NoAutostart         # remove (padrão)
```

As entradas são escritas pelo **próprio binário** (`src/runtime/autostart.ts`),
que é dono delas:

- Linux: `~/.config/autostart/subalchemy.desktop` (respeita `XDG_CONFIG_HOME`)
- Windows: `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` → valor
  `SubAlchemy` (HKCU, **nunca** HKLM — sem administrador)
- macOS: `~/Library/LaunchAgents/com.texugo7badger.subalchemy.plist`

Todas são idempotentes e só tocam a entrada do SubAlchemy. Desinstalar remove
também a entrada de autostart (e, com `--macos`, o bundle `.app`).

### Quanto de RAM ele usa?

O SubAlchemy é um processo em primeiro plano, sem daemon e sem serviço — a
memória (RSS) fica visível em:

- **Linux:** `htop`/`btop` → proc `subalchemy`, ou `ps -o rss= -C subalchemy`
  (kB). No menu instalado, `Terminal=true` mostra o banner com a URL.
- **Windows:** Gerenciador de Tarefas → Detalhes → `subalchemy.exe` → coluna
  *Memória*, ou PowerShell:

  ```powershell
  Get-Process subalchemy | Select-Object Name, @{n="RSS_MB";e={[math]::Round($_.WorkingSet64/1MB,1)}}
  ```

- **macOS:** Activity Monitor → `subalchemy` → Memory.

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

- **Ctrl+C** no terminal onde ele roda (desligamento limpo: configurações
  persistidas, lock liberado).
- `subalchemy --local-only` para uma sessão só neste PC; `--no-open` não abre
  o navegador; `--port <n>` fixa a porta.

## Onde ficam os dados

| SO      | Diretório                                                        |
| ------- | ---------------------------------------------------------------- |
| Linux   | `~/.local/share/subalchemy` (ou `$XDG_DATA_HOME/subalchemy`)     |
| macOS   | `~/Library/Application Support/SubAlchemy`                       |
| Windows | `%LOCALAPPDATA%\SubAlchemy`                                     |

Ali ficam configuração, cache, logs e o `subalchemy.lock` (instância única;
o arquivo é removido sozinho num Ctrl+C e substituído se estiver obsoleto).
Nenhuma chave de API é registrada em log. Desinstalar **não** apaga esses
dados: `sh desktop/uninstall.sh --purge` (Linux/macOS) ou remova a pasta no
Windows apenas se quiser começar do zero.
