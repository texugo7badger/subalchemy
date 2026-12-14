# Instalar o SubAlchemy no Stremio

Versão coberta: **0.1.10** · servidor local na porta **7777** · medido em 2026-12-09.

## 1. Antes de tudo: o servidor precisa estar de pé

```bash
~/.local/bin/subalchemy --status
# {"running":true,"pid":5460,"port":7777,"version":"0.1.7","healthz":true}
```

Se `"running":false`, suba o app antes de instalar o addon. Um Stremio que busca o
manifest com o servidor caído guarda o resultado quebrado em cache.

## 2. As duas URLs de instalação (copie e cole)

**Desktop / mesmo PC (Flatpak, Windows, macOS):**

```
http://127.0.0.1:7777/eyJsYW5ndWFnZXMiOlsicG9iIiwiZW5nIl0sImFsbG93TGVnYWN5Ijp0cnVlfQ/manifest.json
```

**LAN — TV, Waydroid, celular, qualquer aparelho em 192.168.0.0/24:**

```
http://192.168.0.6:7777/eyJsYW5ndWFnZXMiOlsicG9iIiwiZW5nIl0sImFsbG93TGVnYWN5Ijp0cnVlfQ/manifest.json
```

O trecho `eyJ...` decodifica para `{"languages":["pob","eng"],"allowLegacy":true}`:
PT-BR + inglês, e o caminho legado sem API key ligado.

- `127.0.0.1` só funciona **no aparelho onde o servidor roda**.
- Em TV/Waydroid/celular, `127.0.0.1` aponta para o próprio aparelho e falha.
  Use a URL de LAN nesses casos. Se o IP do PC mudar, gere outra na página
  de configuração.

## 3. Passo a passo no Stremio

1. Abra o Stremio.
2. **Addons** (ícone de peça de quebra-cabeça) → **Install from URL**.
3. Cole a URL e confirme em **Install**.

Pronto. Não há passo 4 — e **não vai aparecer nada na tela inicial**.

## 4. Por que o SubAlchemy "não aparece" — a resposta curta

> **O SubAlchemy é um addon de legendas com `catalogs: []`. Ele não aparece no board
> da tela inicial — ele aparece no seletor de legendas dentro de um filme ou episódio.**

Esse é o comportamento correto, não um bug. O board só mostra addons que declaram
catálogos (`catalogs`). Para conferir:

1. Abra qualquer filme ou episódio.
2. No player, abra **Legendas / Subtitles**.
3. O SubAlchemy aparece na lista, com as linhas `SubAlchemy [PT-BR] · NEUTRAL` e
   `SubAlchemy [EN] · NEUTRAL`.

Prova do servidor (medido):

```
GET .../subtitles/movie/tt0816692.json  ->  200
{"subtitles":[
  {"lang":"pob","name":"SubAlchemy [PT-BR] · NEUTRAL", ...},
  {"lang":"eng","name":"SubAlchemy [EN] · NEUTRAL", ...}
],"cacheMaxAge":60}
```

## 5. Configuração e QR code (celular / TV)

```
http://127.0.0.1:7777/configure
```

A página responde **200** e renderiza o QR code para os aparelhos da rede. Ela também
mostra a URL de LAN pronta para copiar.

**`allowLegacy:true` é o que faz a instalação sem API key devolver legenda de verdade.**
Sem a chave da OpenSubtitles, o desktop cai no caminho legado somente-leitura; se esse
flag estiver desligado, o addon instala e não retorna nada.

## 6. "Addon failed to load" / "falha ao carregar"

Sintoma: o addon aparece na lista de addons mas com erro, ou o Stremio recusa a URL.

1. Remova o addon (Addons → selecionar → Uninstall).
2. Confirme que o servidor está no ar (`--status`).
3. Reinstale usando a **URL de LAN** (`192.168.0.6`), nunca `127.0.0.1` em outro aparelho.

Causa mais comum: o manifest foi buscado com o servidor desligado e o Stremio cacheou
o resultado quebrado. Remover e readicionar limpa esse cache.

## 7. NÃO instale a URL pública hoje

```
https://subalchemy.7badger.com/manifest.json   ->   HTTP 522
```

O Cloudflare responde, a origem não. **Essa URL está morta em 2026-12-09.** Não
divulgue, não coloque em release note e não instale — só use `127.0.0.1` (mesmo PC)
ou `192.168.0.6` (LAN) até a origem voltar.

## 8. Estado real deste PC (diagnóstico honesto)

O addon **já está instalado** no Stremio Flatpak (`com.stremio.Stremio` 1.1.4,
server 4.21.0). A coleção fica em
`~/.var/app/com.stremio.Stremio/data/stremio/storage/*/LocalStorage/localstorage.sqlite3`
(UTF-16LE, não é JSON solto — por isso um `grep` de bytes não acha).

Entrada encontrada no perfil sincronizado:

```
id: org.subalchemy.addon  version: 0.1.7  resources: ["subtitles"]  catalogs: []
transportUrl: http://127.0.0.1:7777/eyJsYW5ndWFnZXMiOlsicG9iIl0sImFsbG93TGVnYWN5Ijp0cnVlfQ/manifest.json
```

Duas consequências:

1. **Está instalado com `languages:["pob"]`** — só PT-BR. Se quiser EN junto,
   reinstale com a URL do passo 2 (`["pob","eng"]`).
2. **Está instalado com `127.0.0.1`** e o perfil é sincronizado pela conta. Em qualquer
   outro aparelho da mesma conta (Waydroid/TV/celular) essa entrada aponta para o
   próprio aparelho e falha. **Nos outros aparelhos: remova esta entrada e reinstale
   com a URL de LAN.**

Há também um fragmento antigo de `0.1.6` nos bytes livres do banco — sobra de uma
instalação anterior, inofensiva, mas confirma que já houve mais de uma tentativa.
