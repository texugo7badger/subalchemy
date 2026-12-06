/* SubAlchemy UI — vanilla JS, fetch only, no frameworks, no CDN.
 * Locale-agnostic: user-visible strings come from the server-rendered
 * #i18n-data JSON payload (see src/ui/i18n.ts clientBundle). */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const page = document.body.dataset.page;

  /* ---------- Locale strings (injected per render) ---------- */
  const I18N = (() => {
    try { return JSON.parse($('#i18n-data')?.textContent ?? '{}'); } catch { return {}; }
  })();

  /* ---------- Clipboard ---------- */
  function copyText(text, btn) {
    const done = () => {
      if (!btn) return;
      btn.classList.add('copied');
      const prev = btn.getAttribute('aria-label');
      btn.setAttribute('aria-label', I18N.copied ?? 'Copied');
      setTimeout(() => { btn.classList.remove('copied'); if (prev) btn.setAttribute('aria-label', prev); }, 1500);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    } else fallbackCopy(text, done);
  }
  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { /* user copies manually */ }
    ta.remove(); done();
  }
  function attachCopyButtons() {
    $$('pre[data-copyable]').forEach((pre) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'copy-btn';
      btn.setAttribute('aria-label', I18N.copyCommand ?? 'Copy command');
      btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 9h10v12H9z"/><path d="M5 3h10v4H7v10H5z" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
      btn.addEventListener('click', () => copyText($('code', pre)?.textContent ?? '', btn));
      pre.appendChild(btn);
    });
    $$('[data-copy]').forEach((btn) => {
      const target = document.getElementById(btn.dataset.copy);
      btn.addEventListener('click', () => { if (target) copyText(target.value, btn); });
    });
  }

  /* ---------- Landing tabs (ARIA) ---------- */
  function initTabs() {
    const list = $('[data-tabs] .tab-list');
    if (!list) return;
    const tabs = $$('[role="tab"]', list);
    const select = (tab) => {
      tabs.forEach((t) => {
        const on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        const pane = document.getElementById(t.getAttribute('aria-controls'));
        if (pane) pane.hidden = !on;
      });
      tab.focus();
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => select(t));
      t.addEventListener('keydown', (e) => {
        const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        select(tabs[(i + dir + tabs.length) % tabs.length]);
      });
    });
  }

  /* ---------- Pipeline draw-in (signature interaction, reduced-motion safe) ---------- */
  function initPipeline() {
    const scene = $('.cauldron-scene svg');
    if (!scene) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) { scene.classList.add('drawn'); return; }
    if (!('IntersectionObserver' in window)) { scene.classList.add('drawn'); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { scene.classList.add('drawn'); io.disconnect(); }
    }, { threshold: 0.35 });
    io.observe(scene);
  }

  /* ---------- Configure: language priority chips ---------- */
  const MAX_LANGS = 3;

  function initChips(state) {
    const chips = $$('.chip-toggle');
    const status = $('#chip-status');
    const filter = $('#lang-filter');
    const render = () => {
      const chosen = chips.filter((c) => c.getAttribute('aria-pressed') === 'true');
      chosen.forEach((c, i) => $('.chip-order', c).textContent = String(i + 1));
      chips.forEach((c) => {
        if (c.getAttribute('aria-pressed') !== 'true') $('.chip-order', c).textContent = '';
      });
      if (status) {
        const names = chosen.map((c) => c.textContent.replace(/^\d+/, '').trim());
        status.textContent = (I18N.chipsStatus ?? '{n} of {max} languages selected.')
          .replace('{n}', String(chosen.length)).replace('{max}', String(MAX_LANGS)) +
          (chosen.length ? (I18N.chipsOrder ?? ' Order: ') + names.join(' → ') : '');
      }
      state.languages = chosen.map((c) => c.dataset.lang);
    };
    chips.forEach((c) => {
      c.addEventListener('click', () => {
        const pressed = c.getAttribute('aria-pressed') === 'true';
        if (pressed) { c.setAttribute('aria-pressed', 'false'); render(); return; }
        if (state.languages.length >= MAX_LANGS) return;
        c.setAttribute('aria-pressed', 'true');
        render();
      });
    });
    if (filter) filter.addEventListener('input', () => {
      const q = filter.value.trim().toLowerCase();
      chips.forEach((c) => {
        c.dataset.hidden = String(q.length > 0 && !c.textContent.toLowerCase().includes(q));
      });
    });
    render();
    return { restore(list) {
      if (!Array.isArray(list)) return;
      list.slice(0, MAX_LANGS).forEach((code) => {
        const c = chips.find((x) => x.dataset.lang === code);
        if (c) c.setAttribute('aria-pressed', 'true');
      });
      render();
    } };
  }

  /* ---------- Configure: API key test (server codes → localized messages) ---------- */
  function localizedTestMessage(data) {
    if (data.ok) return (I18N.keyOk ?? 'Key accepted.');
    if (data.error === 'invalid_provider') return I18N.keyRefused ?? data.message;
    if (data.error === 'provider_unreachable') return I18N.keyProviderError ?? data.message;
    return I18N.keyRefused ?? data.message;
  }

  function initKeyTests(state) {
    $$('.btn-test').forEach((btn) => {
      const out = $(`[data-result="${btn.dataset.provider}"]`);
      const input = document.getElementById(`key-${btn.dataset.provider}`);
      btn.addEventListener('click', async () => {
        const key = (input?.value ?? '').trim();
        if (!key) { out.textContent = I18N.keyEmpty ?? ''; out.className = 'test-result err'; return; }
        btn.disabled = true;
        out.textContent = I18N.keyTesting ?? ''; out.className = 'test-result';
        try {
          const res = await fetch('/api/test-key', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ provider: btn.dataset.provider, apiKey: key }),
          });
          const data = await res.json();
          out.textContent = data.ok && data.latencyMs != null
            ? `${localizedTestMessage(data)} (${data.latencyMs} ms)`
            : localizedTestMessage(data);
          out.className = 'test-result ' + (data.ok ? 'ok' : 'err');
        } catch {
          out.textContent = I18N.keyNetwork ?? '';
          out.className = 'test-result err';
        } finally { btn.disabled = false; }
      });
      input?.addEventListener('input', () => { state[btn.dataset.provider + 'ApiKey'] = input.value.trim() || undefined; });
    });
  }

  /* ---------- Configure: save → install URL + QR + stremio:// ---------- */
  function initSave(state) {
    const saveBtn = $('#btn-save');
    const installBtn = $('#btn-install');
    const urlInput = $('#manifest-url');
    const qrBox = $('#qr-box');
    const qrImg = $('#qr-img');
    if (!saveBtn) return;
    const collect = () => {
      const cfg = { languages: state.languages };
      for (const p of ['subdl', 'subsource', 'wyzie', 'opensubtitles']) {
        const v = (document.getElementById(`key-${p}`)?.value ?? '').trim();
        if (v) cfg[p + 'ApiKey'] = v;
      }
      if ($('#allow-legacy')?.checked) cfg.allowLegacy = true;
      return cfg;
    };
    saveBtn.addEventListener('click', async () => {
      const cfg = collect();
      if (!cfg.languages.length) {
        urlInput.value = I18N.saveEmpty ?? '';
        return;
      }
      saveBtn.disabled = true;
      try {
        // Persist first (cookie-bound store), then build the encrypted link.
        const saved = await fetch('/api/config/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cfg),
        });
        if (!saved.ok) throw new Error('save ' + saved.status);
        const res = await fetch('/api/install-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cfg),
        });
        if (!res.ok) throw new Error('http ' + res.status);
        const data = await res.json();
        urlInput.value = data.url;
        installBtn.href = data.installUrl;
        installBtn.hidden = false;
        if (data.qrSvg) {
          qrImg.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(data.qrSvg);
          qrBox.hidden = false;
        } else qrBox.hidden = true;
      } catch {
        urlInput.value = I18N.saveError ?? '';
      } finally { saveBtn.disabled = false; }
    });
  }

  /* ---------- Configure: restore cookie-bound config ---------- */
  async function restoreConfig(chips, state) {
    try {
      const res = await fetch('/api/config/restore');
      if (!res.ok) return;
      const data = await res.json();
      const cfg = data.config;
      if (!cfg) return;
      chips.restore(cfg.languages);
      for (const p of ['subdl', 'subsource', 'wyzie', 'opensubtitles']) {
        const v = cfg[p + 'ApiKey'];
        if (typeof v === 'string' && v) {
          const input = document.getElementById(`key-${p}`);
          if (input) input.value = v;
        }
      }
      if (cfg.allowLegacy === true) $('#allow-legacy').checked = true;
      state.languages = chips ? Array.from(document.querySelectorAll('.chip-toggle[aria-pressed="true"]')).map((c) => c.dataset.lang) : [];
    } catch { /* first visit — nothing to restore */ }
  }

  /* ---------- Boot ---------- */
  attachCopyButtons();
  initTabs();
  initPipeline();
  if (page === '/configure') {
    const state = { languages: [] };
    const chips = initChips(state);
    restoreConfig(chips, state);
    initKeyTests(state);
    initSave(state);
  }
})();
