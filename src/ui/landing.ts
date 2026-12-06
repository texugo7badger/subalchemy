/**
 * Landing page (pt-BR). Server-rendered static HTML; app.js only wires tabs,
 * copy buttons and the pipeline draw-in. Sections follow py-20+ rhythm.
 */

import { VERSION } from '../config/constants';
import { brandBadge, icon, pageShell } from './components';
import { LANGUAGES_UI, PROVIDERS_UI } from './tokens';

const GITHUB = 'https://github.com/texugo7badger/subalchemy';
const RELEASES = `${GITHUB}/releases/latest`;

function header(): string {
  return `<a class="skip-link" href="#conteudo">Pular para o conteúdo</a>
<header class="site-header">
  <div class="wrap nav-row">
    <a class="brand" href="/">${brandBadge(38)}<span>Sub<em>Alchemy</em></span></a>
    <nav aria-label="Principal">
      <a class="btn btn-ghost" href="${RELEASES}" target="_blank" rel="noopener">${icon('github')} Releases</a>
      <a class="btn btn-gold" href="/configure">Configurar addon</a>
    </nav>
  </div>
</header>`;
}

/** Hero pipeline: VTT/ASS/ZIP/XZ chips flow into the cauldron, clean SRT leaves. */
function pipelineScene(): string {
  return `<figure class="cauldron-scene" aria-label="Legendas VTT, ASS, SSA, ZIP e XZ entram no caldeirão e saem como SRT limpo">
<svg viewBox="0 0 520 300" role="img" focusable="false">
  <defs>
    <radialGradient id="cauldronGlow" cx="50%" cy="60%" r="60%">
      <stop offset="0" stop-color="rgba(240,180,41,0.22)"/><stop offset="1" stop-color="rgba(240,180,41,0)"/>
    </radialGradient>
    <linearGradient id="streamGold" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#F0B429"/><stop offset="1" stop-color="#FFC94D"/>
    </linearGradient>
  </defs>
  <ellipse cx="270" cy="170" rx="200" ry="110" fill="url(#cauldronGlow)"/>
  <g class="chip"><rect x="8" y="26" width="64" height="26" rx="13"/><text x="40" y="43">VTT</text></g>
  <g class="chip"><rect x="8" y="70" width="64" height="26" rx="13"/><text x="40" y="87">ASS</text></g>
  <g class="chip"><rect x="8" y="114" width="64" height="26" rx="13"/><text x="40" y="131">SSA</text></g>
  <g class="chip"><rect x="8" y="158" width="64" height="26" rx="13"/><text x="40" y="175">ZIP</text></g>
  <g class="chip"><rect x="8" y="202" width="64" height="26" rx="13"/><text x="40" y="219">XZ</text></g>
  <g class="flow">
    <path class="draw" d="M78 40 C 150 40 160 96 232 128" pathLength="1"/>
    <path class="draw" d="M78 83 C 150 83 160 108 232 136" pathLength="1"/>
    <path class="draw" d="M78 127 C 150 127 160 122 232 146" pathLength="1"/>
    <path class="draw" d="M78 171 C 150 171 170 140 232 156" pathLength="1"/>
    <path class="draw" d="M78 215 C 150 215 180 158 232 166" pathLength="1"/>
  </g>
  <g class="cauldron">
    <path d="M262 132h96c2 0 4 2 3 4l-9 66a16 16 0 0 1-16 14h-52a16 16 0 0 1-16-14l-9-66c-1-2 1-4 3-4z" fill="#131A33" stroke="#F0B429" stroke-width="3"/>
    <ellipse cx="310" cy="132" rx="48" ry="10" fill="none" stroke="url(#streamGold)" stroke-width="3"/>
    <path class="smoke" d="M296 118c-8-16 8-22 0-40" pathLength="1"/>
    <path class="smoke" d="M322 120c-7-13 7-19 0-34" pathLength="1"/>
  </g>
  <path class="draw out" d="M370 138 H 452" pathLength="1"/>
  <g class="chip gold"><rect x="452" y="124" width="62" height="28" rx="14"/><text x="483" y="142">SRT</text></g>
</svg>
</figure>`;
}

function hero(): string {
  return `<section class="hero wrap" aria-labelledby="hero-t">
<div class="hero-copy">
  <p class="eyebrow">Addon para Stremio · v${VERSION}</p>
  <h1 id="hero-t">Sua central de <span class="gold-text">legendas</span> para o Stremio</h1>
  <p class="lead">Cinco fontes, 23 idiomas e conversão para SRT em tempo real. A TV da sala entende tudo — sem formato estranho, sem legenda do episódio errado.</p>
  <div class="cta-row">
    <a class="btn btn-gold btn-lg" href="#instalacao">${icon('download')} Baixar para o meu PC</a>
    <a class="btn btn-outline btn-lg" href="${GITHUB}" target="_blank" rel="noopener">${icon('github')} Ver no GitHub</a>
  </div>
  <ul class="hero-notes">
    <li>${icon('check')} Roda no seu PC ou VPS, sem serviço em segundo plano</li>
    <li>${icon('check')} Cabeçalhos seguros para Tizen e Android TV</li>
    <li>${icon('check')} Rejeição dura de episódio errado</li>
  </ul>
</div>
${pipelineScene()}
</section>`;
}

const PROBLEMS = [
  { t: 'Tizen e Android TV só aceitam SRT', d: 'Formatos modernos como VTT, ASS e SSA chegam travados no player da TV. O SubAlchemy converte tudo para SRT limpo antes de servir.' },
  { t: 'Legendas compactadas e com encoding torto', d: 'ZIP, XZ e GZ são abertos na hora; ISO-8859-1, CP1251 e afins são detectados e convertidos para UTF-8.' },
  { t: 'Episódio errado na hora de assistir', d: 'A pontuação de correspondência domina a temporada e o episódio, penaliza SDH e rejeita de vez candidatos fora da janela de tempo.' },
];

function howItWorks(): string {
  const steps = [
    { n: '1', t: 'Instale no seu PC', d: 'Um binário único para Windows, Linux ou macOS. Roda em primeiro plano e serve a rede local — nada de bandeja ou daemon.' },
    { n: '2', t: 'Configure os idiomas', d: 'Na página /configure, escolha até 3 idiomas por prioridade e, se quiser, adicione chaves de API das fontes.' },
    { n: '3', t: 'Instale no Stremio', d: 'Escaneie o QR code ou toque em “Instalar no Stremio”. O addon já entra configurado na sua conta.' },
  ];
  return `<section class="section wrap" aria-labelledby="how-t">
<h2 id="how-t">Como funciona</h2>
<ol class="steps">${steps.map((s) => `<li class="card step"><span class="step-n">${s.n}</span><h3>${s.t}</h3><p>${s.d}</p></li>`).join('')}</ol>
</section>`;
}

const FAQ = [
  { q: 'Preciso de chave de API?', a: 'Não para começar: AnimeTosho, SubDL, SubSource e Wyzie funcionam sem chave (com limites). A chave do OpenSubtitles é opcional e amplia o acervo.' },
  { q: 'Funciona na TV Samsung (Tizen)?', a: 'Sim. O servidor entrega o SRT com cabeçalhos e nomes de arquivo que os players de Tizen e Android TV aceitam, evitando “legenda não suportada”.' },
  { q: 'Os dados passam por terceiros?', a: 'As buscas vão direto do seu servidor para as fontes de legendas. Chaves de API ficam no seu disco, criptografadas na URL de instalação, e nunca aparecem em logs.' },
  { q: 'Precisa de internet o tempo todo?', a: 'Sim, para buscar legendas novas. As respostas ficam em cache por 12 horas, então replays imediatos não repetem a busca.' },
  { q: 'Roda em qual sistema?', a: 'Windows (x64), Linux (x64 e arm64) e macOS (x64 e arm64). Para VPS, há imagem Docker pronta.' },
];

function faqSection(): string {
  return `<section class="section wrap narrow" aria-labelledby="faq-t">
<h2 id="faq-t">Perguntas frequentes</h2>
<div class="faq-list">${FAQ.map((f, i) => `<details class="faq"${i === 0 ? ' open' : ''}><summary>${f.q}</summary><p>${f.a}</p></details>`).join('')}</div>
</section>`;
}

function languagesCloud(): string {
  const chips = LANGUAGES_UI.slice(0, 23)
    .map((l) => `<span class="lang-chip">${l.label}</span>`)
    .join('');
  return `<section class="section wrap narrow" aria-labelledby="langs-t">
<h2 id="langs-t">23 idiomas, com as variações que importam</h2>
<p class="muted">Português do Brasil, português de Portugal e português neutro são tratados como alvos distintos — nunca colapsados num só código.</p>
<div class="lang-cloud">${chips}</div>
</section>`;
}

export function renderLanding(): string {
  const body = `
${header()}
<main id="conteudo">
${hero()}

<section class="section wrap" aria-labelledby="problem-t">
<h2 id="problem-t">O problema</h2>
<p class="lead muted">Baixar a legenda é fácil. Fazer a TV da sala abrir essa legenda é que é difícil.</p>
<div class="grid-3">${PROBLEMS.map((p) => `<article class="card"><h3>${p.t}</h3><p>${p.d}</p></article>`).join('')}</div>
</section>

${howItWorks()}

<section class="section wrap" aria-labelledby="fonts-t">
<h2 id="fonts-t">Cinco fontes, uma resposta por idioma</h2>
<p class="muted">Cada busca consulta todas as fontes em paralelo e devolve o melhor resultado <em>por idioma pedido</em> — até 3 idiomas por vez.</p>
<div class="grid-5">${PROVIDERS_UI.map((p) => `<article class="card provider"><h3>${p.name}</h3><p>${p.note}</p></article>`).join('')}</div>
</section>

${languagesCloud()}

<section class="section wrap narrow" id="instalacao" aria-labelledby="inst-t">
<h2 id="inst-t">Instalação em 3 abas</h2>
<p class="muted">Baixe o binário da versão ${VERSION} e execute na pasta que preferir. Não há instalador: é um arquivo só.</p>
<div class="tabs" data-tabs>
  <div class="tab-list" role="tablist" aria-label="Sistemas operacionais">
    <button role="tab" id="tab-win" aria-selected="true" aria-controls="pane-win" type="button">Windows</button>
    <button role="tab" id="tab-linux" aria-selected="false" aria-controls="pane-linux" type="button" tabindex="-1">Linux</button>
    <button role="tab" id="tab-macos" aria-selected="false" aria-controls="pane-macos" type="button" tabindex="-1">macOS</button>
  </div>
  <div role="tabpanel" id="pane-win" aria-labelledby="tab-win">
    <p>Abra o PowerShell e baixe o executável:</p>
    <pre data-copyable><code>curl.exe -fLO https://github.com/texugo7badger/subalchemy/releases/latest/download/subalchemy-windows-x64.exe</code></pre>
    <p>Depois execute <code>subalchemy-windows-x64.exe</code> — o servidor sobe em <code>http://localhost:7777</code>.</p>
  </div>
  <div role="tabpanel" id="pane-linux" aria-labelledby="tab-linux" hidden>
    <pre data-copyable><code>curl -fL https://github.com/texugo7badger/subalchemy/releases/latest/download/subalchemy-linux-x64 -o subalchemy &amp;&amp; chmod +x subalchemy &amp;&amp; ./subalchemy</code></pre>
    <p>Para Raspberry Pi ou arm64, troque <code>subalchemy-linux-x64</code> por <code>subalchemy-linux-arm64</code>.</p>
  </div>
  <div role="tabpanel" id="pane-macos" aria-labelledby="tab-macos" hidden>
    <pre data-copyable><code>curl -fL https://github.com/texugo7badger/subalchemy/releases/latest/download/subalchemy-darwin-arm64 -o subalchemy &amp;&amp; chmod +x subalchemy &amp;&amp; ./subalchemy</code></pre>
    <p>Em Macs Intel, use <code>subalchemy-darwin-x64</code>.</p>
  </div>
</div>
</section>

<section class="section wrap narrow" aria-labelledby="vps-t">
<h2 id="vps-t">Ou deixe num VPS</h2>
<p class="muted">Para nunca depender do PC ligado, suba a imagem Docker no servidor:</p>
<pre data-copyable><code>docker run -d --name subalchemy -p 7777:7777 -v subalchemy:/data ghcr.io/texugo7badger/subalchemy:latest</code></pre>
<p class="muted">O manifesto usa o domínio do VPS em vez do IP da rede local.</p>
</section>

<section class="section wrap narrow cta-final" aria-labelledby="cta2-t">
<h2 id="cta2-t">Pronto para transformar suas legendas?</h2>
<p class="lead muted">Configure os idiomas, escaneie o QR e assista.</p>
<div class="cta-row center">
  <a class="btn btn-gold btn-lg" href="/configure">Configurar agora</a>
  <a class="btn btn-outline btn-lg" href="${GITHUB}" target="_blank" rel="noopener">${icon('github')} Código-fonte</a>
</div>
</section>

${faqSection()}
</main>

<footer class="site-footer">
<div class="wrap footer-row">
  <p>SubAlchemy v${VERSION} · feito por <a href="https://github.com/texugo7badger" target="_blank" rel="noopener">texugo7badger</a></p>
  <p class="footer-links">
    <a href="${GITHUB}" target="_blank" rel="noopener">GitHub</a>
    <a href="https://ko-fi.com/texugo7badger" target="_blank" rel="noopener">Ko-fi</a>
    <a href="https://livepix.gg/texugo7badger" target="_blank" rel="noopener">Livepix</a>
  </p>
</div>
</footer>`;

  return pageShell(
    {
      title: 'SubAlchemy — Suas legendas, completas em qualquer tela.',
      description:
        'Addon de legendas para Stremio: 5 fontes, 23 idiomas, conversão para SRT em tempo real e compatível com Tizen e Android TV.',
      path: '/',
    },
    body,
  );
}
