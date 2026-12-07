# SubAlchemy — FAQ (pt-BR)

**Versão 0.1.0** · Dúvidas rápidas. Interface e respostas em pt-BR; inglês em [`docs/FAQ.en.md`](FAQ.en.md).

## A TV Samsung (Tizen) não acha legenda. O que verificar?

1. O PC com o SubAlchemy precisa estar **ligado e rodando** (é um servidor local, não um serviço em nuvem).
2. TV e PC precisam estar na **mesma rede** (mesmo Wi‑Fi ou switch). Redes de invitado e VLANs separadas bloqueiam o acesso.
3. Confirme o endereço: abra `http://<IP-do-PC>:7777/configure` em qualquer navegador da casa. Se abrir, o servidor está no ar.
4. No Stremio da TV, reinstale o addon usando o URL do manifest exibido em `/configure` (botão “Copiar link do addon”).
5. Firewall do PC precisa permitir a porta 7777 na rede local (ver [porta bloqueada](#a-porta-7777-está-bloqueada-o-fazer)).

## Como instalo na TV?

O SubAlchemy não é um app de TV. Instale o **Stremio** na TV (Tizen/Android TV), depois instale o addon via Stremio apontando para o manifest `http://<IP-do-PC>:7777/{config}/manifest.json`. O binário do SubAlchemy roda no PC.

## O PC precisa ficar ligado?

Sim. O PC (ou VPS) é o servidor: ele busca nos 5 provedores, converte para SRT na hora e entrega para a TV. Se o PC desligar, as legendas param — a TV não guarda nada. Para deixar livre do PC, use um VPS (ver `docs/DEPLOY.md`).

## O Stremio mostra "Failed to get addon manifest from https://localhost:7777/... — Failed to fetch: Load failed". O fazer?

Você usou (ou clicou) um deep link `stremio://` numa origem HTTP local. O
Stremio **converte `stremio://` em `https://`** — e o servidor local do
SubAlchemy fala apenas HTTP, então o fetch falha. E se você está numa TV,
`localhost` significa **a própria TV**, não o PC. Correção:

- **Stremio desktop:** na página `/configure`, **copie** o URL
  `http://127.0.0.1:<porta>/<config>/manifest.json` e cole em
  Addons → Adicionar addon. **Não use o botão `stremio://`** para instalação
  local — ele só aparece para origem HTTPS real (VPS).
- **TV:** copie ou escaneie o **QR da LAN** —
  `http://<IP-do-PC>:<porta>/<config>/manifest.json` (o QR nunca aponta para
  `localhost`) — e cole em Addons → Instalar de URL.
- PC ligado, mesma rede e porta TCP liberada (ver
  [porta bloqueada](#a-porta-7777-está-bloqueada-o-fazer)).

O fluxo VPS/HTTPS continua funcionando normalmente com
`BASE_URL=https://…`; lá o deep link `stremio://` é o caminho certo.

## A porta 7777 está bloqueada. O fazer?

- **Windows:** Permitir o SubAlchemy no Defender Firewall (redes privadas). Painel → Firewall → Regras de entrada → porta TCP 7777.
- **Linux:** `sudo ufw allow 7777/tcp`.
- **macOS:** Ajustes → Rede → Firewall → liberar o binário.
- Se outra coisa usa a porta, o SubAlchemy sobe automaticamente na próxima livre até 7787 — confira o endereço no terminal.
- Acesso pela internet (fora de casa): exponha via **VPS + Docker** ou tunnel; não abra a 7777 direto no roteador.

## Windows bloqueou o arquivo (SmartScreen). E agora?

Normal para binários sem assinatura de código. Clique em **“Mais informações” → “Executar mesmo assim”**. O binário é gerado localmente com `bun build --compile`; se você o baixou de outra fonte, confira o checksum publicado na release antes de executar.

## macOS disse que o arquivo está “danificado” / em quarentena?

É a quarentena do Gatekeeper para apps sem notarização. Rode no Terminal:

```bash
xattr -dr com.apple.quarantine /caminho/para/SubAlchemy
```

Depois abra normalmente. Em binários Apple silicon não assinados pode ser preciso também `sudo spctl --master-disable` temporariamente — prefira apenas o `xattr`.

## Instalei num VPS e o Stremio mostra 403. Por quê?

- Em servidor (`SUBALCHEMY_MODE=server`) o modo legado do OpenSubtitles fica **desligado por padrão** e sem chave de API os provedores pagos nem são chamados. Configure as chaves em `/configure` ou pelas variáveis `OS_API_KEY`, `SUBDL_API_KEY`, `SUBSOURCE_API_KEY`, `WYZIE_API_KEY`.
- Se você usa `BASE_URL` atrás de proxy, o valor precisa ser o URL público **exato** (sem barra final) — manifest e links `/srt` são construídos a partir dele.
- IPs de datacenter sofrem rate-limit upstream: veja a nota **WARP** em `docs/PROVIDERS.md`.
- `/healthz` deve responder 200; se não responder, o container/porta não está exposto direito (veja `docker-compose.yml`).

## Preciso de chaves de API?

- OpenSubtitles: recomendada (a chave oficial dá resultados muito melhores). Grátis em opensubtitles.com.
- Sem chave nenhuma ainda funciona: AnimeTosho é aberto e o OpenSubtitles cai no modo legado no desktop.
- SubDL, SubSource e Wyzie: sem chave ficam desativados (custo zero).

## E a privacidade?

O SubAlchemy não te rastreia: sem telemetria, sem contas. Ele envia às fontes apenas os dados necessários para achar a legenda (IDs IMDb/TMDB/Kitsu, temporada/episódio, idiomas) e **nunca registra suas chaves de API** nos logs (passam por redação automática). As chaves ficam salvas **criptografadas** no seu `DATA_DIR` local. Detalhes em `docs/security.md`.
