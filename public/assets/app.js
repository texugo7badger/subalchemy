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

  /* ---------- Configure: install card tabs (Desktop / TV) ---------- */
  function isLoopbackHost(hostname) {
    const host = String(hostname || '').toLowerCase();
    return host === 'localhost' || host === '::1' || /^127\./.test(host) || host.endsWith('.localhost');
  }

  function initInstallTabs() {
    const tabs = $$('.install-tab');
    if (!tabs.length) return { isLanPage: () => false, selectIndex: () => {} };
    const select = (tab, focus) => {
      tabs.forEach((t) => {
        const on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        const pane = document.getElementById(t.getAttribute('aria-controls'));
        if (pane) pane.hidden = !on;
      });
      if (focus) tab.focus();
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => select(t));
      t.addEventListener('keydown', (e) => {
        const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        select(tabs[(i + dir + tabs.length) % tabs.length], true);
      });
    });
    // Default: Desktop on a loopback page, TV when opened at a LAN IP.
    const lanPage = !isLoopbackHost(window.location.hostname);
    if (lanPage) select(tabs[1]);
    return { isLanPage: () => lanPage, selectIndex: (i, focus) => select(tabs[i], focus) };
  }

  /* ---------- Configure: save → install URL + QR + stremio:// ---------- */
  function initSave(state, installTabs) {
    const saveBtn = $('#btn-save');
    if (!saveBtn) return;
    const card = $('#install-card');
    const installBtn = $('#btn-install');
    const primaryBtn = $('#btn-copy-primary');
    const urlInput = $('#manifest-url');
    const lanInput = $('#lan-url');
    const qrBox = $('#qr-box');
    const qrImg = $('#qr-img');
    const warn = $('#install-warn');
    const localOnly = $('#install-local-only');
    const tvTab = $('#tab-tv');
    const status = $('#copy-status');
    let lanUrl = null;

    const showCopyStatus = () => {
      if (!status) return;
      status.textContent = I18N.copyStatus ?? 'URL copied.';
      setTimeout(() => { if (status.textContent === (I18N.copyStatus ?? 'URL copied.')) status.textContent = ''; }, 6000);
    };

    if (primaryBtn) {
      primaryBtn.addEventListener('click', () => {
        // Best URL: LAN when the reader is on the TV tab, desktop otherwise.
        const tvActive = tvTab && tvTab.getAttribute('aria-selected') === 'true';
        const target = (tvActive && lanUrl) || urlInput.value || lanUrl || '';
        if (target) copyText(target, primaryBtn);
        showCopyStatus();
      });
    }

    const collect = () => {
      const cfg = { languages: state.languages };
      for (const p of ['subdl', 'subsource', 'wyzie', 'opensubtitles']) {
        const v = (document.getElementById(`key-${p}`)?.value ?? '').trim();
        if (v) cfg[p + 'ApiKey'] = v;
      }
      cfg.allowLegacy = Boolean($('#allow-legacy')?.checked);
      return cfg;
    };

    const showLocal = (data) => {
      lanUrl = typeof data.lanUrl === 'string' && data.lanUrl.startsWith('http://') ? data.lanUrl : null;
      if (card) card.dataset.mode = 'http-copy';
      if (installBtn) { installBtn.hidden = true; installBtn.removeAttribute('href'); }
      if (primaryBtn) primaryBtn.hidden = false;
      $$('[data-note-https]').forEach((el) => { el.hidden = true; });
      $$('[data-note-http]').forEach((el) => { el.hidden = false; });
      const desktop = typeof data.desktopUrl === 'string' ? data.desktopUrl : data.url;
      // Local mode is always plain http:// — never https://localhost.
      urlInput.value = String(desktop ?? '').startsWith('http://') ? desktop : (data.url ?? '');
      lanInput.value = lanUrl ?? '';
      const hasLan = !!lanUrl;
      if (tvTab) tvTab.hidden = !hasLan;
      if (localOnly) localOnly.hidden = hasLan;
      if (!hasLan && installTabs && installTabs.selectIndex) installTabs.selectIndex(0);
      // The QR never encodes a loopback address while a LAN URL exists.
      const qrUrl = typeof data.qrUrl === 'string' ? data.qrUrl : '';
      if (hasLan && data.qrSvg && qrUrl && !isLoopbackHost(new URL(qrUrl, window.location.origin).hostname)) {
        qrImg.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(data.qrSvg);
        qrBox.hidden = false;
      } else qrBox.hidden = true;
      // Opened at localhost but a LAN URL exists: warn before it hits a TV.
      if (warn) warn.hidden = !(lanUrl && isLoopbackHost(window.location.hostname));
    };

    const showDeeplink = (data) => {
      if (card) card.dataset.mode = 'https-deeplink';
      if (installBtn && typeof data.installUrl === 'string' && data.installUrl.startsWith('stremio://')) {
        installBtn.href = data.installUrl;
        installBtn.hidden = false;
      }
      if (primaryBtn) primaryBtn.hidden = true;
      urlInput.value = data.url ?? '';
      lanInput.value = data.lanUrl ?? '';
      lanUrl = data.lanUrl ?? null;
      if (warn) warn.hidden = true;
      if (localOnly) localOnly.hidden = true;
      if (data.qrSvg && data.qrUrl && !isLoopbackHost(new URL(data.qrUrl, window.location.origin).hostname)) {
        qrImg.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(data.qrSvg);
        qrBox.hidden = false;
      } else qrBox.hidden = true;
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
        if (data.mode === 'https-deeplink') showDeeplink(data);
        else showLocal(data);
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
      const legacyToggle = $('#allow-legacy');
      if (legacyToggle && typeof cfg.allowLegacy === 'boolean') {
        legacyToggle.checked = cfg.allowLegacy;
        legacyToggle.setAttribute('aria-checked', cfg.allowLegacy ? 'true' : 'false');
      }
      state.languages = chips ? Array.from(document.querySelectorAll('.chip-toggle[aria-pressed="true"]')).map((c) => c.dataset.lang) : [];
    } catch { /* first visit — nothing to restore */ }
  }

  /* ---------- Configure: System card (status + opt-in autostart) ---------- */
  function fmtUptime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m` : '<1m';
  }

  function initSystemCard() {
    const card = $('#system-card');
    if (!card) return;
    const rss = $('#sys-rss');
    const uptime = $('#sys-uptime');
    const proc = $('#sys-proc');
    const port = $('#sys-port');
    const mode = $('#sys-mode');
    const version = $('#sys-version');
    const sw = $('#allow-autostart');
    const note = $('#sys-autostart-note');
    const live = $('#sys-live');
    const noteDefault = note ? note.textContent : '';
    let inFlight = false;
    let timer = 0;

    const setLive = (msg) => {
      if (!live) return;
      live.textContent = msg;
      setTimeout(() => { if (live.textContent === msg) live.textContent = ''; }, 6000);
    };

    const setUnsupported = (reason) => {
      if (!sw) return;
      sw.disabled = true;
      sw.checked = false;
      sw.setAttribute('aria-checked', 'false');
      const map = {
        'dev-mode': I18N.sysReasonDevMode,
        'write-failed': I18N.sysReasonWriteFailed,
        'unknown-platform': I18N.sysReasonUnknown,
      };
      if (note) note.textContent = map[reason] ?? (I18N.sysReasonUnknown ?? '');
    };

    async function refresh() {
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await fetch('/api/system/status', { headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error('status ' + res.status);
        const s = await res.json();
        if (rss) rss.textContent = String(Math.round(Number(s.rssMb) || 0));
        if (uptime) uptime.textContent = fmtUptime(s.uptimeSec);
        if (proc && typeof s.processName === 'string' && s.processName) proc.textContent = s.processName;
        if (port && Number.isInteger(s.port)) port.textContent = String(s.port);
        if (mode && typeof s.mode === 'string' && s.mode) mode.textContent = s.mode;
        if (version && typeof s.version === 'string' && s.version) version.textContent = 'v' + s.version;
        if (sw && s.autostart) {
          if (s.autostart.supported === true) {
            sw.disabled = false;
            sw.checked = s.autostart.enabled === true;
            sw.setAttribute('aria-checked', String(sw.checked));
            if (note) note.textContent = noteDefault;
          } else setUnsupported(s.autostart.reason);
        }
        // Execution group: mode, tray state — always from the status payload,
        // never guessed client-side.
        const pill = $('#bg-mode');
        const detail = $('#bg-detail');
        const isBg = s.background === true;
        if (pill) {
          pill.textContent = isBg ? (I18N.execBgOn ?? '') : (I18N.execBgOff ?? '');
          pill.classList.toggle('on', isBg);
        }
        if (detail) {
          detail.textContent = isBg
            ? (I18N.execBgDetail ?? '').replace('{port}', String(s.port ?? '')).replace('{up}', fmtUptime(s.uptimeSec))
            : '';
        }
        const trayLine = $('#bg-tray');
        const trayHint = $('#bg-tray-hint');
        const tray = s.tray ?? {};
        if (trayLine) {
          const on = tray.running === true;
          trayLine.textContent = on ? (I18N.execTrayOn ?? '') : (I18N.execTrayOff ?? '');
          trayLine.classList.toggle('on', on);
          trayLine.classList.toggle('off', !on);
          if (trayHint) {
            if (on) { trayHint.hidden = true; }
            else {
              trayHint.hidden = false;
              trayHint.textContent = trayReasonHint(tray.reason);
            }
          }
        }
      } catch {
        // Failure leaves the em-dashes in place — never a crash, never a raw key.
        setLive(I18N.sysStatusFail ?? '');
      } finally { inFlight = false; }
    }

    // Refresh every 30s only while the tab is visible; pause when hidden.
    const start = () => { if (!timer) timer = setInterval(refresh, 30000); };
    const stop = () => { if (timer) { clearInterval(timer); timer = 0; } };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stop();
      else { refresh(); start(); }
    });

    sw?.addEventListener('change', async () => {
      if (sw.disabled) return;
      const enabled = sw.checked;
      sw.disabled = true;
      sw.setAttribute('aria-checked', String(enabled));
      setLive(I18N.sysSaving ?? '');
      try {
        const res = await fetch('/api/system/autostart', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.error) throw new Error(data.error || 'http ' + res.status);
        setLive(enabled ? (I18N.sysAutostartOn ?? '') : (I18N.sysAutostartOff ?? ''));
      } catch {
        // Revert to the real server state — never fake success.
        setLive(I18N.sysAutostartError ?? '');
      } finally { refresh(); }
    });

    refresh();
    start();

    return {
      // Called after a successful shutdown: the polling would otherwise hit a
      // dead port forever and paint "status unavailable" over "stopped".
      stopPolling: stop,
    };
  }

  /** Localized tray-off explanation; never leaks the raw machine token. */
  function trayReasonHint(reason) {
    switch (reason) {
      case 'gnome-appindicator-missing': return I18N.execTrayGnome ?? '';
      case 'dev-mode': return I18N.execTrayDev ?? '';
      case 'headless': return I18N.execTrayHeadless ?? '';
      case 'missing-helper':
      case 'helper-corrupt':
      case 'helper-write-failed':
      case 'icon-missing':
      case 'module-missing': return I18N.execTrayHelper ?? '';
      default: return I18N.execTrayGeneric ?? '';
    }
  }

  /* ---------- Execution actions: logs, confirmed shutdown, start command ---------- */
  function initExecGroup(sysCard) {
    const setMsg = (msg, ok) => {
      const el = $('#exec-status');
      if (!el) return;
      el.textContent = msg;
      el.className = 'test-result' + (ok ? ' ok' : '');
    };
    const startBtn = $('#btn-copy-start');
    if (startBtn) {
      startBtn.addEventListener('click', () => {
        copyText('subalchemy --background --tray', startBtn);
        setMsg(I18N.execStartCopied ?? '', true);
      });
    }
    const logsBtn = $('#btn-logs');
    if (logsBtn) {
      logsBtn.addEventListener('click', async () => {
        logsBtn.disabled = true;
        try {
          const res = await fetch('/api/system/open-logs', { method: 'POST' });
          const data = await res.json().catch(() => null);
          if (res.ok && data && data.ok) setMsg(I18N.execLogsOk ?? '', true);
          else {
            // No folder opener on the server side: the path itself is the
            // fallback the user can paste into a file manager.
            copyText((data && data.path) || '', logsBtn);
            setMsg(I18N.execLogsCopied ?? '', true);
          }
        } catch { setMsg(I18N.execLogsCopied ?? '', true); }
        finally { logsBtn.disabled = false; }
      });
    }
    const stopBtn = $('#btn-stop');
    if (stopBtn) {
      stopBtn.addEventListener('click', async () => {
        // Confirm before pulling the rug under the TV session.
        if (!window.confirm(I18N.execConfirmStop ?? '')) return;
        stopBtn.disabled = true;
        setMsg(I18N.execStopping ?? '', false);
        try {
          const res = await fetch('/api/system/shutdown', { method: 'POST' });
          if (res.ok) {
            setMsg(I18N.execStopped ?? '', true);
            ['btn-logs', 'btn-copy-start'].forEach((id) => { const b = document.getElementById(id); if (b) b.disabled = true; });
            if (sysCard && sysCard.stopPolling) sysCard.stopPolling();
            return;
          }
          throw new Error('shutdown ' + res.status);
        } catch { setMsg(I18N.execStopFail ?? '', false); stopBtn.disabled = false; }
      });
    }
  }

  /* ---------- Configure: TV connection card (lastTv + LAN URL + QR + selftest) ---------- */
  function fmtTvTime(ts) {
    const date = new Date(Number(ts));
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString();
  }

  function initTvCard() {
    const last = $('#tv-last');
    const fixes = $('#tv-fixes');
    const lanInput = $('#tv-lan-url');
    const qrBox = $('#tv-qr-box');
    const qrImg = $('#tv-qr-img');
    const result = $('#tv-selftest');
    const buttons = $$('[data-selftest]');
    let testing = false;

    // LAN install URL + QR from the existing endpoint. It requires explicit
    // languages: reuse the saved config when one exists, otherwise the codec's
    // own defaults ("no config yet"). The QR never encodes a loopback address.
    (async () => {
      try {
        let languages = ['en', 'pt-br'];
        try {
          const saved = await fetch('/api/config/restore');
          if (saved.ok) {
            const s = await saved.json();
            const list = s?.config?.languages;
            if (Array.isArray(list) && list.length) languages = list.slice(0, 3);
          }
        } catch { /* first visit — codec defaults apply */ }
        const res = await fetch('/api/install-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ languages }),
        });
        if (res.ok) {
          const data = await res.json();
          if (typeof data.lanUrl === 'string' && data.lanUrl.startsWith('http://')) {
            if (lanInput) lanInput.value = data.lanUrl;
            const qrUrl = typeof data.qrUrl === 'string' ? data.qrUrl : '';
            if (data.qrSvg && qrUrl && !isLoopbackHost(new URL(qrUrl, window.location.origin).hostname)) {
              qrImg.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(data.qrSvg);
              qrBox.hidden = false;
            }
          } else {
            const localOnly = $('#tv-local-only');
            if (localOnly && data.reason === 'local-only') localOnly.hidden = false;
          }
        }
      } catch { /* URLs stay as server-rendered; QR is decorative */ }

      // "Did a TV ever call?" — /api/system/status carries lastTv.
      try {
        const res = await fetch('/api/system/status', { headers: { Accept: 'application/json' } });
        if (!res.ok) return;
        const s = await res.json();
        const entry = s.lastTv;
        if (entry && entry.path) {
          if (last) {
            last.textContent = `${I18N.tvLast ?? ''} ${fmtTvTime(entry.ts)} · ${entry.ip} · ${entry.path}`;
            last.className = 'tv-last ok';
          }
          if (fixes) fixes.hidden = true;
        }
      } catch { /* keep the honest "none yet" copy */ }
    })();

    buttons.forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (testing || !result) return;
        testing = true;
        buttons.forEach((b) => { b.disabled = true; });
        result.textContent = I18N.keyTesting ?? '';
        result.className = 'test-result';
        try {
          const res = await fetch(
            `/api/system/selftest?type=${encodeURIComponent(btn.dataset.selftest)}&id=${encodeURIComponent(btn.dataset.id)}`,
          );
          const d = await res.json().catch(() => null);
          if (!res.ok || !d) {
            result.textContent = I18N.tvFail ?? '';
            result.className = 'test-result err';
            return;
          }
          const answered = Array.isArray(d.providers)
            ? d.providers.filter((p) => p && p.ok).map((p) => p.id).slice(0, 4)
            : [];
          const providers = answered.length ? answered.join(', ') : (I18N.tvProvidersNone ?? '');
          const first = Array.isArray(d.sample) && d.sample[0]
            ? `${d.sample[0].lang} · ${d.sample[0].name}`
            : (I18N.tvSampleNone ?? '');
          if (d.ok) {
            result.textContent = (I18N.tvResult ?? '')
              .replace('{count}', String(d.count))
              .replace('{ms}', String(d.ms))
              .replace('{providers}', providers)
              .replace('{sample}', first);
            result.className = 'test-result ok';
          } else {
            result.textContent = (I18N.tvResultEmpty ?? '')
              .replace('{count}', String(d.count ?? 0))
              .replace('{ms}', String(d.ms ?? 0));
            result.className = 'test-result err';
          }
        } catch {
          result.textContent = I18N.keyNetwork ?? '';
          result.className = 'test-result err';
        } finally {
          testing = false;
          buttons.forEach((b) => { b.disabled = false; });
        }
      });
    });
  }

  /* ---------- Configure: Updates card (check / confirmed install / toggles) ---------- */
  function initUpdateCard() {
    const card = $('#updates');
    if (!card) return;
    const latest = $('#upd-latest');
    const lastCheck = $('#upd-last-check');
    const status = $('#upd-status');
    const checkBtn = $('#btn-upd-check');
    const installBtn = $('#btn-upd-install');
    const notes = $('#upd-notes');
    const serverNote = $('#upd-server-note');
    const autoCheck = $('#upd-auto-check');
    const autoInstall = $('#upd-auto-install');
    let latestVersion = '';
    let mode = '';
    let inFlight = false;

    const setStatus = (msg, cls) => {
      if (!status) return;
      status.textContent = msg;
      status.className = 'test-result' + (cls ? ' ' + cls : '');
    };
    const fmtCheck = (iso) => {
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? (I18N.updNever ?? '') : d.toLocaleString();
    };

    function paint(result) {
      if (latest) latest.textContent = result.latest ? 'v' + result.latest : '—';
      if (lastCheck) lastCheck.textContent = result.checkedAt ? fmtCheck(result.checkedAt) : (I18N.updNever ?? '');
      latestVersion = result.available && result.latest ? String(result.latest) : '';
      if (result.error) {
        setStatus((I18N.updFail ?? '').replace('{reason}', String(result.error)), 'err');
      } else if (result.available && result.latest) {
        setStatus((I18N.updAvailable ?? '').replace('{v}', String(result.latest)), 'ok');
      } else {
        setStatus(I18N.updLatest ?? '', 'ok');
      }
      const showInstall = Boolean(latestVersion) && mode !== 'server';
      if (installBtn) installBtn.hidden = !showInstall;
      if (serverNote) serverNote.hidden = mode !== 'server';
      if (mode === 'server') setStatus((status.textContent || '') + ' ' + (I18N.updServerMode ?? ''), 'err');
      if (notes) {
        const url = typeof result.notesUrl === 'string' && result.notesUrl.startsWith('http') ? result.notesUrl : '';
        if (url && !notes.querySelector('a')) {
          notes.textContent = '';
          const a = document.createElement('a');
          a.href = url;
          a.target = '_blank';
          a.rel = 'noopener';
          a.textContent = 'GitHub Releases';
          notes.appendChild(a);
        }
      }
    }

    async function refresh() {
      if (inFlight) return;
      inFlight = true;
      try {
        // mode comes from the same payload the System card already polls.
        try {
          const s = await fetch('/api/system/status', { headers: { Accept: 'application/json' } });
          if (s.ok) mode = String((await s.json()).mode ?? '');
        } catch { /* mode stays unknown; install stays visible until checked */ }
        const res = await fetch('/api/system/update', { headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error('update ' + res.status);
        paint(await res.json());
      } catch {
        setStatus(I18N.updNetwork ?? '', 'err');
      } finally { inFlight = false; }
    }

    checkBtn?.addEventListener('click', async () => {
      if (inFlight) return;
      inFlight = true;
      checkBtn.disabled = true;
      setStatus(I18N.updChecking ?? '', '');
      try {
        const res = await fetch('/api/system/update/check', { method: 'POST' });
        if (!res.ok) throw new Error('check ' + res.status);
        paint(await res.json());
      } catch {
        setStatus(I18N.updNetwork ?? '', 'err');
      } finally {
        inFlight = false;
        checkBtn.disabled = false;
      }
    });

    installBtn?.addEventListener('click', async () => {
      if (!latestVersion) return;
      // Double gate: the confirm dialog AND the server's confirm:true contract.
      if (!window.confirm((I18N.updConfirm ?? '').replace('{v}', latestVersion))) return;
      installBtn.disabled = true;
      checkBtn && (checkBtn.disabled = true);
      setStatus(I18N.updDownloading ?? '', '');
      try {
        const res = await fetch('/api/system/update/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ version: latestVersion, confirm: true }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.ok) {
          const reason = d && (d.error || d.note) ? String(d.error || d.note) : String(res.status);
          setStatus((I18N.updInstallFail ?? '').replace('{reason}', reason), 'err');
          if (d && d.mode === 'server') {
            if (serverNote) serverNote.hidden = false;
            setStatus((I18N.updInstallFail ?? '').replace('{reason}', reason) + ' ' + (I18N.updServerMode ?? ''), 'err');
          }
          return;
        }
        if (d.restarting) {
          setStatus(I18N.updInstalling ?? '', 'ok');
          // The server exits under us: poll until it answers again, then the
          // fresh status shows the new version.
          const deadline = Date.now() + 45000;
          const poll = setInterval(async () => {
            try {
              const r = await fetch('/api/system/update', { headers: { Accept: 'application/json' } });
              if (!r.ok) return;
              clearInterval(poll);
              paint(await r.json());
              setStatus(I18N.updDone ?? '', 'ok');
            } catch {
              if (Date.now() > deadline) { clearInterval(poll); setStatus(I18N.updNetwork ?? '', 'err'); }
            }
          }, 2000);
        } else {
          setStatus(I18N.updDone ?? '', 'ok');
        }
      } catch {
        setStatus((I18N.updInstallFail ?? '').replace('{reason}', 'network'), 'err');
      } finally {
        installBtn.disabled = false;
        checkBtn && (checkBtn.disabled = false);
      }
    });

    // The switches mirror the environment contract (UPDATE_AUTOCHECK /
    // UPDATE_AUTOINSTALL). They display the live state and stay read-only:
    // changing them needs a restart with the env var, so a fake toggle would
    // lie. GET /api/system/update/status is the truth source.
    (async () => {
      try {
        const res = await fetch('/api/system/update/status', { headers: { Accept: 'application/json' } });
        if (!res.ok) return;
        const s = await res.json();
        if (autoCheck && typeof s.autoCheck === 'boolean') {
          autoCheck.checked = s.autoCheck;
          autoCheck.setAttribute('aria-checked', String(s.autoCheck));
        }
        if (autoInstall && typeof s.autoInstall === 'boolean') {
          autoInstall.checked = s.autoInstall;
          autoInstall.setAttribute('aria-checked', String(s.autoInstall));
        }
      } catch { /* server-rendered defaults (on / off) remain the honest answer */ }
    })();

    refresh();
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
    const installTabs = initInstallTabs();
    initSave(state, installTabs);
    const sysCard = initSystemCard();
    initExecGroup(sysCard);
    initTvCard();
    initUpdateCard();
  }
})();
