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
