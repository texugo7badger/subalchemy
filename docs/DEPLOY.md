# SubAlchemy — Deploy na VPS

> **Produção atual (2026-12-14): Vercel + Bun.** A lane pública não usa mais a
> VPS. O deploy é feito pelo Git (push em `main`) ou localmente com:
>
> ```bash
> vercel build --prod
> vercel deploy --prebuilt --prod
> ```
>
> O preset Bun/Hono deixa `hono`, `fflate` e `subsrt-ts` como imports externos;
> o `vercel.json` declara `functions["server.ts"].includeFiles` para esses três
> pacotes, e o tracer os envia para a função em qualquer build (inclusive o
> automático do Git). Sem isso a função morre com
> `ResolveMessage: Cannot find package 'hono'` antes de servir.
> `scripts/vercel-postbuild.ts` continua como auditoria opcional de boot
> isolado, mas não é mais obrigatório no deploy. O guia VPS/Traefik abaixo fica
> como lane histórica/alternativa (desktop e servidor próprio), não como origem
> do domínio público.

Guia de produção do SubAlchemy v0.1.11 (Docker + Traefik compartilhado + systemd). Cobre
pré-requisitos, DNS/TLS, firewall, deploy, verificação, backup, rollback e o
sidecar WARP opcional. Comandos rodam na VPS (Linux) salvo indicação.

## 1. Pré-requisitos

**Modo keyless (sem chaves).** Uma instalação de servidor sem nenhuma chave de
provedor ainda entrega legendas: o índice público **legado da OpenSubtitles vem
ligado por padrão** (`OS_ALLOW_LEGACY=1`), no desktop e no servidor. Defina
`OS_ALLOW_LEGACY=0` para desligá-lo (modo API-only). Os outros quatro provedores
não vêm ligados sem configuração — SubDL, SubSource e Wyzie exigem chave de API,
e o AnimeTosho é opt-in via `ANIMETOSHO_ENABLE`. A cobertura pt-BR depende do que
o índice legado tem para cada título; títulos sem arquivo pt-BR na origem caem
para inglês. O boot registra `keyless_mode` quando só o índice legado está ativo
e `providers_disabled` quando nenhum provedor está habilitado.

- VPS Linux com `docker` + plugin `docker compose` v2
  (`docker compose version` deve responder).
- Domínio apontado para o IP da VPS (ex.: `subalchemy.7badger.com`).
- Contas/chaves dos provedores de legenda (opcional, mas **recomendado** —
  IP de datacenter é muito rate-limited sem chave, especialmente na
  OpenSubtitles).
- Este repositório na VPS (git clone ou rsync do diretório do projeto).

## 2. DNS

Crie um registro **A** do domínio público para o IP da VPS:

```
subalchemy.7badger.com  →  A  →  <IP-da-VPS>
```

O `BASE_URL` do `.env.production` deve bater exatamente com esse domínio
(sem barra no final) — é ele que o Stremio usa para instalar o addon.

## 3. TLS e proxy reverso (Traefik compartilhado)

O SubAlchemy **não publica porta no host** e não roda Caddy. O TLS e o
roteamento são do Traefik compartilhado na rede externa `edge` (o mesmo do
`7badger.com`). O serviço declara os labels `traefik.http.routers.subalchemy`
para `Host(\`subalchemy.7badger.com\`)`, `websecure`, `letsencrypt` e os
middlewares `subalchemy-sec` (HSTS, CSP, nosniff, frame-deny, permissions),
`subalchemy-compress` e `subalchemy-ratelimit`.

Pré-requisitos:

- Traefik com entrypoints `web`/`websecure` e certresolver `letsencrypt`;
- rede externa `edge` (`docker network create edge` uma única vez);
- DNS `subalchemy.7badger.com` apontando para a VPS, atrás do Cloudflare
  (proxy ligado, SSL/TLS **Full (strict)**);
- `BASE_URL=https://subalchemy.7badger.com` no `.env.production`.

Os headers exigidos por Tizen/Android TV continuam definidos pela aplicação
(`src/security/headers.ts`); o Traefik adiciona a camada de borda.

## 4. Firewall — só 80/443 (e SSH)

```bash
sudo ufw default deny incoming
sudo ufw allow 22/tcp        # SSH — ajuste se usar outra porta
sudo ufw allow 80/tcp        # HTTP (ACME + redirect)
sudo ufw allow 443/tcp       # HTTPS
sudo ufw enable
sudo ufw status verbose
```

A porta **10000 não é publicada**. Só o Traefik fala com o container pela
rede `edge`; health checks externos passam por
`https://subalchemy.7badger.com/healthz`. Nunca publique 10000.

Nessa topologia de proxy confiável, defina `SA_TRUST_PROXY=1` no
`.env.production` (o Vercel já liga sozinho via `VERCEL=1`). Sem proxy, deixe
`0`: o limitador e a telemetria usam o socket e ignoram `X-Forwarded-*`.

### Egress firewall (obrigatório no VPS próprio — SA-4)

O guard de SSRF em userspace tem o TOCTOU de DNS-rebinding documentado; a
fronteira real é o firewall de saída do host/container. Bloqueie RFC1918,
loopback, link-local e o metadata endpoint para o uid do container (10001):

```bash
for cidr in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 169.254.0.0/16 127.0.0.0/8; do
  sudo iptables -C OUTPUT -m owner --uid-owner 10001 -d "$cidr" -j REJECT 2>/dev/null || \
  sudo iptables -A OUTPUT -m owner --uid-owner 10001 -d "$cidr" -j REJECT
done
# prova: tem de imprimir BLOCKED
docker exec subalchemy sh -c 'wget -qO- --timeout=3 http://169.254.169.254/ || echo BLOCKED'
# prova o caminho público: o provedor via HTTPS continua respondendo
docker exec subalchemy sh -c 'wget -qO- --timeout=5 https://api.subdl.com/ >/dev/null && echo EGRESS_OK'
```

Se o container usa outro uid ou rede, ajuste a regra; persevere a regra no
boot do host (ex.: `iptables-persistent`/`nftables`). No Vercel público não
há VPS para configurar — a orientação vale para self-host.

## 5. Deploy

```bash
cd /opt/subalchemy                       # diretório do repositório

# 1) configuração de produção (uma vez)
cp .env.production.example .env.production
chmod 600 .env.production
# edite .env.production: BASE_URL, ENCRYPTION_KEY, OS_API_KEY e demais chaves
#   ENCRYPTION_KEY:
#   bun -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"

# 2) deploy (pull + up + gate de saúde + versão)
./deploy/update-vps.sh
```

O script é idempotente: pode ser reexecutado. Ele cria `.env.production`
a partir do exemplo se faltar (com aviso), garante a dona do diretório
`data/` (uid 10001), baixa a imagem, sobe o stack e **só considera sucesso
quando `/healthz`, `/manifest.json` e `/configure` respondem 200**.

Build local em vez de pull: `./deploy/update-vps.sh --build`.
Tag específica: `./deploy/update-vps.sh --tag 0.2.0`.

### Migrações

Nenhuma para v0.1.0 (estado em `/data` é versionless). O ponto de extensão
já está marcado em `deploy/update-vps.sh`, antes do gate de saúde.

## 6. Verificação

```bash
./deploy/healthcheck.sh                                  # sonda local
./deploy/healthcheck.sh --url https://subalchemy.7badger.com   # via TLS

curl -fsS https://subalchemy.7badger.com/healthz          # ok, version, uptime, mode
curl -fsSI https://subalchemy.7badger.com/manifest.json   # 200 → addon instalável
curl -fsS https://subalchemy.7badger.com/configure        # 200 → página de idiomas
```

No Stremio: *Addons → Instalar por URL* →
`https://subalchemy.7badger.com/manifest.json`.

Saúde do container: `docker compose ps` (deve mostrar `healthy`),
logs: `docker compose logs -f --tail 100 subalchemy`.

## 7. Backup de `/data`

Todo o estado vivo (config criptografada, cache, lock) fica em `./data`.

```bash
# backup manual
tar -czf /root/backups/subalchemy-data-$(date +%F).tar.gz ./data

# backup diário via cron (03:15)
printf '15 3 * * * root tar -czf /root/backups/subalchemy-data-$(date +%%F).tar.gz -C /opt/subalchemy data\n' \
  | sudo tee /etc/cron.d/subalchemy-backup
```

Restauração: `./deploy/update-vps.sh` (para), extrair o tarball em `./data`,
`chown -R 10001:10001 data`, subir de novo. Restaurar `ENCRYPTION_KEY`
junto com o backup — sem ela a config criptografada não degrada.

## 8. Rollback

O updater grava a tag vigente em `.tag-previous` antes de cada deploy:

```bash
./deploy/update-vps.sh --rollback            # volta para a tag anterior
./deploy/update-vps.sh --rollback --tag 0.1.0   # volta para uma tag explícita
```

Rollback também é um deploy normal: mesmo pull/up/gate de saúde, e a tag
de onde saímos fica registrada — repetir `--rollback` alterna. Se o gate de
saúde falhar num deploy, o script imprime os últimos logs e o comando de
recuperação.

## 9. WARP opcional (egress da OpenSubtitles)

**Racional:** provedores bloqueiam/rate-limitam IP de datacenter. Se as
requisições à OpenSubtitles falharem ou voltarem vazias só a partir da VPS,
roteie **apenas esse tráfego** por um túnel Cloudflare WARP. Não é o padrão
de propósito: o sidecar exige `NET_ADMIN` + `/dev/net/tun` (superfície de
ataque maior) e depende de uma imagem de terceiros — decisão opt-in, não
default.

```bash
# 1) escolha uma imagem mantida de cliente WARP (Docker Hub/GHCR,
#    "cloudflare warp cli") ou construa a sua a partir de debian:bookworm
#    + pacote oficial cloudflare-warp, expondo um proxy HTTP.
# 2) no .env.production:
WARP_IMAGE=sua-imagem-warp:tag
OS_PROXY_URL=http://subalchemy-warp:8080   # porta do proxy da imagem
# 3) subir junto:
docker compose --profile warp up -d
```

`OS_PROXY_URL` afeta **somente** o OpenSubtitles (aplicação usa
`undici.ProxyAgent` com `fetch` + `AbortSignal`; sem `axios`, sem proxy
global). Endereços `http://`/`https://` de proxy; SOCKS não é suportado.

## 10. Modo sem Docker (systemd)

Para quem prefere binário nativo (mesmo binário `bun build --compile`):

```bash
# 1) binário (no seu máquinade dev: bun run build:bin bun-linux-x64)
sudo install -m 755 bin/subalchemy-linux-x64 /usr/local/bin/subalchemy

# 2) usuário e diretório de dados
sudo useradd --system --uid 10001 --home-dir /var/lib/subalchemy \
     --shell /usr/sbin/nologin subalchemy
sudo install -d -o subalchemy -g subalchemy -m 700 /var/lib/subalchemy

# 3) segredos
sudo install -d -m 700 /etc/subalchemy
sudo install -m 600 .env.production /etc/subalchemy/subalchemy.env
# edite: DATA_DIR=/var/lib/subalchemy  e  HOST=127.0.0.1

# 4) unit
sudo install -m 644 deploy/subalchemy.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now subalchemy
systemctl status subalchemy --no-pager
```

A unit roda como `subalchemy`, `ProtectSystem=strict` com apenas
`ReadWritePaths=/var/lib/subalchemy`, `NoNewPrivileges` e sem capabilities.
`HOST=0.0.0.0` no container + Traefik na rede `edge` = mesmo modelo de borda da seção 3.

## 11. Solução rápida

| Sintoma | Ação |
| --- | --- |
| container `unhealthy` | `docker compose logs --tail 100 subalchemy`; confira `.env.production` (`ENCRYPTION_KEY`, `BASE_URL`) |
| deploy aborta no gate | os logs do updater mostram o caminho; `./deploy/update-vps.sh --rollback` |
| Stremio não acha o addon | `BASE_URL` ≠ domínio real, DNS errado, ou Traefik sem router/upstream 10000 |
| legenda vem vazia da VPS | falta `OS_API_KEY`; veja §9 (WARP) |
| 429/403 da OpenSubtitles | IP de datacenter limitado → chave + `OS_PROXY_URL` (§9) |
| permissão negada em `./data` | `sudo chown -R 10001:10001 data` |

Logs nunca contêm chaves/tokens (redação em `src/security/redact.ts`);
mesmo assim, trate `.env.production` como segredo (chmod 600).
