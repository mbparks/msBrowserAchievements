// ==UserScript==
// @name         Fake Achievement System
// @namespace    https://mbparks.com/
// @version      1.0.1
// @description  Awards absurd achievements for improbable browsing milestones.
// @author       M. B. Parks + ChatGPT
// @match        http://*/*
// @match        https://*/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        GM_getTab
// @grant        GM_saveTab
// @grant        GM_getTabs
// @grant        GM_registerMenuCommand
// ==/UserScript==

(() => {
  'use strict';

  const APP = Object.freeze({
    name: 'Fake Achievement System',
    version: '1.0.1',
    stateKey: 'fas:v1:state',
    tabSnapshotKey: 'fas:v1:tab-snapshot',
    siteDisabledKey: 'fas:v1:disabled-hosts',
    minimumArticleWords: 1200,
    minimumReaderSeconds: 30,
  });

  const ACHIEVEMENTS = Object.freeze([
    {
      id: 'tab-shepherd',
      icon: '🐑',
      title: 'Tab Shepherd',
      description: 'Closed 25 tabs without losing the entire flock.',
      metric: 'closedTabs',
      target: 25,
    },
    {
      id: 'primary-source-enjoyer',
      icon: '📜',
      title: 'Primary Source Enjoyer',
      description: 'Opened an original document instead of reading someone else summarize it.',
      metric: 'primarySources',
      target: 1,
    },
    {
      id: 'brave-traveler',
      icon: '🧭',
      title: 'Brave Traveler',
      description: 'Visited page two of search results. Few return from this expedition.',
      metric: 'pageTwoVisits',
      target: 1,
    },
    {
      id: 'old-web-naturalist',
      icon: '🕸️',
      title: 'Old Web Naturalist',
      description: 'Found a probable pre-2005 website in its native habitat.',
      metric: 'oldWebFinds',
      target: 1,
    },
    {
      id: 'popup-exorcist',
      icon: '🧙',
      title: 'Popup Exorcist',
      description: 'Closed 100 newsletter prompts and banished their conversion funnels.',
      metric: 'popupClosures',
      target: 100,
    },
    {
      id: 'actual-reader',
      icon: '📚',
      title: 'Actual Reader',
      description: 'Reached the end of a long article after spending enough time to plausibly read it.',
      metric: 'articleCompletions',
      target: 1,
    },
  ]);

  const DEFAULT_STATE = Object.freeze({
    schema: 1,
    revision: 0,
    metrics: {
      closedTabs: 0,
      primarySources: 0,
      pageTwoVisits: 0,
      oldWebFinds: 0,
      popupClosures: 0,
      articleCompletions: 0,
    },
    unlocked: {},
    seen: {
      primarySources: [],
      pageTwoVisits: [],
      oldWebDomains: [],
      articleCompletions: [],
    },
    settings: {
      muted: false,
      cabinetOpen: false,
    },
  });

  const runtime = {
    state: null,
    host: null,
    shadow: null,
    badge: null,
    panel: null,
    toastLayer: null,
    progressContext: {
      articleWords: 0,
      articleProgress: 0,
      articleEligible: false,
    },
    instanceId: null,
    startedAt: Date.now(),
  };

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function normalizeState(raw) {
    const base = clone(DEFAULT_STATE);
    if (!raw || typeof raw !== 'object') return base;

    base.schema = 1;
    base.revision = Number.isFinite(raw.revision) ? raw.revision : 0;
    base.metrics = { ...base.metrics, ...(raw.metrics || {}) };
    base.unlocked = { ...(raw.unlocked || {}) };
    base.seen = { ...base.seen, ...(raw.seen || {}) };
    base.settings = { ...base.settings, ...(raw.settings || {}) };

    for (const key of Object.keys(base.metrics)) {
      const value = Number(base.metrics[key]);
      base.metrics[key] = Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
    }

    for (const key of Object.keys(base.seen)) {
      if (!Array.isArray(base.seen[key])) base.seen[key] = [];
      base.seen[key] = [...new Set(base.seen[key].map(String))].slice(-500);
    }

    return base;
  }

  function readState() {
    return normalizeState(GM_getValue(APP.stateKey, null));
  }

  function writeState(next) {
    next.revision = (Number(next.revision) || 0) + 1;
    GM_setValue(APP.stateKey, next);
    runtime.state = next;
    render();
  }

  function updateState(mutator) {
    const next = readState();
    mutator(next);
    evaluateUnlocks(next);
    writeState(next);
  }

  function evaluateUnlocks(state) {
    const newlyUnlocked = [];
    for (const achievement of ACHIEVEMENTS) {
      const current = Number(state.metrics[achievement.metric] || 0);
      if (current >= achievement.target && !state.unlocked[achievement.id]) {
        state.unlocked[achievement.id] = new Date().toISOString();
        newlyUnlocked.push(achievement);
      }
    }

    if (newlyUnlocked.length) {
      queueMicrotask(() => newlyUnlocked.forEach(showAchievementToast));
    }
  }

  function incrementMetric(metric, amount = 1, seenBucket = null, seenValue = null) {
    updateState((state) => {
      if (seenBucket && seenValue) {
        const list = state.seen[seenBucket] || (state.seen[seenBucket] = []);
        if (list.includes(seenValue)) return;
        list.push(seenValue);
        if (list.length > 500) list.splice(0, list.length - 500);
      }
      state.metrics[metric] = Math.max(0, Number(state.metrics[metric] || 0) + amount);
    });
  }

  function isHostDisabled() {
    const disabled = GM_getValue(APP.siteDisabledKey, []);
    return Array.isArray(disabled) && disabled.includes(location.hostname);
  }

  function toggleHostDisabled() {
    const disabled = new Set(GM_getValue(APP.siteDisabledKey, []));
    if (disabled.has(location.hostname)) disabled.delete(location.hostname);
    else disabled.add(location.hostname);
    GM_setValue(APP.siteDisabledKey, [...disabled]);
    location.reload();
  }

  function injectUI() {
    if (runtime.host || isHostDisabled()) return;

    const host = document.createElement('div');
    host.id = 'fake-achievement-system-root';
    host.style.cssText = [
      'all: initial',
      'position: fixed',
      'right: 16px',
      'bottom: 16px',
      'z-index: 2147483647',
      'width: auto',
      'height: auto',
      'pointer-events: none',
      'contain: style',
      'overflow: visible',
    ].join(';');

    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        *, *::before, *::after { box-sizing: border-box; }
        button { font: inherit; }
        .fas-shell {
          --fas-bg: #17181d;
          --fas-panel: #22242b;
          --fas-panel-2: #2b2e37;
          --fas-text: #f5f6fa;
          --fas-muted: #b6bac7;
          --fas-line: rgba(255,255,255,.12);
          --fas-accent: #ffd166;
          --fas-good: #74d99f;
          position: relative;
          color: var(--fas-text);
          font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          line-height: 1.35;
          pointer-events: auto;
          text-rendering: optimizeLegibility;
        }
        .fas-badge {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          min-height: 42px;
          padding: 9px 13px;
          border: 1px solid rgba(255,255,255,.18);
          border-radius: 999px;
          background: rgba(23,24,29,.96);
          color: var(--fas-text);
          box-shadow: 0 12px 35px rgba(0,0,0,.35);
          cursor: pointer;
          font-weight: 800;
          letter-spacing: .02em;
          backdrop-filter: blur(12px);
        }
        .fas-badge:hover { transform: translateY(-1px); border-color: rgba(255,209,102,.7); }
        .fas-badge:focus-visible, .fas-icon-button:focus-visible, .fas-action:focus-visible {
          outline: 3px solid rgba(255,209,102,.6);
          outline-offset: 2px;
        }
        .fas-count { color: var(--fas-accent); }
        .fas-panel {
          display: none;
          position: absolute;
          right: 0;
          bottom: 52px;
          width: min(390px, calc(100vw - 24px));
          max-height: min(650px, calc(100vh - 92px));
          overflow: hidden;
          border: 1px solid rgba(255,255,255,.15);
          border-radius: 18px;
          background: rgba(23,24,29,.985);
          box-shadow: 0 24px 70px rgba(0,0,0,.5);
          backdrop-filter: blur(18px);
        }
        .fas-panel.open { display: grid; grid-template-rows: auto minmax(0,1fr) auto; }
        .fas-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 15px 16px 12px;
          border-bottom: 1px solid var(--fas-line);
          background: linear-gradient(135deg, rgba(255,209,102,.12), transparent 55%);
        }
        .fas-kicker { color: var(--fas-accent); font-size: 10px; font-weight: 900; letter-spacing: .16em; }
        .fas-title { margin-top: 2px; font-size: 18px; font-weight: 900; }
        .fas-version { margin-top: 2px; color: var(--fas-muted); font-size: 11px; }
        .fas-icon-button {
          width: 34px;
          height: 34px;
          border: 1px solid var(--fas-line);
          border-radius: 10px;
          background: rgba(255,255,255,.05);
          color: var(--fas-text);
          cursor: pointer;
          font-size: 18px;
        }
        .fas-scroll { overflow: auto; padding: 12px; scrollbar-width: thin; }
        .fas-grid { display: grid; gap: 10px; }
        .fas-card {
          display: grid;
          grid-template-columns: 42px minmax(0,1fr);
          gap: 11px;
          padding: 12px;
          border: 1px solid var(--fas-line);
          border-radius: 14px;
          background: var(--fas-panel);
        }
        .fas-card.unlocked {
          border-color: rgba(116,217,159,.48);
          background: linear-gradient(135deg, rgba(116,217,159,.12), var(--fas-panel) 55%);
        }
        .fas-emoji {
          display: grid;
          place-items: center;
          width: 42px;
          height: 42px;
          border-radius: 12px;
          background: var(--fas-panel-2);
          font-size: 23px;
          filter: grayscale(.7);
        }
        .fas-card.unlocked .fas-emoji { filter: none; }
        .fas-card-title-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
        .fas-card-title { font-size: 14px; font-weight: 900; }
        .fas-card-status { color: var(--fas-muted); font-size: 10px; white-space: nowrap; }
        .fas-card.unlocked .fas-card-status { color: var(--fas-good); font-weight: 900; }
        .fas-description { margin-top: 3px; color: var(--fas-muted); font-size: 11px; }
        .fas-progress {
          height: 6px;
          margin-top: 9px;
          overflow: hidden;
          border-radius: 999px;
          background: rgba(255,255,255,.08);
        }
        .fas-progress > span {
          display: block;
          height: 100%;
          border-radius: inherit;
          background: linear-gradient(90deg, var(--fas-accent), #ff9f68);
        }
        .fas-progress-label { margin-top: 5px; color: var(--fas-muted); font-size: 10px; }
        .fas-reader-note {
          margin: 0 12px 12px;
          padding: 10px 11px;
          border: 1px dashed rgba(255,255,255,.15);
          border-radius: 12px;
          color: var(--fas-muted);
          font-size: 10px;
          background: rgba(255,255,255,.025);
        }
        .fas-footer {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
          padding: 11px 12px 12px;
          border-top: 1px solid var(--fas-line);
        }
        .fas-action {
          min-height: 34px;
          border: 1px solid var(--fas-line);
          border-radius: 10px;
          background: rgba(255,255,255,.05);
          color: var(--fas-text);
          cursor: pointer;
          font-size: 11px;
          font-weight: 800;
        }
        .fas-action:hover { border-color: rgba(255,209,102,.5); background: rgba(255,209,102,.08); }
        .fas-privacy { grid-column: 1 / -1; color: var(--fas-muted); text-align: center; font-size: 9px; }
        .fas-toasts {
          position: absolute;
          right: 0;
          bottom: 52px;
          display: grid;
          gap: 8px;
          width: min(360px, calc(100vw - 24px));
          pointer-events: none;
        }
        .fas-panel.open + .fas-toasts { bottom: min(662px, calc(100vh - 28px)); }
        .fas-toast {
          position: relative;
          overflow: hidden;
          display: grid;
          grid-template-columns: 48px minmax(0,1fr);
          gap: 12px;
          padding: 13px;
          border: 1px solid rgba(255,209,102,.65);
          border-radius: 16px;
          background: rgba(23,24,29,.985);
          color: var(--fas-text);
          box-shadow: 0 18px 55px rgba(0,0,0,.5);
          animation: fas-enter .35s cubic-bezier(.2,.8,.2,1);
        }
        .fas-toast::after {
          content: '';
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          height: 3px;
          background: linear-gradient(90deg, var(--fas-accent), #ff8fab, #74d99f);
          animation: fas-timer 6s linear forwards;
        }
        .fas-toast-icon { display: grid; place-items: center; font-size: 34px; }
        .fas-toast-kicker { color: var(--fas-accent); font-size: 10px; font-weight: 900; letter-spacing: .14em; }
        .fas-toast-title { margin-top: 2px; font-size: 16px; font-weight: 950; }
        .fas-toast-copy { margin-top: 3px; color: var(--fas-muted); font-size: 11px; }
        @keyframes fas-enter { from { opacity: 0; transform: translateY(12px) scale(.97); } }
        @keyframes fas-exit { to { opacity: 0; transform: translateY(8px) scale(.98); } }
        @keyframes fas-timer { from { transform: scaleX(1); transform-origin: left; } to { transform: scaleX(0); transform-origin: left; } }
        @media (max-width: 560px) {
          .fas-panel { right: -4px; width: calc(100vw - 16px); }
          .fas-badge { min-height: 40px; padding: 8px 11px; }
        }
        @media (prefers-reduced-motion: reduce) {
          *, *::before, *::after { animation: none !important; transition: none !important; }
        }
      </style>
      <div class="fas-shell">
        <button class="fas-badge" type="button" aria-label="Open Fake Achievement System" aria-controls="fas-trophy-cabinet" aria-expanded="false">
          <span aria-hidden="true">🏆</span>
          <span>Achievements</span>
          <span class="fas-count">0/6</span>
        </button>
        <section id="fas-trophy-cabinet" class="fas-panel" aria-label="Fake Achievement System trophy cabinet">
          <header class="fas-header">
            <div>
              <div class="fas-kicker">COMPLETELY OFFICIAL</div>
              <div class="fas-title">Trophy Cabinet</div>
              <div class="fas-version">Fake Achievement System v${APP.version}</div>
            </div>
            <button class="fas-icon-button fas-close" type="button" aria-label="Close trophy cabinet">×</button>
          </header>
          <div class="fas-scroll">
            <div class="fas-grid"></div>
          </div>
          <footer class="fas-footer">
            <button class="fas-action fas-mute" type="button"></button>
            <button class="fas-action fas-disable" type="button">Disable here</button>
            <button class="fas-action fas-reset" type="button">Reset progress</button>
            <button class="fas-action fas-export" type="button">Copy stats</button>
            <div class="fas-privacy">Local-only progress. No browsing history is transmitted.</div>
          </footer>
        </section>
        <div class="fas-toasts" aria-live="polite" aria-atomic="false"></div>
      </div>
    `;

    runtime.host = host;
    runtime.shadow = shadow;
    runtime.badge = shadow.querySelector('.fas-badge');
    runtime.panel = shadow.querySelector('.fas-panel');
    runtime.toastLayer = shadow.querySelector('.fas-toasts');

    runtime.badge.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const isOpen = Boolean(runtime.state?.settings?.cabinetOpen);
      setCabinetOpen(!isOpen);
    });
    shadow.querySelector('.fas-close').addEventListener('click', () => setCabinetOpen(false));
    shadow.querySelector('.fas-mute').addEventListener('click', toggleMute);
    shadow.querySelector('.fas-disable').addEventListener('click', toggleHostDisabled);
    shadow.querySelector('.fas-reset').addEventListener('click', resetProgress);
    shadow.querySelector('.fas-export').addEventListener('click', copyStats);

    (document.documentElement || document.body).appendChild(host);
    render();
  }

  function setCabinetOpen(open) {
    updateState((state) => { state.settings.cabinetOpen = Boolean(open); });
  }

  function toggleMute() {
    updateState((state) => { state.settings.muted = !state.settings.muted; });
  }

  function resetProgress() {
    if (!confirm('Reset every fake achievement and all progress?')) return;
    const settings = { ...runtime.state.settings, cabinetOpen: true };
    const fresh = clone(DEFAULT_STATE);
    fresh.settings = settings;
    writeState(fresh);
  }

  async function copyStats() {
    const lines = [
      `${APP.name} v${APP.version}`,
      ...ACHIEVEMENTS.map((a) => {
        const value = Math.min(runtime.state.metrics[a.metric] || 0, a.target);
        return `${runtime.state.unlocked[a.id] ? '✓' : '○'} ${a.title}: ${value}/${a.target}`;
      }),
    ];
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showMiniToast('📋', 'Stats copied', 'Your deeply serious browsing résumé is on the clipboard.');
    } catch {
      prompt('Copy your achievement stats:', text);
    }
  }

  function render() {
    if (!runtime.shadow || !runtime.state) return;
    const unlockedCount = ACHIEVEMENTS.filter((a) => runtime.state.unlocked[a.id]).length;
    runtime.shadow.querySelector('.fas-count').textContent = `${unlockedCount}/${ACHIEVEMENTS.length}`;
    runtime.panel.classList.toggle('open', Boolean(runtime.state.settings.cabinetOpen));
    runtime.badge.setAttribute('aria-expanded', String(Boolean(runtime.state.settings.cabinetOpen)));
    runtime.shadow.querySelector('.fas-mute').textContent = runtime.state.settings.muted ? 'Celebrations: quiet' : 'Celebrations: sound';

    const grid = runtime.shadow.querySelector('.fas-grid');
    grid.innerHTML = ACHIEVEMENTS.map((a) => {
      const current = Number(runtime.state.metrics[a.metric] || 0);
      const capped = Math.min(current, a.target);
      const percent = Math.max(0, Math.min(100, (capped / a.target) * 100));
      const unlockedAt = runtime.state.unlocked[a.id];
      const status = unlockedAt ? `Unlocked ${formatDate(unlockedAt)}` : 'Locked';
      return `
        <article class="fas-card ${unlockedAt ? 'unlocked' : ''}">
          <div class="fas-emoji" aria-hidden="true">${a.icon}</div>
          <div>
            <div class="fas-card-title-row">
              <div class="fas-card-title">${escapeHTML(a.title)}</div>
              <div class="fas-card-status">${escapeHTML(status)}</div>
            </div>
            <div class="fas-description">${escapeHTML(a.description)}</div>
            <div class="fas-progress" aria-label="${capped} of ${a.target}"><span style="width:${percent}%"></span></div>
            <div class="fas-progress-label">${capped.toLocaleString()} / ${a.target.toLocaleString()}</div>
          </div>
        </article>
      `;
    }).join('');

    if (runtime.progressContext.articleEligible && !runtime.state.unlocked['actual-reader']) {
      const note = document.createElement('div');
      note.className = 'fas-reader-note';
      note.textContent = `Reader watch: ${runtime.progressContext.articleWords.toLocaleString()} words detected, ${Math.round(runtime.progressContext.articleProgress * 100)}% reached.`;
      grid.appendChild(note);
    }
  }

  function formatDate(iso) {
    try {
      return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(iso));
    } catch {
      return '';
    }
  }

  function escapeHTML(value) {
    return String(value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function showAchievementToast(achievement) {
    if (!runtime.toastLayer) return;
    showMiniToast(achievement.icon, `Achievement unlocked: ${achievement.title}`, achievement.description, true);
    if (!runtime.state.settings.muted) playCelebrationTone();
  }

  function showMiniToast(icon, title, copy, celebrate = false) {
    if (!runtime.toastLayer) return;
    const toast = document.createElement('div');
    toast.className = 'fas-toast';
    toast.innerHTML = `
      <div class="fas-toast-icon" aria-hidden="true">${icon}</div>
      <div>
        <div class="fas-toast-kicker">${celebrate ? 'ACHIEVEMENT UNLOCKED' : 'FIELD NOTE'}</div>
        <div class="fas-toast-title">${escapeHTML(title)}</div>
        <div class="fas-toast-copy">${escapeHTML(copy)}</div>
      </div>
    `;
    runtime.toastLayer.appendChild(toast);
    window.setTimeout(() => {
      toast.style.animation = 'fas-exit .25s ease forwards';
      window.setTimeout(() => toast.remove(), 260);
    }, 6000);
  }

  function playCelebrationTone() {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      const ctx = new AudioContext();
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((frequency, index) => {
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        oscillator.type = 'triangle';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + index * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.09, ctx.currentTime + index * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + index * 0.11 + 0.18);
        oscillator.connect(gain).connect(ctx.destination);
        oscillator.start(ctx.currentTime + index * 0.11);
        oscillator.stop(ctx.currentTime + index * 0.11 + 0.2);
      });
      window.setTimeout(() => ctx.close(), 800);
    } catch {
      // Browsers may block audio until a user gesture. Silence is acceptable.
    }
  }

  function canonicalPageKey() {
    const url = new URL(location.href);
    url.hash = '';
    return url.toString().slice(0, 1200);
  }

  function detectPrimarySource() {
    const url = new URL(location.href);
    const href = url.href.toLowerCase();
    const host = url.hostname.toLowerCase();
    const path = url.pathname.toLowerCase();

    const explicitPatterns = [
      /\.pdf(?:$|[?#])/,
      /\.docx?(?:$|[?#])/,
      /\.txt(?:$|[?#])/,
      /\.xml(?:$|[?#])/,
      /doi\.org\//,
      /arxiv\.org\/(abs|pdf)\//,
      /pubmed\.ncbi\.nlm\.nih\.gov\//,
      /ncbi\.nlm\.nih\.gov\/pmc\/articles\//,
      /patents\.google\.com\/patent\//,
      /uspto\.gov\//,
      /govinfo\.gov\//,
      /federalregister\.gov\/documents\//,
      /sec\.gov\/archives\/edgar\//,
      /congress\.gov\/(bill|committee-report|congressional-record)\//,
      /supremecourt\.gov\/opinions\//,
      /courtlistener\.com\/opinion\//,
      /archives\.gov\//,
      /loc\.gov\/resource\//,
    ];

    const hasCitationMeta = Boolean(document.querySelector(
      'meta[name="citation_pdf_url"], meta[name="citation_doi"], meta[name="dc.identifier"], meta[property="bibo:doi"]'
    ));
    const scholarlySchema = [...document.querySelectorAll('script[type="application/ld+json"]')]
      .slice(0, 20)
      .some((script) => /"@type"\s*:\s*"(?:ScholarlyArticle|Report|Legislation|Patent|Thesis)"/i.test(script.textContent || ''));

    const likelyDocument = explicitPatterns.some((pattern) => pattern.test(href)) || hasCitationMeta || scholarlySchema;
    const obviousSearchOrSummary = /wikipedia\.org$/.test(host) || /\/search\/?$/.test(path);

    if (likelyDocument && !obviousSearchOrSummary) {
      incrementMetric('primarySources', 1, 'primarySources', canonicalPageKey());
    }
  }

  function detectPageTwo() {
    const url = new URL(location.href);
    const host = url.hostname.toLowerCase();
    const p = url.searchParams;
    let pageTwo = false;

    if (/google\./.test(host)) pageTwo = Number(p.get('start') || 0) >= 10;
    else if (/bing\.com$/.test(host)) pageTwo = Number(p.get('first') || 0) >= 11;
    else if (/duckduckgo\.com$/.test(host)) pageTwo = Number(p.get('s') || p.get('dc') || 0) >= 20;
    else if (/search\.yahoo\.com$/.test(host)) pageTwo = Number(p.get('b') || 0) >= 11;
    else if (/search\.brave\.com$/.test(host)) pageTwo = Number(p.get('offset') || 0) >= 1;
    else if (/ecosia\.org$/.test(host)) pageTwo = Number(p.get('p') || 0) >= 1;
    else if (/startpage\.com$/.test(host)) pageTwo = Number(p.get('page') || 1) >= 2;

    if (!pageTwo) {
      const genericPage = Number(p.get('page') || p.get('p') || 0);
      const looksLikeSearch = /search|results|query/i.test(url.pathname) || p.has('q') || p.has('query') || p.has('search');
      pageTwo = looksLikeSearch && genericPage >= 2;
    }

    if (!pageTwo && /\/(?:page|p)\/2(?:\/|$)/i.test(url.pathname)) pageTwo = true;

    if (pageTwo) incrementMetric('pageTwoVisits', 1, 'pageTwoVisits', canonicalPageKey());
  }

  function detectOldWeb() {
    const domain = location.hostname.toLowerCase();
    if (!domain || runtime.state.seen.oldWebDomains.includes(domain)) return;

    const html = document.documentElement;
    const text = (document.body?.innerText || '').slice(0, 120000);
    const sourceHead = (document.doctype?.publicId || '') + ' ' + (document.doctype?.systemId || '');
    let score = 0;
    let explicitYear = null;

    const dateCandidates = [];
    document.querySelectorAll('meta[content], time[datetime]').forEach((el) => {
      const name = (el.getAttribute('name') || el.getAttribute('property') || '').toLowerCase();
      if (/date|publish|created|modified|copyright/.test(name) || el.tagName === 'TIME') {
        dateCandidates.push(el.getAttribute('content') || el.getAttribute('datetime') || '');
      }
    });
    dateCandidates.push(document.lastModified || '');

    for (const candidate of dateCandidates) {
      const match = String(candidate).match(/\b(19\d{2}|200[0-4])\b/);
      if (match) {
        explicitYear = Number(match[1]);
        break;
      }
    }

    const copyrightMatch = text.match(/(?:©|copyright(?:\s*\(c\))?)\s*(?:19\d{2}\s*[-–]\s*)?(19\d{2}|200[0-4])\b/i);
    if (!explicitYear && copyrightMatch) explicitYear = Number(copyrightMatch[1]);

    if (explicitYear && explicitYear <= 2004) score += 5;
    if (/HTML 4\.0|HTML 4\.01|XHTML 1\.0 Transitional/i.test(sourceHead)) score += 1;
    if (html.querySelector('marquee, blink, frameset, frame, center, font')) score += 2;
    if (html.querySelector('[bgcolor], [text], [link], [vlink], [alink]')) score += 1;
    if (html.querySelectorAll('table').length >= 5 && html.querySelectorAll('main, article, section').length === 0) score += 1;
    if (/best viewed (?:in|with)|800\s*[x×]\s*600|netscape navigator|internet explorer [3-6]|under construction|visitor counter|sign my guestbook/i.test(text)) score += 3;
    if (document.querySelector('meta[name="GENERATOR" i][content*="FrontPage" i], meta[name="GENERATOR" i][content*="Dreamweaver 4" i], meta[name="GENERATOR" i][content*="Dreamweaver 3" i]')) score += 3;
    if (document.querySelectorAll('img[src$=".gif" i]').length >= 8) score += 1;

    if (score >= 5) {
      incrementMetric('oldWebFinds', 1, 'oldWebDomains', domain);
    }
  }

  function promptContainerFor(target) {
    if (!(target instanceof Element)) return null;
    const closeWords = /^(?:×|✕|✖|x|close|dismiss|no thanks|not now|maybe later)$/i;
    const aria = [target.getAttribute('aria-label'), target.getAttribute('title'), target.textContent]
      .filter(Boolean)
      .join(' ')
      .trim();
    const classHint = `${target.id} ${target.className}`;
    if (!closeWords.test(aria) && !/close|dismiss|modal-close|popup-close/i.test(classHint)) return null;

    const candidates = [];
    let node = target;
    for (let depth = 0; depth < 8 && node; depth += 1, node = node.parentElement) {
      candidates.push(node);
      if (node.matches?.('dialog, [role="dialog"], [aria-modal="true"]')) break;
    }

    return candidates.find((candidate) => {
      const content = (candidate.innerText || candidate.textContent || '').slice(0, 4000);
      const newsletterLanguage = /newsletter|subscribe|sign\s*up|join\s+(?:our|the)\s+(?:mailing\s+)?list|get\s+(?:updates|emails)|delivered\s+to\s+your\s+inbox|email\s+updates/i.test(content);
      if (!newsletterLanguage) return false;

      const style = getComputedStyle(candidate);
      const rect = candidate.getBoundingClientRect();
      const visible = style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 80 && rect.height > 40;
      const modalish = candidate.matches('dialog, [role="dialog"], [aria-modal="true"]') || ['fixed', 'absolute'].includes(style.position);
      return visible && modalish;
    }) || null;
  }

  function installPopupExorcist() {
    const counted = new WeakSet();

    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target.closest('button, [role="button"], a, input[type="button"], input[type="submit"]') : null;
      const container = promptContainerFor(target);
      if (!container || counted.has(container)) return;
      counted.add(container);
      incrementMetric('popupClosures', 1);
    }, true);

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const dialogs = [...document.querySelectorAll('dialog[open], [role="dialog"], [aria-modal="true"]')]
        .filter((el) => /newsletter|subscribe|sign\s*up|mailing list|email updates/i.test((el.innerText || '').slice(0, 4000)));
      const candidate = dialogs.at(-1);
      if (!candidate || counted.has(candidate)) return;
      const wasVisible = candidate.getBoundingClientRect().width > 80;
      if (!wasVisible) return;
      window.setTimeout(() => {
        const style = getComputedStyle(candidate);
        const nowHidden = !candidate.isConnected || style.display === 'none' || style.visibility === 'hidden' || candidate.getBoundingClientRect().width < 20;
        if (nowHidden) {
          counted.add(candidate);
          incrementMetric('popupClosures', 1);
        }
      }, 450);
    }, true);
  }

  function findArticleCandidate() {
    const candidates = [...document.querySelectorAll('article, main, [role="main"], .post, .article, .entry-content, .post-content')]
      .filter((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width >= 260;
      });

    if (!candidates.length && document.body) candidates.push(document.body);

    return candidates
      .map((el) => {
        const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
        const words = text ? text.split(/\s+/).length : 0;
        const links = el.querySelectorAll('a').length;
        const paragraphs = el.querySelectorAll('p').length;
        const score = words + paragraphs * 30 - links * 2;
        return { el, words, score };
      })
      .filter((item) => item.words >= APP.minimumArticleWords)
      .sort((a, b) => b.score - a.score)[0] || null;
  }

  function installActualReader() {
    let candidate = null;
    let activeSeconds = 0;
    let scrollEvents = 0;
    let completed = false;
    let lastScrollY = window.scrollY;

    const evaluateCandidate = () => {
      if (completed) return;
      const next = findArticleCandidate();
      if (next) candidate = next;
      runtime.progressContext.articleEligible = Boolean(candidate);
      runtime.progressContext.articleWords = candidate?.words || 0;
      render();
    };

    const calculateProgress = () => {
      if (!candidate || completed) return;
      const rect = candidate.el.getBoundingClientRect();
      const articleTop = rect.top + window.scrollY;
      const articleBottom = articleTop + Math.max(rect.height, candidate.el.scrollHeight);
      const viewportBottom = window.scrollY + window.innerHeight;
      const span = Math.max(1, articleBottom - articleTop);
      const progress = Math.max(0, Math.min(1, (viewportBottom - articleTop) / span));
      runtime.progressContext.articleProgress = progress;

      const nearEnd = viewportBottom >= articleBottom - Math.min(180, window.innerHeight * 0.15);
      if (nearEnd && activeSeconds >= APP.minimumReaderSeconds && scrollEvents >= 3) {
        completed = true;
        incrementMetric('articleCompletions', 1, 'articleCompletions', canonicalPageKey());
      } else {
        render();
      }
    };

    window.addEventListener('scroll', () => {
      if (Math.abs(window.scrollY - lastScrollY) > 40) {
        scrollEvents += 1;
        lastScrollY = window.scrollY;
      }
      calculateProgress();
    }, { passive: true });

    window.setInterval(() => {
      if (!document.hidden && document.hasFocus()) activeSeconds += 1;
      if (activeSeconds % 5 === 0) calculateProgress();
    }, 1000);

    window.setTimeout(evaluateCandidate, 1200);
    window.setTimeout(evaluateCandidate, 5000);
    window.setTimeout(evaluateCandidate, 12000);
  }

  function gmGetTab() {
    return new Promise((resolve) => GM_getTab((tab) => resolve(tab || {})));
  }

  function gmSaveTab(tab) {
    return new Promise((resolve) => GM_saveTab(tab, resolve));
  }

  function gmGetTabs() {
    return new Promise((resolve) => GM_getTabs((tabs) => resolve(tabs || {})));
  }

  async function initializeTabIdentity() {
    try {
      const tab = await gmGetTab();
      runtime.instanceId = tab.fasInstanceId || `${Date.now().toString(36)}-${cryptoRandom()}`;
      await gmSaveTab({
        ...tab,
        fasInstanceId: runtime.instanceId,
        fasInstalled: true,
        fasLastSeen: Date.now(),
        fasVersion: APP.version,
      });
    } catch {
      runtime.instanceId = `${Date.now().toString(36)}-${cryptoRandom()}`;
    }
  }

  function cryptoRandom() {
    try {
      const bytes = new Uint32Array(2);
      crypto.getRandomValues(bytes);
      return [...bytes].map((n) => n.toString(36)).join('');
    } catch {
      return Math.random().toString(36).slice(2);
    }
  }

  async function pollTabClosures() {
    if (!runtime.instanceId) return;
    try {
      const current = await gmGetTab();
      await gmSaveTab({
        ...current,
        fasInstanceId: runtime.instanceId,
        fasInstalled: true,
        fasLastSeen: Date.now(),
        fasVersion: APP.version,
      });

      const tabs = await gmGetTabs();
      const active = Object.values(tabs)
        .filter((tab) => tab && tab.fasInstalled && tab.fasInstanceId)
        .map((tab) => String(tab.fasInstanceId))
        .sort();

      if (!active.length || active[0] !== runtime.instanceId) return;

      const now = Date.now();
      const snapshot = GM_getValue(APP.tabSnapshotKey, null);
      if (!snapshot || !Number.isFinite(snapshot.count) || now - Number(snapshot.updatedAt || 0) > 120000) {
        GM_setValue(APP.tabSnapshotKey, { count: active.length, updatedAt: now, leader: runtime.instanceId });
        return;
      }

      if (active.length < snapshot.count) {
        incrementMetric('closedTabs', snapshot.count - active.length);
      }

      GM_setValue(APP.tabSnapshotKey, { count: active.length, updatedAt: now, leader: runtime.instanceId });
    } catch {
      // Older userscript managers may not support tab APIs. The rest of the system remains functional.
    }
  }

  function installTabShepherd() {
    initializeTabIdentity().then(() => {
      pollTabClosures();
      window.setInterval(pollTabClosures, 3500);
    });
  }

  function installMenuCommands() {
    GM_registerMenuCommand('Open trophy cabinet', () => {
      injectUI();
      setCabinetOpen(true);
    });
    GM_registerMenuCommand('Toggle sound', toggleMute);
    GM_registerMenuCommand(`Disable on ${location.hostname}`, toggleHostDisabled);
    GM_registerMenuCommand('Reset all achievement progress', resetProgress);
  }

  function runPageDetectors() {
    detectPageTwo();
    installPopupExorcist();
    installActualReader();

    const afterDOMReady = () => {
      detectPrimarySource();
      detectOldWeb();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', afterDOMReady, { once: true });
    } else {
      afterDOMReady();
    }

    window.addEventListener('load', () => {
      window.setTimeout(detectPrimarySource, 500);
      window.setTimeout(detectOldWeb, 1200);
    }, { once: true });
  }

  function installKeyboardShortcut() {
    document.addEventListener('keydown', (event) => {
      if (event.ctrlKey && event.shiftKey && event.code === 'KeyY') {
        event.preventDefault();
        injectUI();
        setCabinetOpen(!runtime.state.settings.cabinetOpen);
      }
    }, true);
  }

  function boot() {
    runtime.state = readState();
    evaluateUnlocks(runtime.state);

    installMenuCommands();
    installTabShepherd();
    installKeyboardShortcut();
    runPageDetectors();

    if (!isHostDisabled()) {
      const mount = () => injectUI();
      if (document.documentElement) mount();
      else document.addEventListener('DOMContentLoaded', mount, { once: true });
    }

    GM_addValueChangeListener(APP.stateKey, (_key, _oldValue, newValue, remote) => {
      if (!remote) return;
      runtime.state = normalizeState(newValue);
      render();
    });
  }

  boot();
})();
