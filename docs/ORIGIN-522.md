# Origem pública fora do ar — HTTP 522 em `subalchemy.7badger.com`

> **Resolvido em 2026-12-14:** a origem VPS morta foi substituída pela lane
> Vercel + Bun (`https://subalchemy.vercel.app`, saudável em `/healthz`,
> `/manifest.json` e `/configure`). O domínio `subalchemy.7badger.com` já está
> anexado ao projeto Vercel e aguarda apenas o CNAME DNS-only
> `subalchemy → fe4d61f315b5e7dc.vercel-dns-017.com` na Cloudflare. O
> diagnóstico abaixo permanece como registro histórico; não descreve mais a
> produção.

> **v0.1.10:** o proxy reverso passou a ser o **Traefik compartilhado** (rede `edge`); as referências a Caddy abaixo são históricas do diagnóstico de 2026-12-09.

> Diagnóstico Prometheus · janela de medição **2026-12-09T05:37:23Z → 05:38:22Z**
> Escopo: apenas leitura a partir desta máquina. Nenhum SSH, nenhum container
> iniciado/parado, nenhuma configuração de Caddy/Cloudflare/segredos alterada.
> Evidência bruta: `evidence/origin-522-0.1.7.json`.

## 1. O que o 522 significa aqui

**522 = o edge do Cloudflare respondeu, mas a origem (VPS) não abriu conexão
dentro do tempo limite.** Não é problema de DNS, não é problema de TLS/SNI.

O que foi observado, em ordem:

| Sonda | Resultado |
| --- | --- |
| `dig +short subalchemy.7badger.com` | `104.21.55.102` / `172.67.147.118` (IPs de proxy Cloudflare) |
| `dig +short NS 7badger.com` | `arya.ns.cloudflare.com.` / `henry.ns.cloudflare.com.` |
| `curl -I https://subalchemy.7badger.com/manifest.json` | `http=522`, connect 0,217 s, TLS 0,249 s, **total 19,796 s**, remote `104.21.55.102` |
| Cabeçalhos HTTPS | `HTTP/2 522`, `server: cloudflare`, `cf-ray: a671a8d5aac914b1-GIG` |
| Handshake TLS (`curl -v`) | `TLSv1.3 / TLS_AES_256_GCM_SHA384 / X25519MLKEM768`, `subject: CN=7badger.com`, `issuer: Google Trust Services — WE1` → **TLS OK** |
| `curl -I http://subalchemy.7badger.com/manifest.json` | `301 Moved Permanently` → `https://subalchemy.7badger.com/...` (edge respondendo) |
| `curl -I https://7badger.com/` (apex) | **timeout 10 s, 0 bytes** (`curl: (28)`, `http=000`) |
| `curl http://127.0.0.1:7777/healthz` (local) | `{"ok":true, "version":"0.1.7", "uptime":4715, "mode":"desktop"}` → **origem local saudável** |

Como distinguir os cenários:

- **DNS/SNI problemado** ⇒ falha antes do HTTP (não há resposta `server: cloudflare`,
  handshake TLS falharia ou o certificado não bateria). **Não é o caso**: o handshake
  completa em 0,249 s com certificado `CN=7badger.com` válido.
- **522** ⇒ o edge está de pé e encaminha; o caminho edge → origem (TCP 80/443 da
  VPS ou rota do túnel) morreu. Aqui o edge esperou ~19,5 s por uma origem que
  nunca respondeu.
- **502/503** seria o oposto: Caddy de pé, aplicação caída. **522 descarta** o
  caso "só o container da aplicação caiu com Caddy ainda respondendo".

## 2. Causas candidatas, em ordem

1. **Stack de containers da VPS derrubado** (app + Caddy do perfil `caddy` caíram
   juntos — mesmo `docker compose`). Nada escuta em 80/443 ⇒ edge não conecta ⇒ 522.
   É a causa mais provável: a origem local (desktop, 7777) está saudável, então o
   código em si não é o suspeito — é o runtime na VPS.
2. **Caddy parado / host sem proxy** (se o deploy usou a opção Caddy no host,
   `systemctl` do caddy parado ou a porta bloqueada após reboot/`ufw`). Também
   produz 522, porque ninguém aceita a conexão do edge.
3. **Rota Cloudflare → origem perdida** (registro A proxied apontando para IP
   antigo da VPS, túnel `cloudflared` desconectado, ou VPS reiniciada com IP
   novo). O apex `https://7badger.com/` **estourando timeout em vez de 522**
   sustenta essa hipótese para o domínio raiz — verificar se o apex e o
   subdomínio apontam para o mesmo destino.

Ordem de investigação na VPS: (1) `docker compose ps`, (2) Caddy, (3) rota
Cloudflare. Só depois de 1 e 2 verdes vale culpar a rota.

## 3. Comandos exatos para rodar NA VPS

Do `docs/DEPLOY.md` e `deploy/` (executar no diretório do repositório, ex.
`/opt/subalchemy`):

```bash
cd /opt/subalchemy

# 1) estado do stack — quem está para/unsane (deve mostrar `healthy`)
docker compose ps

# 2) logs do container — por que reiniciou/não subiu
docker compose logs -f --tail 100 subalchemy

# 3) (se o perfil caddy estiver configurado) subir/religar o proxy TLS
docker compose --profile caddy up -d

# 4) gate de saúde completo (healthz + manifest + configure)
./deploy/healthcheck.sh --url https://subalchemy.7badger.com

# 5) se o Caddy for systemd no host: estado e logs
journalctl -u caddy -n 100 --no-pager
sudo systemctl status caddy --no-pager
sudo systemctl reload caddy        # ou start, se estiver parado
```

Se o stack inteiro estiver morto, o caminho completo é o updater idempotente
(pull + up + gate de saúde), com rollback disponível:

```bash
./deploy/update-vps.sh              # re-deploy + gate /healthz /manifest /configure
./deploy/update-vps.sh --rollback   # volta para a tag anterior (.tag-previous)
```

Referência rápida do `docs/DEPLOY.md` §11: container `unhealthy` →
`docker compose logs --tail 100 subalchemy`; Stremio não acha o addon →
`BASE_URL` ≠ domínio real, DNS errado ou Caddy sem upstream 10000.

## 4. Fallback local enquanto a origem estiver fora

O modo desktop local está **confirmado saudável** nesta máquina
(`{"ok":true, "version":"0.1.7", "mode":"desktop"}` em `127.0.0.1:7777`).
Na LAN, o addon se instala pela URL do host:

```
http://192.168.0.6:7777/manifest.json     # instalar no Stremio (TV na mesma LAN)
http://192.168.0.6:7777/healthz           # saúde
http://192.168.0.6:7777/configure         # página de idiomas
```

Limitações do fallback: só vale para clientes na mesma rede; fora da LAN não há
caminho público até o addon enquanto o 522 persistir.

## 5. Decisão de produto (obrigatória)

**Enquanto a origem pública não responder 200, o `manifestUrl` público
`https://subalchemy.7badger.com/manifest.json` NÃO é um caminho de instalação
funcional.** Ele está declarado em `release/update-manifest.json` e
`release/stremio-submission.json` — arquivos **não alterados** por este hop —,
mas qualquer release note, README, submissão Stremio ou anúncio que afirme
"instale em `https://subalchemy.7badger.com/manifest.json`" está **enganado o
usuário até o 522 ser resolvido**. Enquanto isso:

- release notes devem marcar o install URL público como **known issue /
  indisponível**;
- o caminho suportado é o fallback LAN (§4);
- a liberação da promessa pública só acontece **depois** de
  `./deploy/healthcheck.sh --url https://subalchemy.7badger.com` sair com `OK`.

## 6. O que NÃO foi (e não pode ser) feito daqui

Sem acesso à VPS (sem `~/.ssh/config`, sem credencial de túnel Cloudflare em
`~/.cloudflared` ou `/etc/cloudflared`, socket Docker com permissão negada), as
seguintes correções ficam **fora do alcance desta máquina** — lista completa e
explícita em `evidence/origin-522-0.1.7.json` → `cannotFixFromHere`. Nada de
SSH foi tentado; nenhum container, segredo ou configuração foi tocado.
