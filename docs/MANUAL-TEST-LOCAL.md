# Kit de teste manual — SubAlchemy 0.1.7 (build LOCAL)

> **Data da coleta:** 2026-12-09 (UTC) · **Máquina:** PC do usuário (Linux x64) · **Porta:** 7777
> **Evidência bruta:** [`../evidence/local-smoke-0.1.7.json`](../evidence/local-smoke-0.1.7.json)

---

## 1. O que é esta build

| | |
|---|---|
| **Versão em execução** | `0.1.7` — **LOCAL-ONLY, não publicada** |
| **Release público** | continua **`0.1.6`** (nada mudou fora desta máquina) |
| **Modo** | desktop, bandeja (tray) ligada, servidor em `http://127.0.0.1:7777` |
| **Binário** | `/home/texugo/.local/bin/subalchemy` (pid 194991 na coleta) |
| **Dados** | `/home/texugo/.local/share/subalchemy` |
| **Identidade visual** | Space Grotesk, um único acento `#F0B429`, elevação escura em 3 camadas (`#05060F` → `#0B0E1E` → `#131A33`). **Nada foi reestilizado nesta rodada.** |

**Resumo do que foi verificado à mão (read-only, sem parar nem reiniciar o serviço):**
`--status` · `/healthz` · `/api/system/status` · `/api/providers` · manifest pelo hash de config ·
3 sondas de legenda · `/configure` · `scripts/verify.ts` = **5/5**.

---

## 2. Confirmação rápida (faça nesta ordem)

```bash
# 2.1 — o serviço está vivo e é a 0.1.7?
/home/texugo/.local/bin/subalchemy --status
# esperado: {"running":true,"port":7777,"version":"0.1.7","tray":true,"healthz":true}

# 2.2 — saúde e estado
curl -s http://127.0.0.1:7777/healthz
# esperado: {"ok":true,"name":"SubAlchemy","version":"0.1.7","mode":"desktop",...}

curl -s http://127.0.0.1:7777/api/system/status
# esperado: version 0.1.7, tray.running true, autostart.enabled true

curl -s http://127.0.0.1:7777/api/providers
# esperado: opensubtitles {"enabled":true,"ok":true} — os demais (animetosho, subdl, subsource, wyzie) desligados

# 2.3 — página de configuração (pt-BR) com a versão certa
# URL exata: http://127.0.0.1:7777/configure
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:7777/configure   # esperado: 200
# o HTML deve conter "v0.1.7" (na coleta: 2 ocorrências) e <html lang="pt-BR">

# 2.4 — bateria automatizada do próprio repo (roda in-process, NÃO prende a porta 7777)
cd /home/texugo/OLYMPUS-VAULT/02_Projects/subalchemy
/home/texugo/.bun/bin/bun run scripts/verify.ts
# esperado: 5/5 checks passed
```

### 2.5 — URL de instalação para copiar no Stremio

**Use exatamente este URL** (é ele que carrega o seu idioma `pob` — veja a nota da §3.1):

```
http://127.0.0.1:7777/eyJsYW5ndWFnZXMiOlsicG9iIl0sImFsbG93TGVnYWN5Ijp0cnVlfQ/manifest.json
```

- Resposta observada: **HTTP 200**, `"version":"0.1.7"`, `"id":"org.subalchemy.addon"`,
  `"configurable":true`, `"configurationRequired":false`.
- **Qual URL venceu:** a do **hash acima** (testada primeiro, respondeu 200) —
  por isso **não foi preciso** chamar `POST /api/install-url`.
  (O caminho do hash é o mesmo que o servidor registra em `lastSubtitle`, ou seja, é o que a TV usa hoje.)
- O hash `eyJsYW5ndWFnZXMiOlsicG9iIl0sImFsbG93TGVnYWN5Ijp0cnVlfQ` é o base64 de
  `{"languages":["pob"],"allowLegacy":true}` — **se você trocar idiomas no `/configure`, esse trecho muda.**

---

## 3. Sondas de legenda (URLs exatas + JSON esperado)

Registre status HTTP, resumo do corpo e tempo de resposta. Valores da coleta de 2026-12-09:

### 3.1 — Filme `tt0816692` → precisa voltar `pob`

```
http://127.0.0.1:7777/eyJsYW5ndWFnZXMiOlsicG9iIl0sImFsbG93TGVnYWN5Ijp0cnVlfQ/subtitles/movie/tt0816692.json
```
Esperado: **200**, `>=1` linha com `"lang":"pob"`.
Observado: **200** em ~5,2 ms
```json
{"subtitles":[{"id":"s_3fa3cae4ac13f63705","url":"http://127.0.0.1:7777/srt/s_3fa3cae4ac13f63705.srt","lang":"pob","name":"SubAlchemy [PT-BR] · NEUTRAL"}],"cacheMaxAge":60}
```

> ⚠️ **Armadilha conhecida:** se você chamar o caminho **sem** o hash,
> `http://127.0.0.1:7777/subtitles/movie/tt0816692.json`, o servidor responde 200 mas com
> `"lang":"eng"` (`"SubAlchemy [EN] · NEUTRAL"`) — porque sem o hash ele cai nos idiomas
> padrão, não nos seus. **Isto não é defeito, é o caminho errado.** Instale pelo URL da §2.5.

### 3.2 — Série `tt15792808:2:10` → 200 com linha de verdade, sem `pob` inventado

```
http://127.0.0.1:7777/subtitles/series/tt15792808%3A2%3A10.json
```
Esperado: **200**, `>=1` linha, **nenhuma linha `pob` fabricada**.
Observado: **200** em ~0,29 ms
```json
{"subtitles":[{"id":"s_930d05259e367284b0","url":"http://127.0.0.1:7777/srt/s_930d05259e367284b0.srt","lang":"eng","name":"SubAlchemy [EN] · EXACT"}],"cacheMaxAge":60}
```
(Com o hash: 200, `"lang":"eng"`, `"SubAlchemy [EN] · EXACT · fallback"` — também correto: não há pt-BR genuíno aqui, e o addon não inventa.)

### 3.3 — Série `tt41153966:1:3` → **vazio DE PROPÓSITO** (guarda entre shows)

```
http://127.0.0.1:7777/subtitles/series/tt41153966%3A1%3A3.json
```
Esperado: **200** com corpo **exatamente vazio** — guarda correta, **não é defeito**.
Observado: **200** em ~1,7 ms (idêntico com e sem hash)
```json
{"subtitles":[],"cacheMaxAge":60}
```
Conferência: o corpo **não** nomeia *House of the Dragon*, *The Penguin* nem *The Rookie*.

### 3.4 — (opcional) Kitsu `kitsu:50990:5`

```
http://127.0.0.1:7777/subtitles/series/kitsu%3A50990%3A5.json
```
Observado: **200** em ~0,68 ms
```json
{"subtitles":[{"id":"s_f07b66781d23ff90d1","url":"http://127.0.0.1:7777/srt/s_f07b66781d23ff90d1.srt","lang":"eng","name":"SubAlchemy [EN] · EXACT"}],"cacheMaxAge":60}
```

---

## 4. Checklist do Stremio (PC + TV)

- [ ] **Instale pelo URL HTTP copiado** do §2.5 (o que começa com `http://127.0.0.1:7777/<hash>/manifest.json`).
- [ ] **Nunca use `localhost` na TV** — `localhost` na TV é a própria TV. No PC, `localhost` funciona; na TV, use o IP do PC na rede local (ex.: `http://192.168.0.10:7777/...`) **e o mesmo hash**.
- [ ] **PC e TV na mesma rede** (mesmo Wi-Fi/roteador, sem "cliente isolado"/AP isolation).
- [ ] Abra o addon no Stremio, **dê play** num vídeo e vá em **Legendas → Português (Brasil)**.
- [ ] Confirme que a legenda escolhida aparece e converte para SRT limpo (sem tags quebradas no Tizen/Android TV).
- [ ] Em `/configure`, marque/desmarque **Iniciar com o PC** e veja o efeito refletido em `autostart.enabled` no `/api/system/status`.
- [ ] Reinicie o Stremio depois de trocar o URL do addon (ele guarda o manifest antigo).

---

## 5. Checklist da bandeja (tray)

- [ ] **Ícone** da bandeja presente no painel do sistema (coleta: `tray.running: true`,
      helper `/home/texugo/.local/share/subalchemy/traybin/tray_linux_release`).
- [ ] **Tooltip** ao passar o mouse: `SubAlchemy - servidor de legendas`.
- [ ] Menu com os itens: **Open SubAlchemy** · **Start with PC** · **Quit**.
- [ ] **Open SubAlchemy** abre `http://127.0.0.1:7777/configure` no navegador padrão.
- [ ] **Start with PC** liga/desliga o autostart
      (estado esperado na coleta: `autostart.enabled: true`,
      arquivo `~/.config/autostart/subalchemy.desktop`).
- [ ] O toggle **Iniciar com o PC** em `/configure` espelha o mesmo estado do item da bandeja.
- [ ] **Quit** encerra o serviço — *use só quando for testar o rollback da §7*.

---

## 6. O que AINDA vai falhar (esperado — não é bug)

| Caso | Comportamento | Por quê |
|---|---|---|
| `tt41153966:1:3` | **volta `{"subtitles":[]}` de propósito** | Não existe arquivo **pt-BR genuíno** na origem para esse episódio; a **guarda entre shows** bloqueia legenda de outro programa e o addon **não fabrica** conteúdo. Vazio = **PASS**. |
| Série sem pt-BR (ex.: `tt15792808:2:10`) | volta `lang:"eng"` (fallback) | Só existe inglês na origem. Preferir inglês a inventar português. |
| Caminho de legenda **sem** o hash de config | volta `lang:"eng"` em vez de `pob` | Os idiomas vivem no hash do URL de instalação (§2.5). |
| `/api/system/status` reporta `port: 3737`, `baseUrl: http://localhost:3737` | **inconsistente** com o 7777 real | O endpoint devolve o valor **configurado/padrão**, não o bind efetivo (`--status` e `/healthz` mostram 7777). Cosmético — não afeta o caminho do addon. |
| Providers `animetosho`, `subdl`, `subsource`, `wyzie` | `enabled:false, ok:false` | Desligados nesta build; cobertura limitada a **opensubtitles**. |

---

## 7. Rollback para 0.1.6

> Só execute quando quiser voltar. **Pare o serviço, restaure o backup, suba de novo.**

```bash
# 1) parar a 0.1.7
/home/texugo/.local/bin/subalchemy --stop

# 2) restaurar o binário da 0.1.6 (backups são executáveis de 125 MB, sem subdiretório)
ls -la /home/texugo/.local/share/subalchemy/backup/
#   subalchemy-0.1.6-20261209T023526
#   subalchemy-0.1.6-20261209T023541   ← mais recente, use este
cp /home/texugo/.local/share/subalchemy/backup/subalchemy-0.1.6-20261209T023541 \
   /home/texugo/.local/bin/subalchemy

# 3) subir de novo, igualzinho à 0.1.7
/home/texugo/.local/bin/subalchemy --background --tray --no-open --port 7777 \
  --data-dir /home/texugo/.local/share/subalchemy

# 4) conferir
/home/texugo/.local/bin/subalchemy --status   # esperado: "version":"0.1.6"
```

**Se quiser descartar a 0.1.7 depois:** o binário atual é o que está em `/home/texugo/.local/bin/subalchemy`;
os backups acima estão intocados e continuam válidos. (Nada disto foi executado na coleta.)

---

## 8. Identidade visual (somente leitura — sem restyle)

Confirmado em `/assets/app.css` (HTTP 200, 27 758 bytes) e no HTML de `/configure`:

| Regra | Evidência |
|---|---|
| Tipografia | `<link rel="preload" href="/assets/fonts/space-grotesk-latin.woff2">` · `font-family: 'Space Grotesk Variable'` |
| Um único acento de marca | `--accent: #F0B429` (e `--accent-strong: #FFC94D`, mesmo matiz) |
| Elevação escura em 3 camadas | `--bg: #05060F` → `--surface: #0B0E1E` → `--elevated: #131A33` |
| Extra | `lang="pt-BR"`, `color-scheme: dark`, skip-link, zero `linear-gradient` na página de config |

**Nenhuma alteração de design foi feita nesta rodada** e nenhum artefato de design-review foi gerado —
esta seção existe apenas para provar que a identidade segue intacta.
