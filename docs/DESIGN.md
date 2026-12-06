# SubAlchemy — DESIGN.md

Versão 0.1.0 · hop `ui` · decisão registrada (sessão não assistida): **acento ouro + atmosfera violeta**, conforme a DESIGN LAW do projeto.

## 1. Decisão registrada

O SubAlchemy carrega uma alma já existente — o observatório cósmico azul-marinho/violeta com um selo circular de borda dourada, caldeirão e fumaça que sobe formando uma trilha de legenda. O redesign a preserva como SVG limpo e escalável, e a decisão consciente foi: **um único acento (ouro alquímico) sobre atmosfera violeta**, nunca o contrário. Violeta é clima de fundo; ouro é ação, destaque e identidade. Inter e system-ui ficam de fora por decisão deliberada: a identidade tipográfica é Space Grotesk Variable auto-hospedada.

## 2. Paleta

| Token | Valor | Papel |
| --- | --- | --- |
| `--bg` | `#05060F` | Fundo da página (elevação 0) |
| `--surface` | `#0B0E1E` | Cards, seções (elevação 1) |
| `--elevated` | `#131A33` | Painéis sticky, popovers (elevação 2) |
| `--line` | `#232C4D` | Bordas e divisórias |
| `--text` | `#F2F0FF` | Texto principal |
| `--muted` | `#9AA3C7` | Texto secundário (contraste ≥ 7:1 sobre `--bg`) |
| `--accent` | `#F0B429` | Ouro alquímico — CTAs, ativos, detalhes |
| `--accent-strong` | `#FFC94D` | Hover/ênfase do ouro |
| `--gold-glow` | `rgba(240,180,41,.18)` | Brilho/caustic do ouro |
| atmosfera | violeta/índigo em gradientes radiais de fundo | Somente atmosfera — **nunca** em texto, bordas, botões ou estados |

Regras de uso: ouro em no máximo ~10% da superfície; o ouro nunca é aplicado sobre violeta em texto (contraste); os três níveis de elevação são visualmente distinguíveis (verificados no `extract-page-styles`).

## 3. Tipografia

- **Space Grotesk Variable** (300–700), auto-hospedada em `public/assets/fonts/space-grotesk-latin.woff2` (woff2-variations, `font-display: swap`, preload). Fallback `ui-sans-serif` apenas como rede de segurança.
- Escala: `--text-2xl clamp(2.1rem … 3.2rem)` (H1), `--text-xl` (H2), `1.25rem` (H3), `1rem`, `0.9rem`, `0.78rem` (micro-rótulos).
- Títulos com `letter-spacing: -0.02em`; corpo com `line-height: 1.65`.

## 4. Logo

`public/assets/logo.svg` (120×120): selo circular com anel dourado em gradiente `#F0B429 → #FFC94D`, microtipografia `VTT · ASS · SSA · ZIP · XZ · SRT` no anel, caldeirão em relevo escuro com borda dourada, duas volutas de fumaça e a trilha de legenda (`rect` dourado + linha) que a fumaça "forma". Funciona em 24 px (favicon simplificado: anel + caldeirão + uma trilha). `og.svg` (1200×630) reproduz o selo com o título "Suas legendas, completas em qualquer tela." e chips VTT/ASS→SRT.

## 5. Movimento

- Assinatura: desenho das trilhas (SVG `stroke-dashoffset` com `pathLength="1"`) dos chips de formato até o caldeirão, disparado por `IntersectionObserver`; fumaça entra por último. Sem loop infinito.
- `prefers-reduced-motion: reduce` desliga animações/transições e mostra a cena estática completa (`stroke-dashoffset: 0 !important`).
- Micro-movimento: botões com `transform 0.15s`, foco sempre visível (anel duplo ouro).

## 6. Acessibilidade (WCAG 2.2 AA)

- Skip-link visível no foco; landmarks (`header/main/footer/nav`), um `h1` por página, hierarquia sem saltos.
- Contraste: `--text` ≥ 15:1 e `--muted` ≥ 7:1 sobre os três níveis; texto sobre ouro é `#201400` (≥ 10:1).
- Navegação por teclado: abas ARIA (setas + `aria-selected`), acordeões `<details>` nativos, chips com `aria-pressed`, anel de foco ouro duplo em tudo interativo.
- Testes de chave e status de idiomas anunciados via `aria-live="polite"`; resultados nunca dependem só de cor (texto explícito).
- Alvos de toque ≥ 44 px (botões ≥ 2.75rem de altura); formulários com `<label>` (visível ou `sr-only`).

## 7. Performance e CSP

- Zero CDN: fontes, SVGs, CSS e JS servidos do próprio binário/servidor. `app.css` ≈ 15 KB, `app.js` ≈ 9 KB (vanilla, sem framework).
- `@font-face` com preload único (subconjunto latin) — LCP estável.
- CSP aplicada em middleware para HTML (`style-src 'self'`, `script-src 'self'`, `img-src 'self' data:` — o QR chega como data URI).
