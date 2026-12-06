/* main.js – ניווט, נגישות, עוגיות, טפסים, מפה. ללא ספריות חיצוניות. */
(() => {
  'use strict';
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const html = document.documentElement;
  const isEn = html.lang === 'en';
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
  };

  /* ---------- Sticky header shadow ---------- */
  const header = $('.site-header');
  const onScroll = () => header && header.classList.toggle('is-scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- Mobile navigation ---------- */
  const toggle = $('.nav-toggle');
  const nav = $('#site-nav');
  const setNav = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('is-open', open);
    document.body.classList.toggle('nav-open', open);
    if (open) { const first = $('a, button', nav); first && first.focus(); }
  };
  if (toggle && nav) {
    toggle.addEventListener('click', () => setNav(toggle.getAttribute('aria-expanded') !== 'true'));
    nav.addEventListener('click', (e) => { if (e.target.closest('a')) setNav(false); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && nav.classList.contains('is-open')) { setNav(false); toggle.focus(); }
    });
    window.matchMedia('(min-width: 1081px)').addEventListener('change', (m) => m.matches && setNav(false));
  }

  /* ---------- Submenus (click + keyboard) ---------- */
  $$('.nav__subtoggle').forEach((btn) => {
    const item = btn.closest('.nav__item--has-sub');
    const close = () => { item.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', () => {
      const open = !item.classList.contains('is-open');
      item.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', String(open));
    });
    item.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); btn.focus(); } });
    item.addEventListener('focusout', (e) => { if (!item.contains(e.relatedTarget) && window.innerWidth > 1080) close(); });
    document.addEventListener('click', (e) => { if (!item.contains(e.target) && window.innerWidth > 1080) close(); });
  });

  /* ---------- Hero slideshow pause (WCAG 2.2.2) ---------- */
  $$('[data-hero-pause]').forEach((b) => b.addEventListener('click', () => {
    const paused = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', String(paused));
    b.closest('.hero').classList.toggle('is-paused', paused);
  }));

  /* ---------- Reveal on scroll ---------- */
  const reveals = $$('.reveal');
  if ('IntersectionObserver' in window && !html.classList.contains('a11y-motion')) {
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (!en.isIntersecting) return;
      const el = en.target;
      el.classList.add('is-visible'); io.unobserve(el);
      // v4: drop the stagger delay once revealed, so hover/focus respond immediately
      setTimeout(() => el.classList.add('is-settled'), 1000);
    }), { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    reveals.forEach((el) => io.observe(el));
  } else reveals.forEach((el) => el.classList.add('is-visible'));

  /* ---------- Accessibility panel ---------- */
  const aBtn = $('.a11y-toggle');
  const aPanel = $('#a11y-panel');
  const prefs = store.get('a11y', {});
  const applyA11y = () => {
    ['contrast', 'links', 'font', 'motion', 'spacing'].forEach((k) => {
      html.classList.toggle(`a11y-${k}`, !!prefs[k]);
      const b = $(`[data-a11y="${k}"]`);
      b && b.setAttribute('aria-pressed', String(!!prefs[k]));
    });
    html.style.fontSize = prefs.scale && prefs.scale !== 100 ? `${prefs.scale}%` : '';
    if (prefs.motion) reveals.forEach((el) => el.classList.add('is-visible'));
    store.set('a11y', prefs);
  };
  const setPanel = (open) => {
    aPanel.hidden = !open;
    aBtn.setAttribute('aria-expanded', String(open));
    if (open) $('button', aPanel).focus();
  };
  if (aBtn && aPanel) {
    aBtn.addEventListener('click', () => setPanel(aPanel.hidden));
    $('[data-a11y-close]', aPanel).addEventListener('click', () => { setPanel(false); aBtn.focus(); });
    aPanel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { setPanel(false); aBtn.focus(); } });
    $$('[data-a11y]', aPanel).forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.a11y;
      const scale = prefs.scale || 100;
      if (k === 'bigger') prefs.scale = Math.min(scale + 10, 150);
      else if (k === 'smaller') prefs.scale = Math.max(scale - 10, 90);
      else if (k === 'reset') Object.keys(prefs).forEach((p) => delete prefs[p]);
      else prefs[k] = !prefs[k];
      applyA11y();
    }));
    applyA11y();
  }

  /* ---------- Cookie consent (Amendment 13 / GDPR) ---------- */
  const GA = document.body.dataset.ga;
  const banner = $('.cookie');
  const CONSENT_VERSION = 1;
  const loadAnalytics = () => {
    if (!GA || window.__gaLoaded) return;
    window.__gaLoaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', GA, { anonymize_ip: true });
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA)}`;
    document.head.appendChild(s);
  };
  const saveConsent = (stats) => {
    store.set('consent', { v: CONSENT_VERSION, stats, ts: new Date().toISOString() });
    banner.hidden = true;
    if (stats) loadAnalytics();
    else if (window.__gaLoaded) {
      // withdrawal: remove GA cookies set on this domain
      document.cookie.split(';').map((c) => c.split('=')[0].trim()).filter((n) => /^_ga/.test(n))
        .forEach((n) => { document.cookie = `${n}=; Max-Age=0; path=/; domain=${location.hostname.replace(/^www\./, '.')}`; });
    }
  };
  const consent = store.get('consent', null);
  const showBanner = (withPrefs) => {
    if (!banner) return;
    banner.hidden = false;
    const prefsBox = $('#cookie-prefs', banner);
    const stats = $('#consent-stats', banner);
    stats.checked = !!(store.get('consent', {}) || {}).stats;
    prefsBox.hidden = !withPrefs;
    $('[data-consent="save"]', banner).hidden = !withPrefs;
    $('[data-consent="settings"]', banner).setAttribute('aria-expanded', String(!!withPrefs));
    $('[data-consent="all"]', banner).focus({ preventScroll: true });
  };
  if (banner) {
    banner.addEventListener('click', (e) => {
      const b = e.target.closest('[data-consent]');
      if (!b) return;
      const a = b.dataset.consent;
      if (a === 'all') saveConsent(true);
      else if (a === 'none') saveConsent(false);
      else if (a === 'save') saveConsent($('#consent-stats', banner).checked);
      else if (a === 'settings') showBanner(true);
    });
    $$('[data-cookie-settings]').forEach((b) => b.addEventListener('click', () => showBanner(true)));
    if (consent && consent.v === CONSENT_VERSION) { if (consent.stats) loadAnalytics(); }
    else if (document.body.dataset.banner === '1') setTimeout(() => { banner.hidden = false; }, 600);
  }

  /* ---------- Map facade: load Google Maps only on click ---------- */
  $$('[data-map-src]').forEach((wrap) => {
    const btn = $('button', wrap);
    btn && btn.addEventListener('click', () => {
      const f = document.createElement('iframe');
      f.src = wrap.dataset.mapSrc;
      f.title = isEn ? 'Office location map' : 'מפת מיקום המשרד';
      f.loading = 'lazy';
      f.referrerPolicy = 'no-referrer-when-downgrade';
      wrap.appendChild(f);
      btn.closest('.map-facade__overlay').remove();
    });
  });

  /* ---------- Forms: accessible validation ---------- */
  const M = isEn ? {
    required: 'This field is required.', email: 'Please enter a valid email address.',
    phone: 'Please enter a valid phone number.', consent: 'Please confirm you have read the privacy notice.',
    summary: 'Please correct the highlighted fields.', sending: 'Sending…',
  } : {
    required: 'שדה חובה.', email: 'נא להזין כתובת דוא״ל תקינה.',
    phone: 'נא להזין מספר טלפון תקין (לפחות 9 ספרות).', consent: 'יש לאשר את קריאת הודעת הפרטיות.',
    summary: 'נא לתקן את השדות המסומנים.', sending: 'שולח…',
  };
  const validate = (el) => {
    let msg = '';
    const v = (el.value || '').trim();
    if (el.type === 'checkbox') { if (el.required && !el.checked) msg = el.dataset.msg === 'consent' ? M.consent : M.required; }
    else if (el.required && !v) msg = M.required;
    else if (v && el.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) msg = M.email;
    else if (v && el.type === 'tel' && v.replace(/\D/g, '').length < 9) msg = M.phone;
    const err = document.getElementById(`${el.id}-error`);
    el.setAttribute('aria-invalid', msg ? 'true' : 'false');
    if (err) err.textContent = msg;
    return !msg;
  };
  $$('form[data-validate]').forEach((form) => {
    const fields = $$('input:not([type=hidden]):not(.hp input), select, textarea', form).filter((f) => f.id);
    fields.forEach((f) => f.addEventListener(f.type === 'checkbox' ? 'change' : 'blur', () => {
      if (f.getAttribute('aria-invalid') !== null || f.value) validate(f);
    }));
    form.addEventListener('submit', (e) => {
      const bad = fields.filter((f) => !validate(f));
      const status = $('.form-status', form);
      if (bad.length) {
        e.preventDefault();
        status.className = 'form-status form-status--error';
        status.textContent = M.summary;
        bad[0].focus();
        return;
      }
      status.textContent = '';
      // גרסת הדגמה (GitHub Pages): לא שולחים נתונים לשום מקום – רק מציגים את דף התודה
      if (document.body.dataset.demo === '1') { e.preventDefault(); window.location.href = form.getAttribute('action'); return; }
      const btn = $('button[type=submit]', form);
      if (btn) { btn.disabled = true; btn.textContent = M.sending; }
    });
  });

  /* ---------- Contact form: preselect topic via #area=<key> (hash, not query string) ---------- */
  const applyArea = (scroll) => {
    const m = location.hash.match(/(?:^#|&)area=([\w-]+)/);
    const sel = $('#f-area');
    const def = $('[data-default-area]');
    const key = m ? m[1] : (!scroll && def ? def.dataset.defaultArea : null);
    if (!key || !sel) return;
    const opt = $(`option[data-key="${key}"]`, sel);
    if (!opt) return;
    opt.selected = true;
    if (scroll && m) {
      const card = $('#contact-form');
      if (card) card.scrollIntoView({ behavior: document.documentElement.classList.contains('a11y-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      const first = $('#f-name');
      if (first) first.focus({ preventScroll: true });
    }
  };
  applyArea(false);
  window.addEventListener('hashchange', () => applyArea(true));

  /* ---------- Print buttons (situation checklists) ---------- */
  $$('[data-print]').forEach((b) => b.addEventListener('click', () => window.print()));

  /* ---------- Current year fallbacks ---------- */
  $$('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });
})();
