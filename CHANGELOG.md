# Changelog

Datas em formato ISO (AAAA-MM-DD). Estrutura inspirada em Keep a Changelog.

## [0.1.0] - 2026-12-06

Reescrita completa do SubAlchemy a partir do zero — do runtime legado para a
stack nova, com o mesmo compromisso de matching de qualidade.

### Adicionado

- **Runtime novo:** Bun 1.x + TypeScript estrito + Hono + `Bun.serve`; imports
  estáticos (seguro para `bun build --compile`); testes com `bun:test`; sem
  Express/axios — `fetch` + `AbortSignal`.
- **5 provedores de legenda:** OpenSubtitles, AnimeTosho, SubDL, SubSource e
  Wyzie, com gerenciador, deadline por request e fallback silencioso.
- **Motor SRT:** conversão VTT/ASS/SSA/ZIP/XZ/GZ → SRT limpo em tempo real,
  com validação de cues, retiming de FPS e remoção de anúncios sem apagar
  diálogo.
- **Matching preservado e ampliado:** rejeição dura de episódio errado, offset
  do primeiro cue ≤ 180 s, razão de duração 0,45–1,30, escore de episódio
  dominante, penalidade SDH, 23+ variantes de idioma (incl. pt-br, pt-pt,
  pob, ptg), inglês como fallback apenas quando nenhum idioma pedido existe.
- **Resultado por idioma:** a melhor legenda é devolvida para cada idioma
  pedido (até 3), não apenas uma única.
- **Servidor desktop LAN:** o mesmo binário roda em Windows/Linux/macOS como
  servidor em primeiro plano (sem serviço, sem tray, sem daemon); TV e
  Stremio acessam pela LAN com headers seguros para Tizen/Android TV.
- **Kit VPS:** Dockerfile + docker-compose (Caddy e WARP opcionais) +
  `deploy/update-vps.sh` idempotente com health check e rollback.
- **Identidade visual nova:** observatório cósmico navy/violeta, selo circular
  com anel dourado #F0B429, caldeirão + chapéu de feiticeiro + fumaça, e a
  trilha VTT/ASS/SSA → SRT; Space Grotesk auto-hospedada, tema escuro com
  três camadas de elevação, WCAG AA.
- **i18n:** locale em inglês em `/en` e `/en/configure` (padrão continua
  pt-BR, com seletor PT | EN).
- **Kit de release:** `scripts/release.ts` (manifesto de atualização com
  sha256 por artefato, att archives tar.gz/zip), `scripts/publish-repo.sh`
  (dry-run por padrão), `docs/UPDATE.md`, `docs/MIGRATION.md` e o payload de
  submissão em `release/stremio-submission.json`.

## [0.0.x] — legado

A versão anterior (Node/CommonJS) permanece no repositório antigo como
histórico; ver `docs/MIGRATION.md`.
