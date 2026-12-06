/**
 * /configure page (pt-BR).
 *
 * Left column: language priority chips (max 3) + API-key accordions with a
 * live "Testar" button hitting POST /api/test-key + advanced toggles.
 * Right column: sticky install card — manifest URL, copy, server-generated QR
 * and the gold "Instalar no Stremio" CTA (stremio:// deep link).
 *
 * Server renders the full chip list so the page works without JS; app.js only
 * wires selection, search, save and redirect.
 */

import { brandBadge, icon, pageShell } from './components';
import { LANGUAGES_UI } from './tokens';

const KEYS = [
  {
    provider: 'subdl',
    label: 'SubDL',
    hint: 'Opcional. Pegue em subdl.com → API. Sem chave a fonte responde com limites.',
    optional: true,
  },
  {
    provider: 'subsource',
    label: 'SubSource',
    hint: 'Opcional. Conta gratuita em subsource.net.',
    optional: true,
  },
  {
    provider: 'wyzie',
    label: 'Wyzie',
    hint: 'Opcional. Chave no painel do Wyzie.',
    optional: true,
  },
  {
    provider: 'opensubtitles',
    label: 'OpenSubtitles',
    hint: 'Opcional, mas recomendado: maior acervo em português. Crie em opensubtitles.com → API keys.',
    optional: true,
  },
];

function languagePicker(): string {
  const chips = LANGUAGES_UI.map(
    (l) =>
      `<button type="button" class="chip-toggle" data-lang="${l.code}" aria-pressed="false"><span class="chip-order" aria-hidden="true"></span>${l.label}</button>`,
  ).join('');
  return `<section aria-labelledby="langs-h">
<h2 id="langs-h">1 · Idiomas por prioridade</h2>
<p class="muted">Escolha até 3. O primeiro tem prioridade; os demais entram como reserva. A resposta traz o melhor resultado <em>por idioma</em>.</p>
<search class="chip-search">
${'<svg class="icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m16.5 16.5 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'}
<label class="sr-only" for="lang-filter">Filtrar idiomas</label>
<input id="lang-filter" type="search" placeholder="Filtrar idiomas…" autocomplete="off">
</search>
<div class="chip-cloud" role="group" aria-label="Idiomas disponíveis">${chips}</div>
<p id="chip-status" class="chip-status" aria-live="polite">0 de 3 idiomas escolhidos.</p>
</section>`;
}

function keyAccordions(): string {
  const items = KEYS.map(
    (k) => `<details class="key-card" data-provider="${k.provider}">
<summary><span class="key-icon">${icon('key')}</span>${k.label}<span class="tag">opcional</span>${icon('chevron')}</summary>
<div class="key-body">
<p class="muted">${k.hint}</p>
<div class="key-row">
<label class="sr-only" for="key-${k.provider}">Chave de API do ${k.label}</label>
<input id="key-${k.provider}" name="${k.provider}" type="password" inputmode="text" autocomplete="off" spellcheck="false" placeholder="Chave de API">
<button type="button" class="btn btn-outline btn-test" data-provider="${k.provider}">Testar</button>
</div>
<p class="test-result" aria-live="polite" data-result="${k.provider}"></p>
</div>
</details>`,
  ).join('');
  return `<section aria-labelledby="keys-h">
<h2 id="keys-h">2 · Chaves de API <span class="muted inline">(todas opcionais)</span></h2>
${items}
</section>`;
}

function advancedToggles(): string {
  return `<section aria-labelledby="adv-h">
<h2 id="adv-h">3 · Avançado</h2>
<div class="toggle-row">
<input id="allow-legacy" type="checkbox" role="switch">
<label for="allow-legacy">Permitir correspondência legada</label>
</div>
<p class="muted">Aceita candidatos fora dos critérios rígidos de episódio/tempo quando nada melhor é encontrado. Por padrão está desligado: um episódio errado é rejeitado de vez.</p>
</section>`;
}

function installCard(): string {
  return `<aside class="install-card" aria-labelledby="install-h">
<h2 id="install-h">Instalar no Stremio</h2>
<ol class="install-steps">
<li>Salve a configuração — o link do manifesto é gerado com criptografia.</li>
<li>Escaneie o QR no celular com o Stremio aberto, ou toque no botão dourado.</li>
<li>Ative o addon no catálogo e assista.</li>
</ol>
<label class="sr-only" for="manifest-url">URL do manifesto</label>
<div class="manifest-row">
<input id="manifest-url" type="text" readonly value="Configure e salve para gerar" aria-readonly="true">
<button type="button" class="btn btn-outline btn-copy" data-copy="manifest-url" aria-label="Copiar URL do manifesto">${icon('copy')}</button>
</div>
<div class="qr-box" id="qr-box" hidden>
<img id="qr-img" src="" alt="QR code do manifesto para instalar no Stremio" width="180" height="180">
<p class="muted">Aponte a câmera do celular. O QR só aparece quando o servidor está num endereço de rede local.</p>
</div>
<button type="button" class="btn btn-gold btn-lg btn-save" id="btn-save">${icon('check')} Salvar e gerar link</button>
<a class="btn btn-gold btn-lg btn-install" id="btn-install" href="#" hidden>${icon('zap')} Instalar no Stremio</a>
<p class="muted note">A URL de instalação carrega sua configuração criptografada — ninguém além do seu servidor consegue ler as chaves.</p>
</aside>`;
}

export function renderConfigure(): string {
  const body = `
<a class="skip-link" href="#conteudo">Pular para o conteúdo</a>
<header class="site-header">
  <div class="wrap nav-row">
    <a class="brand" href="/">${brandBadge(38)}<span>Sub<em>Alchemy</em></span></a>
    <nav aria-label="Principal">
      <a class="btn btn-ghost" href="/">← Voltar ao início</a>
    </nav>
  </div>
</header>
<main id="conteudo">
<section class="wrap">
<h1>Configurar o SubAlchemy</h1>
<p class="lead muted">Três passos e o addon entra no Stremio já configurado. Tudo fica no seu servidor.</p>
</section>
<div class="wrap configure-grid">
<div class="configure-left">
${languagePicker()}
${keyAccordions()}
${advancedToggles()}
</div>
<div class="configure-right">
${installCard()}
</div>
</div>
</main>
<footer class="site-footer">
<div class="wrap footer-row">
  <p>SubAlchemy · feito por <a href="https://github.com/texugo7badger" target="_blank" rel="noopener">texugo7badger</a></p>
</div>
</footer>`;

  return pageShell(
    {
      title: 'Configurar — SubAlchemy',
      description: 'Escolha os idiomas, adicione chaves de API opcionais e instale o addon no Stremio.',
      path: '/configure',
    },
    body,
  );
}
