// build.mjs — מחולל אתר סטטי ללא תלויות.  הרצה:  node build.mjs
// קורא את site.config.json ואת src/pages/**.html ומייצר את dist/ המוכן להעלאה.
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, statSync, copyFileSync, existsSync } from 'node:fs';
import { join, dirname, relative, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, 'src');
const DIST = join(ROOT, 'dist');
const cfg = JSON.parse(readFileSync(join(ROOT, 'site.config.json'), 'utf8'));
const O = cfg.office, E = cfg.officeEn;
// v4.2: טווח שעות (08:30–18:00) בתוך טקסט עברי מתהפך בתצוגה ל-18:00–08:30 – בידוד כיווני (LRI…PDI) שומר על הסדר הנכון
O.hours = O.hours.replace(/(\d{1,2}:\d{2}\s*[–-]\s*\d{1,2}:\d{2})/g, '\u2066$1\u2069');
const SITE = cfg.siteUrl.replace(/\/$/, '');
// BASE_PATH: נתיב בסיס לאירוח בתת-תיקייה (למשל GitHub Pages: /repo-name). DEMO=1: גרסת הדגמה – noindex ובלי שליחת טפסים.
const BASE = (process.env.BASE_PATH || '').replace(/\/$/, '');
const DEMO = process.env.DEMO === '1';
const withBase = (h) => !BASE ? h : h
  .replace(/(\s(?:href|src|action|srcset|imagesrcset)=")\/(?!\/)/g, `$1${BASE}/`)
  .replace(/(,\s*)\/assets\//g, `$1${BASE}/assets/`);

/* ---------- utilities ---------- */
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const ensureDir = (p) => mkdirSync(dirname(p), { recursive: true });
const write = (p, s) => { ensureDir(p); writeFileSync(p, s); };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hash = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 10);
const fmtDate = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };
const flatten = (obj, pre = '') => Object.entries(obj).reduce((acc, [k, v]) => {
  if (v && typeof v === 'object') Object.assign(acc, flatten(v, `${pre}${k}.`));
  else acc[`${pre}${k}`] = v;
  return acc;
}, {});

const tokens = flatten({
  office: O, officeEn: E, social: cfg.social, siteUrl: SITE,
  year: new Date().getFullYear(), updated: fmtDate(cfg.updated),
  waLink: `https://wa.me/${O.whatsapp}?text=${encodeURIComponent(O.whatsappText)}`,
  waLinkEn: `https://wa.me/${O.whatsapp}?text=${encodeURIComponent('Hello, I would like to schedule a consultation')}`,
  // v4.2: ממשק המפות בשפת הדף (hl=iw עברית, hl=en אנגלית). החיפוש תמיד לפי הכתובת בעברית – כך גוגל מאתר אותה בדיוק
  mapsLink: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${O.street}, ${O.city}`)}&hl=iw`,
  mapsLinkEn: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${O.street}, ${O.city}`)}&hl=en`,
});
const missing = new Set();
const fill = (s) => s.replace(/\{\{([\w.]+)\}\}/g, (m, k) => {
  if (k in tokens) return k.startsWith('waLink') || k.startsWith('mapsLink') ? esc(tokens[k]) : esc(tokens[k]);
  missing.add(k); return m;
});

/* ---------- WebP dimensions (for width/height → no layout shift) ---------- */
function webpSize(file) {
  const b = readFileSync(file);
  const type = b.toString('ascii', 12, 16);
  if (type === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (type === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (type === 'VP8L') { const n = b.readUInt32LE(21); return { w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff) }; }
  return { w: 1600, h: 1067 };
}

/* {% img name | alt | class | eager | sizes %}  →  responsive <img> */
function imgShortcode(html) {
  return html.replace(/\{%\s*img\s+([^|%]+?)\s*\|([^|%]*)(?:\|([^|%]*))?(?:\|([^|%]*))?(?:\|([^%]*))?%\}/g,
    (m, name, alt, cls = '', eager = '', sizes = '') => {
      const small = join(SRC, 'assets/img', `${name}-800.webp`);
      const big = join(SRC, 'assets/img', `${name}-1600.webp`);
      if (!existsSync(small)) throw new Error(`image not found: ${name}`);
      const { w, h } = webpSize(small);
      const isEager = eager.trim() === 'eager';
      const srcset = existsSync(big)
        ? ` srcset="/assets/img/${name}-800.webp 800w, /assets/img/${name}-1600.webp ${webpSize(big).w}w" sizes="${(sizes.trim() || '(max-width: 900px) 100vw, 50vw')}"` : '';
      return `<img src="/assets/img/${name}-800.webp"${srcset} width="${w}" height="${h}" alt="${esc(alt.trim())}"${cls.trim() ? ` class="${cls.trim()}"` : ''} ${isEager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
    });
}

/* ---------- assets (hashed css/js) ---------- */
rmSync(DIST, { recursive: true, force: true });
const assetMap = {};
for (const f of walk(join(SRC, 'assets'))) {
  const rel = relative(join(SRC, 'assets'), f).replace(/\\/g, '/');
  const buf = readFileSync(f);
  let outRel = rel;
  if (/\.(css|js)$/.test(rel) && !rel.endsWith('prefs.js')) {
    const ext = extname(rel);
    outRel = rel.replace(ext, `.${hash(buf)}${ext}`);
  }
  assetMap[rel] = `/assets/${outRel}`;
  write(join(DIST, 'assets', outRel), buf);
}
// prefs.js keeps a stable name but gets a version query
assetMap['js/prefs.js'] = `/assets/js/prefs.js?v=${hash(readFileSync(join(SRC, 'assets/js/prefs.js')))}`;

/* static root files */
for (const f of walk(join(SRC, 'static'))) {
  const rel = relative(join(SRC, 'static'), f);
  let s = fill(readFileSync(f, 'utf8'));
  if (rel.endsWith('.webmanifest')) s = s.replace(/"\/(?!\/)/g, `"${BASE}/`);
  write(join(DIST, rel), s);
}

/* ---------- navigation ---------- */
const NAV_HE = [
  { href: '/', label: 'ראשי' },
  { label: 'לפרטיים', id: 'private', children: [
      { href: '/private/', label: 'כל הנושאים לפרטיים ולמשפחות', desc: 'בחרו את המצב שלכם' },
      { href: '/situations/buying-apartment/', label: 'קונים דירה', desc: 'מה בודקים לפני שחותמים' },
      { href: '/situations/getting-married/', label: 'מתחתנים או עוברים לגור יחד', desc: 'הסכם ממון או הסכם חיים משותפים' },
      { href: '/situations/parent-lpa/', label: 'הורה מתבגר – ייפוי כוח מתמשך', desc: 'כל עוד ההורה יכול לחתום' },
      { href: '/situations/inheritance/', label: 'נפטר בן משפחה – ירושה', desc: 'צו ירושה או צו קיום צוואה' },
      { href: '/situations/sued/', label: 'קיבלתי כתב תביעה', desc: 'מה עושים ואיזה מועד אסור לפספס' },
  ] },
  { label: 'לעסקים', id: 'business', children: [
      { href: '/business/', label: 'כל הנושאים לעסקים ולארגונים', desc: 'בחרו את המצב שלכם' },
      { href: '/situations/dpo/', label: 'האם אנחנו חייבים ממונה פרטיות?', desc: 'בדיקה ראשונית ומה עושים עם התוצאה' },
      { href: '/situations/data-breach/', label: 'היה אצלנו אירוע אבטחת מידע', desc: 'בלימה, תיעוד, ייעוץ ודיווח' },
      { href: '/situations/business-dispute/', label: 'סכסוך עם ספק, לקוח או שותף', desc: 'לפני תביעה או מכתב דרישה' },
      { href: '/situations/sued/', label: 'קיבלנו כתב תביעה', desc: 'מה עושים ואיזה מועד אסור לפספס' },
  ] },
  { label: 'תחומי עיסוק', id: 'practice', children: [
    { href: '/privacy-law/', label: 'הגנת הפרטיות ו-DPO', desc: 'תיקון 13, ממונה פרטיות, GDPR' },
    { href: '/privacy-law/dpo-check/', label: 'בדיקת חובת מינוי ממונה', desc: '4 שאלות · התשובות אינן נשמרות' },
    { href: '/real-estate/', label: 'נדל״ן ומקרקעין', desc: 'רכישה, מכירה, דירה מקבלן' },
    { href: '/family-law/', label: 'משפחה, צוואות וירושה', desc: 'הסכם ממון, גירושין, ייפוי כוח מתמשך' },
    { href: '/litigation/', label: 'ליטיגציה ובוררות', desc: 'תביעות אזרחיות ומסחריות, בוררות, ערעורים' },
  ] },
  { href: '/articles/', label: 'מאמרים' },
  { href: '/about/', label: 'אודות' },
  { href: '/contact/', label: 'צור קשר' },
];
const NAV_EN = [
  { href: '/en/#practice', label: 'Practice areas' },
  { href: '/en/#privacy', label: 'Privacy & DPO' },
  { href: '/en/#about', label: 'About' },
  { href: '/en/#contact', label: 'Contact' },
];

const ICON = {
  phone: '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z"/></svg>',
  wa: '<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.6 0-3.1-.4-4.4-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.1s.9 2.4 1 2.6c.1.2 1.8 2.7 4.3 3.8 1.6.7 2.2.7 3 .6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.2-.3-.2-.5-.3z"/></svg>',
  mail: '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M20 4H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z"/></svg>',
  pin: '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6a2.5 2.5 0 0 1 0 5.5z"/></svg>',
  clock: '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 10.4 3.5 2.1-.8 1.3L11 13V7h2v5.4z"/></svg>',
  cal: '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V10h14v10z"/></svg>',
  a11y: '<svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26"><path fill="currentColor" d="M12 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm9 7h-6v13h-2v-6h-2v6H9V9H3V7h18v2z"/></svg>',
  chevron: '<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M7 10l5 5 5-5z"/></svg>',
  linkedin: '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5c0-1.1.9-2 2-2h14zM8.3 18.3V10H5.7v8.3h2.6zM7 8.8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm11.3 9.5v-4.6c0-2.4-.5-4.2-3.3-4.2-1.3 0-2.2.7-2.6 1.4V10h-2.5v8.3h2.6v-4.1c0-1.1.2-2.1 1.5-2.1s1.4 1.3 1.4 2.2v4h2.9z"/></svg>',
};
const LOGO_MARK = `<svg class="logo__mark" aria-hidden="true" viewBox="0 0 48 48" width="44" height="44"><rect x="1" y="1" width="46" height="46" rx="3" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="4.5" y="4.5" width="39" height="39" rx="1.5" fill="none" stroke="currentColor" stroke-width=".6" opacity=".6"/><path fill="currentColor" d="M9.5 13.2h7.2l7.6 16.3 7.1-16.3h7.1v1.3h-2.2v18.9h2.2v1.3h-8.8v-1.3h2.1V17.2l-7.7 17.5h-1.1l-8.3-17.9v16.6h2.3v1.3H9.5v-1.3h2.2V14.5H9.5z"/></svg>`;

function header(meta) {
  const en = meta.lang === 'en';
  const nav = en ? NAV_EN : NAV_HE;
  const isActive = (href) => href === '/' ? meta.path === '/' : meta.path.startsWith(href);
  const items = nav.map((it) => {
    if (it.children) {
      const active = it.children.some((c) => isActive(c.href));
      return `<li class="nav__item nav__item--has-sub${active ? ' is-active' : ''}">
        <button class="nav__link nav__subtoggle" type="button" aria-expanded="false" aria-controls="sub-${it.id}">${it.label}${ICON.chevron}</button>
        <ul class="nav__sub" id="sub-${it.id}">
          ${it.children.map((c) => `<li><a href="${c.href}"${meta.path === c.href ? ' aria-current="page"' : ''}><span class="nav__sub-title">${c.label}</span><span class="nav__sub-desc">${c.desc}</span></a></li>`).join('')}
        </ul></li>`;
    }
    const cur = !en && isActive(it.href) ? ' aria-current="page"' : '';
    return `<li class="nav__item"><a class="nav__link" href="${it.href}"${cur}>${it.label}</a></li>`;
  }).join('');
  const langSwitch = en
    ? `<a class="nav__lang" href="/" hreflang="he" lang="he">עברית</a>`
    : `<a class="nav__lang" href="/en/" hreflang="en" lang="en">EN</a>`;
  const brand = en ? E : O;
  return `
<a class="skip-link" href="#main">${en ? 'Skip to main content' : 'דלג לתוכן הראשי'}</a>
<div class="topbar">
  <div class="container topbar__inner">
    <span class="topbar__item">${ICON.clock}${en ? E.hours : O.hours}</span>
    <span class="topbar__spacer"></span>
    <a class="topbar__item" href="mailto:${O.email}">${ICON.mail}<span>${O.email}</span></a>
    <a class="topbar__item" href="tel:${O.phoneHref}">${ICON.phone}<span dir="ltr">${O.phone}</span></a>
  </div>
</div>
<header class="site-header" id="top">
  <div class="container site-header__inner">
    <a class="logo" href="${en ? '/en/' : '/'}" aria-label="${esc(brand.name)} – ${en ? 'home page' : 'לדף הבית'}">
      ${LOGO_MARK}
      <span class="logo__text"><span class="logo__name">${brand.brand}</span><span class="logo__sub">${brand.brandSub}</span></span>
    </a>
    <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="site-nav">
      <span class="nav-toggle__bars" aria-hidden="true"></span><span class="sr-only">${en ? 'Menu' : 'תפריט'}</span>
    </button>
    <nav class="nav" id="site-nav" aria-label="${en ? 'Main' : 'ניווט ראשי'}">
      <ul class="nav__list">${items}</ul>
      <div class="nav__actions">
        ${langSwitch}
        <a class="btn btn--gold btn--sm" href="${en ? '/en/#contact' : '/contact/'}">${en ? 'Book a consultation' : 'לתיאום פגישה'}</a>
      </div>
    </nav>
  </div>
</header>`;
}

function footer(meta) {
  const en = meta.lang === 'en';
  if (en) {
    return `
<footer class="site-footer">
  <div class="container site-footer__grid">
    <div class="site-footer__brand">
      <a class="logo logo--light" href="/en/">${LOGO_MARK}<span class="logo__text"><span class="logo__name">${E.brand}</span><span class="logo__sub">${E.brandSub}</span></span></a>
      <p>Data protection &amp; privacy (DPO services), real estate, family law, litigation and arbitration. Personal, discreet and transparent legal counsel.</p>
    </div>
    <div><h2 class="site-footer__title">Contact</h2><ul class="site-footer__list">
      <li>${ICON.pin}<span>${E.street}, ${E.city}</span></li>
      <li>${ICON.phone}<a href="tel:${O.phoneHref}" dir="ltr">+972 ${O.phone.replace(/^0/, '')}</a></li>
      <li>${ICON.mail}<a href="mailto:${O.email}">${O.email}</a></li>
      <li>${ICON.clock}<span>${E.hours}</span></li></ul></div>
    <div><h2 class="site-footer__title">Legal</h2><ul class="site-footer__list site-footer__list--plain">
      <li><a href="/en/privacy/">Privacy &amp; cookie notice</a></li>
      <li><a href="/accessibility/" lang="he" hreflang="he">Accessibility statement (Hebrew)</a></li>
      <li><a href="/terms/" lang="he" hreflang="he">Terms of use (Hebrew)</a></li>
      <li><button type="button" class="linklike" data-cookie-settings>Cookie settings</button></li></ul></div>
  </div>
  <div class="container site-footer__bottom">
    <p>${E.lawyer}. The content of this website is general information only and does not constitute legal advice or create an attorney–client relationship.</p>
    <p>© ${new Date().getFullYear()} ${E.name}. Photos: Unsplash.</p>
  </div>
</footer>`;
  }
  return `
<footer class="site-footer">
  <div class="container site-footer__grid">
    <div class="site-footer__brand">
      <a class="logo logo--light" href="/">${LOGO_MARK}<span class="logo__text"><span class="logo__name">${O.brand}</span><span class="logo__sub">${O.brandSub}</span></span></a>
      <p>הגנת הפרטיות ושירותי DPO, נדל״ן, דיני משפחה, ליטיגציה ובוררות. ליווי משפטי אישי, דיסקרטי ושקוף – מהשיחה הראשונה ועד סיום הטיפול.</p>
      ${cfg.social.linkedin ? `<a class="site-footer__social" href="${cfg.social.linkedin}" rel="noopener" target="_blank">${ICON.linkedin}<span>LinkedIn<span class="sr-only"> (נפתח בחלון חדש)</span></span></a>` : ''}
    </div>
    <div><h2 class="site-footer__title">תחומי עיסוק</h2><ul class="site-footer__list site-footer__list--plain">
      <li><a href="/private/">לפרטיים ולמשפחות</a></li>
      <li><a href="/business/">לעסקים ולארגונים</a></li>
      <li><a href="/privacy-law/">הגנת הפרטיות ו-DPO</a></li>
      <li><a href="/real-estate/">נדל״ן ומקרקעין</a></li>
      <li><a href="/family-law/">משפחה, צוואות וירושה</a></li>
      <li><a href="/litigation/">ליטיגציה ובוררות</a></li>
      <li><a href="/articles/">מאמרים ומידע</a></li></ul></div>
    <div><h2 class="site-footer__title">יצירת קשר</h2><ul class="site-footer__list">
      <li>${ICON.pin}<a href="${esc(tokens.mapsLink)}" rel="noopener" target="_blank">${O.street}, ${O.city}<span class="sr-only"> (נפתח במפות Google)</span></a></li>
      <li>${ICON.phone}<a href="tel:${O.phoneHref}" dir="ltr">${O.phone}</a></li>
      <li>${ICON.mail}<a href="mailto:${O.email}">${O.email}</a></li>
      <li>${ICON.clock}<span>${O.hours}</span></li></ul></div>
    <div><h2 class="site-footer__title">מידע משפטי</h2><ul class="site-footer__list site-footer__list--plain">
      <li><a href="/privacy-policy/">מדיניות פרטיות ועוגיות</a></li>
      <li><a href="/terms/">תנאי שימוש</a></li>
      <li><a href="/accessibility/">הצהרת נגישות</a></li>
      <li><button type="button" class="linklike" data-cookie-settings>הגדרות עוגיות</button></li>
      <li><a href="/en/" lang="en" hreflang="en">English</a></li></ul></div>
  </div>
  <div class="container site-footer__bottom">
    <p>${O.lawyer}. האמור באתר הוא מידע כללי בלבד ואינו מהווה ייעוץ משפטי או תחליף לו. אין בפנייה דרך האתר כדי ליצור יחסי עורך דין–לקוח.</p>
    <p>© ${new Date().getFullYear()} ${O.name}. כל הזכויות שמורות. צילומים: Unsplash.</p>
  </div>
</footer>`;
}

function widgets(meta) {
  const en = meta.lang === 'en';
  const t = en ? {
    call: 'Call', wa: 'WhatsApp', meet: 'Book', waAria: 'Message us on WhatsApp (opens in a new window)',
    a11y: 'Accessibility', a11yTitle: 'Accessibility options', bigger: 'Increase text', smaller: 'Decrease text',
    contrast: 'High contrast', links: 'Highlight links', font: 'Readable font', motion: 'Stop animations',
    spacing: 'Text spacing', reset: 'Reset', statement: 'Accessibility statement', close: 'Close',
    cTitle: 'We value your privacy',
    cText: 'We use strictly necessary storage to run this site. With your consent, we will also use statistics cookies (Google Analytics) to improve it.',
    accept: 'Accept all', reject: 'Reject non-essential', settings: 'Settings', save: 'Save choices',
    nec: 'Strictly necessary', necD: 'Required for the site to work (e.g., remembering your choices). Always on.',
    stats: 'Statistics', statsD: 'Aggregate usage measurement (Google Analytics). Loaded only with your consent.',
    policy: '/en/privacy/', policyL: 'Privacy notice',
  } : {
    call: 'חיוג', wa: 'וואטסאפ', meet: 'פגישה', waAria: 'שליחת הודעת וואטסאפ (נפתח בחלון חדש)',
    a11y: 'נגישות', a11yTitle: 'תפריט נגישות', bigger: 'הגדלת טקסט', smaller: 'הקטנת טקסט',
    contrast: 'ניגודיות גבוהה', links: 'הדגשת קישורים', font: 'גופן קריא', motion: 'עצירת אנימציות',
    spacing: 'ריווח טקסט', reset: 'איפוס הגדרות', statement: 'הצהרת נגישות', close: 'סגירה',
    cTitle: 'הפרטיות שלכם חשובה לנו',
    cText: 'אנו משתמשים באחסון הכרחי בלבד להפעלת האתר. בהסכמתכם נשתמש גם בעוגיות סטטיסטיקה (Google Analytics) לשיפור האתר.',
    accept: 'אישור הכול', reject: 'דחיית לא-הכרחיות', settings: 'הגדרות', save: 'שמירת הבחירה',
    nec: 'הכרחיות', necD: 'נדרשות לפעולת האתר (למשל זכירת הבחירות שלכם). פעילות תמיד.',
    stats: 'סטטיסטיקה', statsD: 'מדידת שימוש מצרפית (Google Analytics). נטענת רק בהסכמתכם.',
    policy: '/privacy-policy/', policyL: 'מדיניות הפרטיות',
  };
  const wa = en ? tokens.waLinkEn : tokens.waLink;
  return `
<div class="action-bar" aria-label="${en ? 'Quick contact' : 'יצירת קשר מהירה'}" role="region">
  <a class="action-bar__btn" href="tel:${O.phoneHref}">${ICON.phone}<span>${t.call}</span></a>
  <a class="action-bar__btn action-bar__btn--wa" href="${esc(wa)}" target="_blank" rel="noopener" aria-label="${t.waAria}">${ICON.wa}<span>${t.wa}</span></a>
  <a class="action-bar__btn action-bar__btn--gold" href="${en ? '/en/#contact' : '/contact/'}">${ICON.cal}<span>${t.meet}</span></a>
</div>
<a class="wa-float" href="${esc(wa)}" target="_blank" rel="noopener" aria-label="${t.waAria}">${ICON.wa}</a>

<button class="a11y-toggle" type="button" aria-expanded="false" aria-controls="a11y-panel">${ICON.a11y}<span class="sr-only">${t.a11yTitle}</span></button>
<div class="a11y-panel" id="a11y-panel" role="dialog" aria-modal="false" aria-labelledby="a11y-title" hidden>
  <div class="a11y-panel__head"><h2 id="a11y-title">${t.a11yTitle}</h2><button type="button" class="a11y-panel__close" data-a11y-close aria-label="${t.close}">×</button></div>
  <div class="a11y-panel__grid">
    <button type="button" data-a11y="bigger">A+ <span>${t.bigger}</span></button>
    <button type="button" data-a11y="smaller">A− <span>${t.smaller}</span></button>
    <button type="button" data-a11y="contrast" aria-pressed="false">◐ <span>${t.contrast}</span></button>
    <button type="button" data-a11y="links" aria-pressed="false">🔗 <span>${t.links}</span></button>
    <button type="button" data-a11y="font" aria-pressed="false">Aa <span>${t.font}</span></button>
    <button type="button" data-a11y="motion" aria-pressed="false">⏸ <span>${t.motion}</span></button>
    <button type="button" data-a11y="spacing" aria-pressed="false">↔ <span>${t.spacing}</span></button>
    <button type="button" data-a11y="reset">↺ <span>${t.reset}</span></button>
  </div>
  <a class="a11y-panel__link" href="/accessibility/">${t.statement}</a>
</div>

<div class="cookie" role="region" aria-labelledby="cookie-title" hidden>
  <div class="cookie__inner">
    <h2 class="cookie__title" id="cookie-title">${t.cTitle}</h2>
    <p class="cookie__text">${t.cText} <a href="${t.policy}">${t.policyL}</a></p>
    <div class="cookie__prefs" id="cookie-prefs" hidden>
      <label class="switch"><input type="checkbox" checked disabled><span class="switch__ui"></span><span><strong>${t.nec}</strong><br>${t.necD}</span></label>
      <label class="switch"><input type="checkbox" id="consent-stats"><span class="switch__ui"></span><span><strong>${t.stats}</strong><br>${t.statsD}</span></label>
    </div>
    <div class="cookie__actions">
      <button type="button" class="btn btn--gold btn--sm" data-consent="all">${t.accept}</button>
      <button type="button" class="btn btn--outline-light btn--sm" data-consent="none">${t.reject}</button>
      <button type="button" class="btn btn--ghost-light btn--sm" data-consent="settings" aria-expanded="false" aria-controls="cookie-prefs">${t.settings}</button>
      <button type="button" class="btn btn--gold btn--sm" data-consent="save" hidden>${t.save}</button>
    </div>
  </div>
</div>`;
}

/* ---------- structured data ---------- */
const KNOWS = ['הגנת הפרטיות', 'ממונה על הגנת הפרטיות (DPO)', 'GDPR', 'דיני מקרקעין', 'דיני משפחה', 'צוואות וירושות', 'ייפוי כוח מתמשך', 'ליטיגציה אזרחית ומסחרית', 'בוררות'];
// v4.1: עורך הדין כישות נפרדת (E-E-A-T) – מחבר המאמרים ומי שמטפל בתיק
const PERSON = {
  '@type': 'Person',
  '@id': `${SITE}/#lawyer`,
  name: O.lawyer.replace(/^עו״ד\s*/, ''),
  alternateName: E.lawyer.replace(/^Adv\.\s*/, ''),
  honorificPrefix: 'עו״ד',
  jobTitle: 'עורך דין',
  url: `${SITE}/about/`,
  worksFor: { '@id': `${SITE}/#org` },
  memberOf: { '@type': 'Organization', name: 'לשכת עורכי הדין בישראל', url: 'https://www.israelbar.org.il/' },
  knowsAbout: KNOWS,
  knowsLanguage: ['he', 'en'],
  sameAs: Object.values(cfg.social).filter((v) => v && !v.startsWith('_')),
};
const SERVICES = [
  ['הגנת הפרטיות ושירותי ממונה על הגנת הפרטיות (DPO)', '/privacy-law/'],
  ['נדל״ן ומקרקעין', '/real-estate/'],
  ['משפחה, צוואות וירושה', '/family-law/'],
  ['ליטיגציה ובוררות', '/litigation/'],
];
const ORG = {
  '@type': ['LegalService', 'Attorney'],
  '@id': `${SITE}/#org`,
  name: O.name,
  alternateName: E.name,
  url: `${SITE}/`,
  logo: `${SITE}/favicon.svg`,
  image: `${SITE}/assets/img/og-image.jpg`,
  telephone: O.phoneHref,
  email: O.email,
  address: { '@type': 'PostalAddress', streetAddress: O.street, addressLocality: O.city, postalCode: O.postal, addressCountry: 'IL' },
  geo: { '@type': 'GeoCoordinates', latitude: O.lat, longitude: O.lng },
  openingHoursSpecification: [{ '@type': 'OpeningHoursSpecification', dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'], opens: '08:30', closes: '18:00' }],
  areaServed: { '@type': 'Country', name: 'Israel' },
  description: 'משרד עורכי דין בתל אביב-יפו שבו עורך הדין עצמו מטפל בתיק: הגנת הפרטיות ושירותי ממונה על הגנת הפרטיות (DPO) לעסקים, עסקאות נדל״ן, דיני משפחה, צוואות וייפוי כוח מתמשך, ליטיגציה ובוררות. שירות בכל הארץ, בעברית ובאנגלית.',
  founder: { '@id': `${SITE}/#lawyer` },
  employee: { '@id': `${SITE}/#lawyer` },
  hasOfferCatalog: { '@type': 'OfferCatalog', name: 'תחומי עיסוק', itemListElement: SERVICES.map(([name, path]) => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name, url: SITE + path } })) },
  knowsAbout: KNOWS,
  knowsLanguage: ['he', 'en'],
  sameAs: Object.values(cfg.social).filter((v) => v && !v.startsWith('_')),
};

function faqFromBody(body) {
  const out = [];
  const re = /<details class="faq"[^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>\s*<div class="faq__a">([\s\S]*?)<\/div>\s*<\/details>/g;
  let m;
  const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  while ((m = re.exec(body))) out.push({ '@type': 'Question', name: strip(m[1]), acceptedAnswer: { '@type': 'Answer', text: strip(m[2]) } });
  return out;
}

function jsonLd(meta, body) {
  const url = SITE + meta.path;
  const lang = meta.lang === 'en' ? 'en' : 'he-IL';
  const graph = [ORG, PERSON];
  if (meta.path === '/about/') graph.push({ '@type': 'ProfilePage', '@id': url, url, name: meta.title, inLanguage: lang, mainEntity: { '@id': `${SITE}/#lawyer` } });
  if (meta.path === '/') graph.push({ '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: O.name, inLanguage: 'he-IL', publisher: { '@id': `${SITE}/#org` } });
  if (meta.crumbs) {
    graph.push({ '@type': 'BreadcrumbList', itemListElement: meta.crumbs.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })) });
  }
  if (meta.webPage) graph.push({ '@type': 'WebPage', '@id': url, url, name: meta.title, description: meta.description, inLanguage: lang, about: meta.webPage.about, publisher: { '@id': `${SITE}/#org` } });
  if (meta.service) graph.push({ '@type': 'Service', name: meta.service, serviceType: meta.service, description: meta.description, provider: { '@id': `${SITE}/#org` }, areaServed: { '@type': 'Country', name: 'Israel' }, availableLanguage: ['he', 'en'], url });
  if (meta.article) {
    graph.push({
      '@type': 'Article', headline: meta.h1 || meta.title, description: meta.description, inLanguage: lang,
      datePublished: meta.article.published, dateModified: meta.article.modified || meta.article.published,
      image: `${SITE}/assets/img/${meta.article.image}-1600.webp`,
      author: { '@id': `${SITE}/#lawyer` },
      publisher: { '@id': `${SITE}/#org` }, mainEntityOfPage: url,
    });
  }
  const faq = faqFromBody(body);
  if (faq.length) graph.push({ '@type': 'FAQPage', mainEntity: faq });
  return `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`;
}

/* ---------- breadcrumbs (visible) ---------- */
function crumbsHtml(meta) {
  if (!meta.crumbs || meta.crumbs.length < 2) return '';
  const en = meta.lang === 'en';
  const items = meta.crumbs.map(([name, path], i) => i === meta.crumbs.length - 1
    ? `<li><span aria-current="page">${name}</span></li>`
    : `<li><a href="${path}">${name}</a></li>`).join('');
  return `<nav class="crumbs" aria-label="${en ? 'Breadcrumb' : 'פירורי לחם'}"><ol>${items}</ol></nav>`;
}

/* ---------- page template ---------- */
function layout(meta, body) {
  const en = meta.lang === 'en';
  const url = SITE + meta.path;
  const ogImg = `${SITE}/assets/img/${meta.ogImage || 'og-image.jpg'}`;
  // v4.1: כותרת ארוכה (מעל 45 תווים) כבר מכילה את הנושא – בלי סיומת המותג, כדי שגוגל לא יקצר אותה
  const fullTitle = meta.path === '/' || meta.path === '/en/' || meta.article || meta.title.length > 45 ? meta.title : `${meta.title} | ${en ? E.name : O.lawyer}`;
  const alt = meta.alternates ? meta.alternates.map(([l, p]) => `<link rel="alternate" hreflang="${l}" href="${SITE}${p}">`).join('\n  ') : '';
  const fontPreload = en
    ? `<link rel="preload" href="/assets/fonts/Frank-Ruhl-Libre-latin.woff2" as="font" type="font/woff2" crossorigin>\n  <link rel="preload" href="/assets/fonts/Assistant-latin.woff2" as="font" type="font/woff2" crossorigin>`
    : `<link rel="preload" href="/assets/fonts/Frank-Ruhl-Libre-hebrew.woff2" as="font" type="font/woff2" crossorigin>\n  <link rel="preload" href="/assets/fonts/Assistant-hebrew.woff2" as="font" type="font/woff2" crossorigin>`;
  const preloadHero = meta.heroImage ? `<link rel="preload" as="image" href="/assets/img/${meta.heroImage}-800.webp" imagesrcset="/assets/img/${meta.heroImage}-800.webp 800w, /assets/img/${meta.heroImage}-1600.webp 1600w" imagesizes="100vw" fetchpriority="high">` : '';
  const showBanner = cfg.analytics.ga4Id || cfg.features.cookieBannerAlways;
  return `<!DOCTYPE html>
<html lang="${en ? 'en' : 'he'}" dir="${en ? 'ltr' : 'rtl'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(fullTitle)}</title>
  <meta name="description" content="${esc(meta.description)}">
  ${DEMO ? '<meta name="robots" content="noindex, nofollow">' : meta.noindex ? '<meta name="robots" content="noindex, follow">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
  <link rel="canonical" href="${url}">
  ${alt}
  <meta property="og:type" content="${meta.article ? 'article' : 'website'}">
  <meta property="og:site_name" content="${esc(en ? E.name : O.name)}">
  <meta property="og:locale" content="${en ? 'en_US' : 'he_IL'}">
  <meta property="og:title" content="${esc(meta.title)}">
  <meta property="og:description" content="${esc(meta.description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${ogImg}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="theme-color" content="#0F1E33">
  <meta name="format-detection" content="telephone=no">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="manifest" href="/site.webmanifest">
  ${fontPreload}
  ${preloadHero}
  <link rel="stylesheet" href="${assetMap['css/style.css']}">
  <script src="${assetMap['js/prefs.js']}"></script>
  <script src="${assetMap['js/main.js']}" defer></script>
  ${(meta.scripts || []).map((s) => `<script src="${assetMap[s]}" defer></script>`).join('\n  ')}
  ${jsonLd(meta, body)}
</head>
<body class="${meta.bodyClass || ''}" data-ga="${esc(cfg.analytics.ga4Id || '')}" data-banner="${showBanner ? '1' : '0'}" data-demo="${DEMO ? '1' : '0'}">
${header(meta)}
<main id="main" tabindex="-1">
${crumbsHtml(meta)}
${body}
</main>
${footer(meta)}
${widgets(meta)}
</body>
</html>
`;
}

/* ---------- build pages ---------- */
const pages = [];
for (const f of walk(join(SRC, 'pages')).filter((p) => p.endsWith('.html'))) {
  const raw = readFileSync(f, 'utf8');
  const m = raw.match(/^<!--meta\s*([\s\S]*?)-->\s*/);
  if (!m) throw new Error(`missing meta block: ${f}`);
  const meta = JSON.parse(m[1]);
  let body = raw.slice(m[0].length);
  if (!cfg.features.testimonials) body = body.replace(/<!--testimonials-->[\s\S]*?<!--\/testimonials-->/g, '');
  body = body.replace(/\{%\s*include\s+([\w-]+)\s*%\}/g, (_, n) => readFileSync(join(SRC, 'partials', `${n}.html`), 'utf8'));
  // <li data-requires="office.x"> – מושמט כשהשדה ב-site.config.json ריק
  body = body.replace(/<li data-requires="([\w.]+)">[\s\S]*?<\/li>\s*/g, (m, k) => (tokens[k] ? m.replace(/ data-requires="[\w.]+"/, '') : ''));
  // הערות HTML (כולל TODO פנימיים) לא מתפרסמות
  body = body.replace(/<!--[\s\S]*?-->\s*/g, '');
  body = fill(imgShortcode(body));
  const html = withBase(fill(layout(meta, body)));
  const out = meta.path.endsWith('.html') ? join(DIST, meta.path) : join(DIST, meta.path, 'index.html');
  write(out, html);
  pages.push(meta);
}

/* ---------- sitemap & robots ---------- */
const today = cfg.updated;
const sm = pages.filter((p) => !p.noindex && !p.path.endsWith('404.html'))
  .sort((a, b) => a.path.length - b.path.length)
  .map((p) => {
    const alts = p.alternates ? p.alternates.map(([l, h]) => `\n    <xhtml:link rel="alternate" hreflang="${l}" href="${SITE}${h}"/>`).join('') : '';
    const pri = p.path === '/' ? '1.0' : p.priority || '0.7';
    return `  <url>\n    <loc>${SITE}${p.path}</loc>\n    <lastmod>${(p.article && (p.article.modified || p.article.published)) || today}</lastmod>\n    <priority>${pri}</priority>${alts}\n  </url>`;
  }).join('\n');
write(join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${sm}\n</urlset>\n`);
// v4.1: מנועי חיפוש ועוזרי בינה מלאכותית מורשים במפורש (ציטוט באתר בתשובות ChatGPT, Claude, Perplexity, Gemini, Copilot).
// לחסימת אימון מודלים בלבד: להעביר את GPTBot, ClaudeBot, Google-Extended, Applebot-Extended ו-CCBot לקבוצה עם Disallow: /
const AI_BOTS = ['OAI-SearchBot', 'ChatGPT-User', 'GPTBot', 'Claude-SearchBot', 'Claude-User', 'ClaudeBot', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'CCBot'];
write(join(DIST, 'robots.txt'), DEMO ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\nDisallow: /thank-you/\n\n# AI search and assistants\n${AI_BOTS.map((b) => `User-agent: ${b}`).join('\n')}\nAllow: /\nDisallow: /thank-you/\n\nSitemap: ${SITE}/sitemap.xml\n`);

/* llms.txt: תקציר האתר לעוזרי בינה מלאכותית (llmstxt.org) – נבנה אוטומטית מבלוקי ה-meta */
const home = pages.find((p) => p.path === '/');
const practice = pages.filter((p) => p.service);
const articles = pages.filter((p) => p.article).sort((a, b) => (b.article.modified || b.article.published).localeCompare(a.article.modified || a.article.published));
const li = (p) => `- [${p.h1 || p.title}](${SITE}${p.path}): ${p.description}`;
write(join(DIST, 'llms.txt'), `# ${O.name}

> ${home.description}

- עורך הדין המטפל: ${O.lawyer} (חבר לשכת עורכי הדין בישראל)
- כתובת: ${O.street}, ${O.city}
- טלפון: ${O.phone} · דוא״ל: ${O.email}
- שעות פעילות: ${O.hours}
- שפות שירות: עברית, English
- שירות בכל הארץ; פגישות במשרד או בשיחת וידאו

## תחומי עיסוק

${practice.map(li).join('\n')}
- [בדיקת חובת מינוי ממונה על הגנת הפרטיות](${SITE}/privacy-law/dpo-check/): שאלון של 4 שאלות; התשובות אינן נשמרות

## מאמרים

${articles.map(li).join('\n')}

## עוד

- [אודות המשרד](${SITE}/about/)
- [יצירת קשר ותיאום פגישה](${SITE}/contact/)
- [English](${SITE}/en/): ${pages.find((p) => p.path === '/en/').description}

המידע באתר הוא כללי ואינו מהווה ייעוץ משפטי.
`);
write(join(DIST, '.nojekyll'), '');

/* security.txt: expires in one year */
const exp = new Date(Date.now() + 365 * 864e5).toISOString().replace(/\.\d+Z$/, 'Z');
write(join(DIST, '.well-known/security.txt'), `Contact: mailto:${O.email}\nExpires: ${exp}\nPreferred-Languages: he, en\nCanonical: ${SITE}/.well-known/security.txt\n`);

if (missing.size) console.warn('⚠ missing tokens:', [...missing].join(', '));
console.log(`✓ built ${pages.length} pages → dist/${BASE ? `  (base: ${BASE})` : ''}${DEMO ? '  [DEMO]' : ''}`);
