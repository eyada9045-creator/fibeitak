#!/usr/bin/env node
/**
 * Remotik — static site builder
 * إضافة وظيفة: ملف JSON في data/jobs ثم: node build/build.mjs
 * تغيير اسم الموقع: data/site.json فقط.
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { validateJobs } from './lib/schema.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'dist');
const LOGOS = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/logos.json'), 'utf8')); } catch { return {}; } })();
function companyMark(name) {
  const l = LOGOS[name];
  if (l) return `<span class="logo logo-img ${l.tone}" aria-hidden="true"><img src="${l.src}" alt="" width="40" height="40" loading="lazy" decoding="async"></span>`;
  return `<span class="logo" data-tone="${tone(name)}" aria-hidden="true">${esc(initial(name))}</span>`;
}
const ASSET_V = (() => {
  const h = (f) => { try { return crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex').slice(0, 8); } catch { return '0'; } };
  return `${h('assets/styles.css')}-${h('assets/app.js')}`;
})();
const CHECK_ONLY = process.argv.includes('--check');
const AUDIT_ONLY = process.argv.includes('--audit');
const PREVIEW = process.argv.includes('--preview');

const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const site = readJSON(path.join(ROOT, 'data/site.json'));
const en = readJSON(path.join(ROOT, 'data/i18n/en.json'));
const EN = '/en';
// تاريخ آخر فحص فعلي لروابط التقديم (يكتبه build/verify-links.mjs)
const linkcheck = fs.existsSync(path.join(ROOT, 'data/linkcheck.json')) ? readJSON(path.join(ROOT, 'data/linkcheck.json')) : null;
const categories = readJSON(path.join(ROOT, 'data/categories.json'));
const countries = readJSON(path.join(ROOT, 'data/countries.json'));
const levels = readJSON(path.join(ROOT, 'data/levels.json'));
const companies = readJSON(path.join(ROOT, 'data/companies.json'));
const guidesDir = path.join(ROOT, 'data/guides');
const guides = fs.existsSync(guidesDir)
  ? fs.readdirSync(guidesDir).filter((f) => f.endsWith('.json')).map((f) => readJSON(path.join(guidesDir, f)))
    .sort((a, c) => c.updated.localeCompare(a.updated))
  : [];
const jobsDir = path.join(ROOT, 'data/jobs');
const allJobs = fs.readdirSync(jobsDir).filter((f) => f.endsWith('.json'))
  .map((f) => readJSON(path.join(jobsDir, f)));

/* ---------------- sitemap audit ----------------
   The sitemap must match what actually ships. Every page that is indexable in
   dist must be listed, and every listed URL must be an indexable page that
   exists. A page Google can only find through the sitemap is invisible if the
   sitemap forgets it, and a listed noindex page teaches Google to distrust the
   file. This runs at the end of every build and fails it on a mismatch. */
function auditSitemap() {
  const files = fs.readdirSync(OUT, { recursive: true }).map(String).filter((f) => f.endsWith('.html'));
  const indexable = new Map();
  for (const f of files) {
    const html = fs.readFileSync(path.join(OUT, f), 'utf8');
    const m = html.match(/<meta\s+name="robots"\s+content="([^"]*)"/i);
    if (m && /noindex/i.test(m[1])) continue;
    const rel = '/' + f.split(path.sep).join('/').replace(/index\.html$/, '');
    indexable.set(rel, m ? m[1] : '');
  }
  const smPath = path.join(OUT, 'sitemap.xml');
  if (!fs.existsSync(smPath)) return { missing: [...indexable.keys()], extra: [], listed: 0, pages: indexable.size, nofile: true };
  const listed = new Set([...fs.readFileSync(smPath, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((m) => m[1].replace(/^https?:\/\/[^/]+/, '')));
  const missing = [...indexable.keys()].filter((p) => !listed.has(p)).sort();
  const extra = [...listed].filter((p) => !indexable.has(p)).sort();
  return { missing, extra, listed: listed.size, pages: indexable.size, nofile: false };
}
function reportSitemapAudit(a) {
  if (!a.missing.length && !a.extra.length) {
    console.log(`✓ sitemap matches the build: ${a.listed} URLs, every indexable page listed`);
    return true;
  }
  console.error('\n✗ SITEMAP MISMATCH - the sitemap does not match what ships:');
  if (a.missing.length) console.error(`  indexable but missing from sitemap (${a.missing.length}):\n` + a.missing.map((p) => '    - ' + p).join('\n'));
  if (a.extra.length) console.error(`  in sitemap but not an indexable page (${a.extra.length}):\n` + a.extra.map((p) => '    - ' + p).join('\n'));
  console.error(`  (${a.pages} indexable pages on disk, ${a.listed} URLs in sitemap.xml)`);
  return false;
}
/* Every count of open jobs on the site comes from open.length. This check reads
   the rendered HTML back and fails the build if any page shows a different
   number, so a hardcoded count can never ship. */
function auditCounts(expected) {
  const pages = ['index.html', 'jobs/index.html', 'about/index.html', 'companies/index.html'];
  const seen = [];
  for (const rel of pages) {
    const f = path.join(OUT, rel);
    if (!fs.existsSync(f)) continue;
    const html = fs.readFileSync(f, 'utf8');
    for (const m of html.matchAll(/(?:<b>|· |count-line">|hero-stat[^>]*>)(\d+)\s+وظيفة مفتوحة/g)) {
      seen.push({ rel, n: Number(m[1]) });
    }
  }
  const bad = seen.filter((x) => x.n !== expected);
  if (bad.length) {
    console.error(`\n✗ JOB COUNT MISMATCH - the site says ${expected} open jobs (open.length), but:`);
    for (const b of bad) console.error(`    - ${b.rel} shows ${b.n}`);
    return false;
  }
  console.log(`✓ open-job count is ${expected} on every page that states it (${seen.length} spots)`);
  return true;
}

if (AUDIT_ONLY) {
  const a = auditSitemap();
  if (a.nofile) { console.error('✗ dist/sitemap.xml not found - build first'); process.exit(1); }
  const smOk = reportSitemapAudit(a);
  const countOk = auditCounts(allJobs.filter((j) => j.status === 'open').length);
  process.exit(smOk && countOk ? 0 : 1);
}

/* ---------------- validation ---------------- */
const problems = validateJobs(allJobs, { categories, companies, levels });
if (problems.length) {
  console.error('✗ Validation failed:\n' + problems.map((p) => '  - ' + p).join('\n'));
  process.exit(1);
}
if (CHECK_ONLY) {
  console.log(`✓ ${allJobs.length} jobs valid (${allJobs.filter(j=>j.status==='open').length} open, ${allJobs.filter(j=>j.status==='draft').length} draft, ${allJobs.filter(j=>j.status==='closed').length} closed), ${categories.length} categories`);
  process.exit(0);
}

/* ---------------- derived ---------------- */
const jobs = allJobs.filter((j) => j.status !== 'draft' || PREVIEW);
const open = allJobs.filter((j) => j.status === 'open').sort((a, b) => b.datePosted.localeCompare(a.datePosted) || a.company.localeCompare(b.company));

const MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const esc = (s = '') => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
/* Inline links in guide prose: [label](/path) or [label](https://...). Everything is
   escaped first, then only those two href shapes are turned into anchors, so data files
   can never inject markup or a javascript: URL. */
const rich = (s = '') => esc(s).replace(/\[([^\]<]+)\]\(([^)\s]+)\)/g,
  (m, label, href) => (/^(https:\/\/|\/)/.test(href) ? `<a href="${href}" class="inline-link">${label}</a>` : m));

/* "New" means recently published, not recently imported: an ad posted in 2020 that we
   added yesterday is not new to a reader. */
const isFreshAdd = (j) => {
  const n = daysAgo(j.datePosted);
  return Number.isFinite(n) && n >= 0 && n <= 7;
};
/* Long-open listings get their own label instead of pretending to be new. */
const LONG_OPEN_DAYS = 120;
const isLongOpen = (j) => {
  const n = daysAgo(j.datePosted);
  return Number.isFinite(n) && n > LONG_OPEN_DAYS;
};

/* Arabic counted noun: 1 وظيفة واحدة, 2 وظيفتان, 3-10 وظائف, 11+ وظيفة. */
/* 'worldwide' is a phrase, not a country name: pasting it after a preposition produced 'من من أي مكان'. */
const countryFrom = (c) => (c.slug === 'worldwide' ? 'أي مكان في العالم' : c.name);
const arJobNoun = (n) => n === 1 ? 'وظيفة واحدة' : n === 2 ? 'وظيفتان' : (n >= 3 && n <= 10) ? `${n} وظائف` : `${n} وظيفة`;
const fmtDate = (iso) => { const [y,m,d] = iso.split('-').map(Number); return `${d} ${MONTHS[m-1]} ${y}`; };
const fmtDayMonth = (iso) => { const [,m,d] = iso.split('-').map(Number); return `${d} ${MONTHS[m-1]}`; };
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const daysAgo = (iso) => Math.round((Date.parse(TODAY) - Date.parse(iso)) / 86400000);
const isNew = (j) => daysAgo(j.datePosted) <= 21;
/* Featured slots are for listings that are actually current. A job first published
   more than four months ago drops out of the featured row even if it is still open;
   it stays listed with its real publication date. */
const FEATURED_MAX_AGE_DAYS = 120;
const isFeatured = (j) => Boolean(j.featured) && daysAgo(j.datePosted) <= FEATURED_MAX_AGE_DAYS;
const featured = open.slice(0, 4); // newest listings; the editor pick flag no longer drives the homepage
/* Publication date as a reader says it: relative while it is recent, explicit after that. */
const arDaysAgo = (n) => n === 1 ? 'منذ يوم' : n === 2 ? 'منذ يومين' : (n >= 3 && n <= 10) ? `منذ ${n} أيام` : `منذ ${n} يوماً`;
const enFmtDayMonth = (iso) => { const [y,m,d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m-1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); };
const dateLabel = (iso) => { const n = daysAgo(iso); if (n <= 0) return 'نُشرت اليوم'; if (n === 1) return 'نُشرت أمس'; if (n <= 30) return arDaysAgo(n); return `نُشرت في ${fmtDate(iso)}`; };
const url = (p) => site.baseUrl + p;
const catOf = (slug) => categories.find((c) => c.slug === slug) || { name: '—', slug: 'x' };
const levelOf = (key) => levels.find((l) => l.key === key) || { name: '—', slug: 'x' };
const countIn = (slug) => open.filter((j) => j.category === slug).length;
/* صيغة عدد الوظائف بالعربي: ١ وظيفة، ٢ وظيفتان، ٣-١٠ وظائف، ١١ فأكثر وظيفة */
/* صيغة عدد المجالات بالعربي: مجال واحد، مجالين، ٣-١٠ مجالات، ١١ فأكثر مجالاً */
const arFieldNoun = (n) => n === 1 ? 'مجال واحد' : n === 2 ? 'مجالين' : n <= 10 ? `${n} مجالات` : `${n} مجالاً`;
const jobsCountAr = (n) => n === 0 ? 'لا توجد وظائف مفتوحة' : n === 1 ? 'وظيفة واحدة مفتوحة' : n === 2 ? 'وظيفتان مفتوحتان' : n <= 10 ? `${n} وظائف مفتوحة` : `${n} وظيفة مفتوحة`;

const tone = (name) => [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 5;
const initial = (name) => name.trim()[0];
const countrySlugsOf = (j) => j.scope === 'worldwide' ? ['worldwide'] : j.countries.map((en) => (countries.find((c) => c.en === en) || {}).slug).filter(Boolean);
const jobsForCountry = (slug) => slug === 'worldwide'
  ? open.filter((j) => j.scope === 'worldwide')
  : open.filter((j) => j.scope === 'worldwide' || countrySlugsOf(j).includes(slug));
const jobsForLevel = (key) => open.filter((j) => j.level === key);
const scopeLabel = (j) => j.scope === 'worldwide' ? 'من أي مكان في العالم' : j.locationAr;
const countryNamesAr = (j) => j.countries.map((en) => (countries.find((c) => c.en === en) || {}).name || en).join('، ');
const salaryLine = (j) => j.salary && j.salary.text ? toLatin(j.salary.text) : null;

/* Short salary for cards: a value plus its period, one line. The full wording stays on the job page. */
const SAL_CUR = { USD: 'دولار', EGP: 'جنيه', SAR: 'ريال', AED: 'درهم', QAR: 'ريال قطري', KWD: 'دينار', EUR: 'يورو', GBP: 'جنيه إسترليني' };
const SAL_PER = { HOUR: '/ساعة', DAY: '/يوم', WEEK: '/أسبوع', MONTH: '/شهر', YEAR: '/سنة', PIECE: '/قطعة', PROJECT: '/مشروع' };
const arNum = (n) => String(n); // Latin digits throughout, the convention used across the site
const toLatin = (str = '') => String(str).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
function salaryShort(j) {
  const s = j.salary;
  if (!s) return null;
  const sym = SAL_CUR[String(s.currency || '').toUpperCase()] || '';
  const per = SAL_PER[String(s.period || '').toUpperCase()] || '';
  const unit = (sym ? ' ' + sym : '') + per;
  if (s.min && s.max && s.min !== s.max) return `${arNum(s.min)}–${arNum(s.max)}${unit}`;
  if (s.min || s.max) return `${arNum(s.min || s.max)}${unit}`;
  return null; // text-only pay is not shortened on the card; see salaryNote()/the job page
}
/* Clean card label for an ad whose pay is stated in words rather than a range. */
const hasTextSalary = (j) => Boolean(j.salary && !j.salary.min && !j.salary.max && String(j.salary.text || '').trim());
const SAL_TEXT_LABEL_AR = 'الراتب في الإعلان';
const SAL_TEXT_LABEL_EN = 'Pay in the ad';

const countryLinks = (j) => countrySlugsOf(j).map((slug) => {
  const c = countries.find((x) => x.slug === slug);
  if (!c) return '';
  return c.built ? `<a href="/countries/${slug}/" class="inline-link">${esc(c.name)}</a>` : esc(c.name);
}).filter(Boolean).join('، ');

const ICONS = {
  ai:'<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M4.6 7.6l2.6 1.5M16.8 14.9l2.6 1.5M4.6 16.4l2.6-1.5M16.8 9.1l2.6-1.5"/>',
  translate:'<path d="M4 5h8M8 5v2c0 3-2 5-4.5 6"/><path d="M6 11c1.5 2.5 3.5 4 6.5 4.5"/><path d="M13 19l3.5-9 3.5 9M14.4 16.2h4.2"/>',
  support:'<path d="M4 13v-1a8 8 0 0116 0v1"/><rect x="3" y="13" width="4" height="6" rx="2"/><rect x="17" y="13" width="4" height="6" rx="2"/><path d="M20 19a4 4 0 01-4 3h-2"/>',
  code:'<path d="M8.5 8.5L4 12l4.5 3.5M15.5 8.5L20 12l-4.5 3.5M13.5 5l-3 14"/>',
  marketing:'<path d="M4 10v4a1 1 0 001 1h2l5 4V5L7 9H5a1 1 0 00-1 1z"/><path d="M16.5 9.2a4 4 0 010 5.6"/>',
  sales:'<path d="M4 19h16"/><path d="M7 15l4-4 3 3 5-6"/>',
  pm:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 11h6M9 15h4"/>',
  data:'<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
  design:'<path d="M12 3l2.6 5.6L21 9.4l-4.4 4.3 1 6.3L12 17l-5.6 3 1-6.3L3 9.4l6.4-.8z"/>',
  hr:'<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0112 0"/><path d="M16 6.5a3 3 0 010 5.8M18 20a5 5 0 00-3-4.6"/>',
  education:'<path d="M3 9l9-4 9 4-9 4-9-4z"/><path d="M7 11v5c0 1.5 2.2 3 5 3s5-1.5 5-3v-5"/>',
  arrow:'<path d="M14 6l-6 6 6 6"/>',
  external:'<path d="M14 5h5v5M19 5l-8 8M18 14v4a2 2 0 01-2 2H7a2 2 0 01-2-2V9a2 2 0 012-2h4"/>',
  check:'<path d="M4.5 12.5l4.5 4.5L19.5 6.5"/>',
  menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',
  briefcase:'<rect x="3" y="7.5" width="18" height="12" rx="2.5"/><path d="M9 7.5V6a2 2 0 012-2h2a2 2 0 012 2v1.5M3 12.5h18"/>',
  flag:'<path d="M5 21V4M5 4h9l-1 3 1 3H5"/><path d="M5 10h8"/>',
  pin:'<path d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  search:'<circle cx="11" cy="11" r="6.6"/><path d="M15.8 15.8l4.7 4.7"/>',
  sun:'<circle cx="12" cy="12" r="4.1"/><path d="M12 2.8v2.1M12 19.1v2.1M2.8 12h2.1M19.1 12h2.1M5.5 5.5l1.5 1.5M17 17l1.5 1.5M18.5 5.5L17 7M7 17l-1.5 1.5"/>',
  moon:'<path d="M20.4 14.3A8.6 8.6 0 019.7 3.6a8.6 8.6 0 1010.7 10.7z"/>',
  bookmark:'<path d="M6.5 4h11a1 1 0 011 1v15.5l-6.5-4.4L5.5 20.5V5a1 1 0 011-1z"/>',
};
const renderIntroBody = (blocks) => blocks.map((b) => (typeof b === 'string'
  ? `<p>${rich(b)}</p>`
  : `<h3>${rich(b.h)}</h3><ul>${b.items.map((i) => `<li>${rich(i)}</li>`).join('')}</ul>`)).join('\n');
const icon = (k, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] || ''}</svg>`;


/* ---------------- language chrome ---------------- */
const CHROME = {
  ar: {
    lang: 'ar', dir: 'rtl', ogLocale: 'ar_AR',
    skip: 'تجاوز إلى المحتوى',
    brandSmall: 'وظائف عن بعد بالعربي',
    navAria: 'التنقل الرئيسي',
    cta: 'تصفح الوظائف', ctaHref: '/jobs/',
    nav: [['/jobs/', 'الوظائف', 'jobs'], ['/categories/', 'الأقسام', 'categories'], ['/countries/', 'الدول', 'countries'], ['/guides/', 'أدلة', 'guides'], ['/trust/', 'كيف نتحقق', 'trust'], ['/companies/', 'للشركات', 'companies'], ['/about/', 'عن الموقع', 'about']],
    theme: 'تبديل إلى الوضع الليلي', menu: 'القائمة', contact: 'تواصل معنا',
    footer: {
      browse: 'تصفح', info: 'معلومات',
      allJobs: 'كل الوظائف', categories: 'الأقسام', countries: 'الدول', fresh: 'أُضيفت هذا الشهر',
      guides: 'أدلة العمل عن بعد', about: 'عن الموقع', employers: 'للشركات: انشر وظيفة',
      trust: 'كيف نتحقق من الوظائف', editorial: 'سياسة التحرير', contact: 'تواصل معنا',
      privacy: 'سياسة الخصوصية', terms: 'شروط الاستخدام',
      rights: 'جميع الحقوق محفوظة.', updated: 'آخر تحديث للوظائف', openJobs: 'وظيفة مفتوحة',
      cookieSettings: 'إعدادات ملفات تعريف الارتباط'
    },
    consent: {
      aria: 'ملفات تعريف الارتباط', title: 'ملفات تعريف الارتباط',
      body: 'نستخدم Google Analytics لمعرفة الصفحات الأكثر زيارة وتحسين المحتوى. يمكنك الموافقة أو الرفض، والموقع يعمل في الحالتين.',
      details: 'التفاصيل', detailsHref: '/privacy/', accept: 'موافق', decline: 'رفض'
    },
    switchHref: '/en/', switchLabel: 'English'
  },
  en: {
    lang: 'en', dir: 'ltr', ogLocale: 'en_US',
    skip: 'Skip to content',
    brandSmall: 'Remote jobs',
    navAria: 'Main navigation',
    cta: 'Browse', ctaHref: '/en/jobs/',
    nav: [['/en/jobs/', 'Jobs', 'jobs'], ['/en/categories/', 'Categories', 'categories'], ['/en/countries/', 'Countries', 'countries'], ['/en/guides/', 'Guides', 'guides'], ['/en/about/', 'About', 'about'], ['/en/trust/', 'Verification', 'trust'], ['/en/editorial/', 'Editorial policy', 'editorial'], ['/en/contact/', 'Contact', 'contact']],
    theme: 'Switch theme', menu: 'Menu', contact: 'Contact',
    footer: {
      browse: 'Browse', info: 'Information',
      allJobs: 'All jobs', categories: 'Categories', countries: 'Countries', fresh: 'Added this month',
      guides: 'Remote work guides', about: 'About', trust: 'How we verify jobs', editorial: 'Editorial policy', contact: 'Contact',
      privacy: 'Privacy policy', terms: 'Terms of use',
      rights: 'All rights reserved.', updated: 'Jobs last updated', openJobs: 'open jobs',
      cookieSettings: 'Cookie settings'
    },
    consent: {
      aria: 'Cookies', title: 'Cookies',
      body: 'We use Google Analytics to see which pages get read and to improve the content. You can accept or decline; the site works either way.',
      details: 'Details', detailsHref: '/en/about/', accept: 'Accept', decline: 'Decline'
    },
    switchHref: '/', switchLabel: 'العربية'
  }
};

/* ---------------- layout ---------------- */
function layout({ title, description, canonical, content, active = '', jsonLd = [], noindex = false, ogType = 'website', lang = 'ar', alt = null }) {
  const t = CHROME[lang];
  const nav = t.nav;
  const navHtml = nav.map(([href, label, key]) => `<a href="${href}"${active === key ? ' class="is-active"' : ''}>${label}</a>`).join('');
  const ld = jsonLd.map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n');
  const gaId = site.ga4MeasurementId ? String(site.ga4MeasurementId).trim() : '';
  const ga = /^G-[A-Z0-9]+$/i.test(gaId)
    ? `<meta name="ga4-id" content="${esc(gaId)}">
<script>(function(){window.__fbGa=function(){var m=document.querySelector('meta[name="ga4-id"]');if(!m||window.__fbGaLoaded)return;var id=m.content;if(!/^G-[A-Z0-9]+$/i.test(id))return;window.__fbGaLoaded=1;var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(id);document.head.appendChild(s);window.dataLayer=window.dataLayer||[];window.gtag=function(){dataLayer.push(arguments)};gtag('js',new Date());gtag('config',id)};try{if(localStorage.getItem('remotik-consent')==='granted')window.__fbGa()}catch(e){}})();</script>`
    : '';
  const consentBanner = ga
    ? `<div class="cookie-banner" id="cookieBanner" role="dialog" aria-label="${t.consent.aria}" hidden>
  <div class="wrap cookie-inner">
    <div class="cookie-text">
      <b>${t.consent.title}</b>
      <p>${t.consent.body} <a href="${t.consent.detailsHref}">${t.consent.details}</a></p>
    </div>
    <div class="cookie-actions">
      <button type="button" class="btn btn-primary" data-consent="granted">${t.consent.accept}</button>
      <button type="button" class="btn btn-ghost" data-consent="denied">${t.consent.decline}</button>
    </div>
  </div>
</div>`
    : '';
  const ads = site.adsense && site.adsense.enabled && site.adsense.publisherId
    ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(site.adsense.publisherId)}" crossorigin="anonymous"></script>`
    : '';
  return `<!doctype html>
<html lang="${t.lang}" dir="${t.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
${alt ? `<link rel="alternate" hreflang="${t.lang}" href="${esc(canonical)}">
<link rel="alternate" hreflang="${lang === 'ar' ? 'en' : 'ar'}" href="${esc(alt)}">
<link rel="alternate" hreflang="x-default" href="${esc(lang === 'ar' ? canonical : alt)}">` : ''}
${noindex ? '<meta name="robots" content="noindex,follow">' : '<meta name="robots" content="index,follow,max-image-preview:large">'}
<meta name="google-site-verification" content="HWdgNL0jjASFAlMKYxsyuP8raM5-BViZSgxO8cwlQZk">
<meta name="theme-color" content="#0B1115">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:locale" content="${t.ogLocale}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta name="twitter:card" content="summary">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="${esc(site.name)}" href="${url('/feed.xml')}">
<link rel="preload" href="/assets/fonts/plex-ar-400-arabic.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/plex-ar-700-arabic.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/plex-ar-500-arabic.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/plex-ar-600-arabic.woff2" as="font" type="font/woff2" crossorigin>
<style>html{background:#0B1115}html[data-theme="light"]{background:#F6FAF8}</style>
<script>(function(){var d=document.documentElement,s=null;try{s=localStorage.getItem('remotik-theme')}catch(e){}d.setAttribute('data-theme',(s==='light'||s==='dark')?s:'dark')})();</script>
<link rel="stylesheet" href="/assets/fonts/fonts.css">
<link rel="stylesheet" href="/assets/styles.css?v=${ASSET_V}">
${ads}
${ga}
${ld}
</head>
<body>
<a class="skip" href="#main">${t.skip}</a>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="${lang === 'ar' ? '/' : '/en/'}">
      <span class="brand-mark">${icon('briefcase')}</span>
      <span>${esc(site.name)}<small>${t.brandSmall}</small></span>
    </a>
    <nav class="nav" aria-label="${t.navAria}">${navHtml}</nav>
    <a class="btn btn-primary header-cta" href="${t.ctaHref}">${t.cta}</a>
    <div class="header-tools">
      <a class="lang-switch" href="${t.switchHref}" hreflang="${lang === 'ar' ? 'en' : 'ar'}" lang="${lang === 'ar' ? 'en' : 'ar'}">${t.switchLabel}</a>
      <button class="theme-toggle" type="button" aria-label="${t.theme}" title="${t.theme}" aria-pressed="false">${icon('sun', 'ic-sun')}${icon('moon', 'ic-moon')}</button>
      <button class="menu-toggle" type="button" aria-label="${t.menu}" aria-expanded="false" aria-controls="mobileNav">${icon('menu')}</button>
    </div>
  </div>
  <div class="mobile-nav" id="mobileNav">${navHtml}${lang === 'ar' ? `<a href="/contact/">${t.contact}</a>` : ''}</div>
</header>
<main id="main">
${content}
</main>
<footer class="site-footer">
  <div class="wrap">
    <div class="footer-grid">
      <div>
        <a class="brand" href="${lang === 'ar' ? '/' : '/en/'}"><span class="brand-mark">${icon('briefcase')}</span><span>${esc(site.name)}<small>${t.brandSmall}</small></span></a>
        <p style="margin-top:12px">${esc(lang === 'ar' ? site.description : en.home.description)}</p>
      </div>
      <div class="footer-col">
        <b>${t.footer.browse}</b>
        <a href="${t.ctaHref}">${t.footer.allJobs}</a>
        <a href="${lang === 'ar' ? '/categories/' : '/en/categories/'}">${t.footer.categories}</a>
        <a href="${lang === 'ar' ? '/countries/' : '/en/countries/'}">${t.footer.countries}</a>
        <a href="${lang === 'ar' ? '/jobs/?fresh=1' : '/en/jobs/?fresh=1'}">${t.footer.fresh}</a>
      </div>
      <div class="footer-col">
        <b>${t.footer.info}</b>
        <a href="${lang === 'ar' ? '/guides/' : '/en/guides/'}">${t.footer.guides}</a>
        <a href="${lang === 'ar' ? '/about/' : '/en/about/'}">${t.footer.about}</a>
        <a href="${lang === 'ar' ? '/companies/' : '/en/companies/'}">${t.footer.employers}</a>
        <a href="${lang === 'ar' ? '/trust/' : '/en/trust/'}">${t.footer.trust}</a>
        <a href="${lang === 'ar' ? '/editorial/' : '/en/editorial/'}">${t.footer.editorial}</a>
        <a href="${lang === 'ar' ? '/contact/' : '/en/contact/'}">${t.footer.contact}</a>
        <a href="${lang === 'ar' ? '/privacy/' : '/en/privacy/'}">${t.footer.privacy}</a>
        <a href="${lang === 'ar' ? '/terms/' : '/en/terms/'}">${t.footer.terms}</a>
      </div>
    </div>
    <div class="footer-bottom">
      <span>© ${new Date().getFullYear()} ${esc(site.name)} — ${t.footer.rights}</span>
      <span>${t.footer.updated}: ${lang === 'en' ? enFmtDate(TODAY) : fmtDate(TODAY)} · ${open.length} ${t.footer.openJobs}${ga ? ` · <button type="button" class="link-btn" id="cookieSettings">${t.footer.cookieSettings}</button>` : ''}</span>
    </div>
  </div>
</footer>
${consentBanner}
<script src="/assets/app.js?v=${ASSET_V}" defer></script>
</body>
</html>`;
}

/* ---------------- components ---------------- */
function jobCard(j) {
  const c = catOf(j.category);
  const sal = salaryShort(j);
  const salFull = salaryLine(j) || '';
  const badges = `${isFeatured(j) ? '<span class="chip chip-featured">مميزة</span>' : ''}${isFreshAdd(j) ? '<span class="chip chip-new">جديدة</span>' : (isLongOpen(j) ? '<span class="chip chip-long">مفتوح منذ فترة</span>' : '')}`;
  return `<article class="job-card">
  <div class="job-card-top">
    <h3><a href="/jobs/${j.slug}/">${esc(j.titleAr)}</a></h3>
    ${companyMark(j.company)}
  </div>
  <div class="job-card-sub">
    <span class="company">${esc(j.company)}</span>
    ${badges ? `<span class="badges">${badges}</span>` : ''}
  </div>
  <div class="tags">
    <span class="chip chip-accent">${esc(c.name)}</span>
    <span class="chip">${esc(j.typeAr)}</span>
    <span class="chip">${esc(levelOf(j.level).name)}</span>
  </div>
  <div class="foot">
    <span class="foot-loc">${icon('pin')} ${esc(scopeLabel(j))}</span>
    ${sal ? `<span class="foot-salary" title="${esc(salFull)}">${esc(sal)}</span>` : (hasTextSalary(j) ? `<span class="foot-salary foot-salary-text" title="${esc(salFull)}">${SAL_TEXT_LABEL_AR}</span>` : '')}
    <span class="foot-date">${dateLabel(j.datePosted)}</span>
    <span class="foot-check" title="آخر مراجعة للإعلان">✓ روجعت ${fmtDayMonth(j.lastReviewed)}</span>
    <button type="button" class="save-btn" data-save="${esc(j.slug)}" aria-pressed="false" aria-label="حفظ الوظيفة" title="حفظ الوظيفة">${icon('bookmark')}</button>
  </div>
</article>`;
}

function jobItem(j) {
  const attrs = [
    `data-slug="${esc(j.slug)}"`,
    `data-cat="${esc(j.category)}"`,
    `data-country="${esc(countrySlugsOf(j).join(' '))}"`,
    `data-level="${esc(j.level)}"`,
    `data-type="${esc(j.employmentType)}"`,
    `data-salary="${j.salary ? '1' : '0'}"`,
    `data-date="${esc(j.datePosted)}"`,
    `data-search="${esc([j.titleAr, j.titleEn, j.company, j.typeAr, j.locationAr, catOf(j.category).name, levelOf(j.level).name, j.tags.join(' ')].join(' ').toLowerCase())}"`,
  ].join(' ');
  return `<div class="job-item" ${attrs}>${jobCard(j)}</div>`;
}

function catCard(c) {
  const n = countIn(c.slug);
  return `<a class="cat-card" href="/categories/${c.slug}/">
  <span class="cat-icon">${icon(c.icon)}</span>
  <b>${esc(c.name)}</b>
  <span>${jobsCountAr(n)}</span>
</a>`;
}

function breadcrumbs(items) {
  const parts = items.map(([href, label], i) => i === items.length - 1
    ? `<span aria-current="page">${esc(label)}</span>` : `<a href="${href}">${esc(label)}</a>`);
  return `<nav class="crumbs wrap" aria-label="مسار التنقل">${parts.join('<span class="sep">/</span>')}</nav>`;
}
function breadcrumbLd(items) {
  return { '@context':'https://schema.org', '@type':'BreadcrumbList',
    itemListElement: items.map(([href, label], i) => ({ '@type':'ListItem', position:i+1, name:label, item:url(href) })) };
}
function reportLink(j) {
  if (site.contactEmail) {
    const subject = encodeURIComponent(`إبلاغ عن إعلان: ${j.titleAr} (${j.company})`);
    const body = encodeURIComponent(`الإعلان: ${url(`/jobs/${j.slug}/`)}\nالسبب: `);
    return `<a class="report-link" href="mailto:${esc(site.contactEmail)}?subject=${subject}&amp;body=${body}">${icon('flag')} أبلغ عن هذا الإعلان</a>`;
  }
  return `<a class="report-link" href="/contact/?report=${esc(j.slug)}">${icon('flag')} أبلغ عن هذا الإعلان</a>`;
}

/* ---------------- filters ---------------- */
const TYPE_LABELS = [['FULL_TIME','دوام كامل'],['PART_TIME','دوام جزئي'],['CONTRACTOR','عقد حر'],['TEMPORARY','مؤقت'],['INTERN','تدريب']];
function filterBar() {
  const builtCountries = countries.filter((c) => c.built);
  return `<form class="filterbar" id="filterForm" role="search" aria-label="تصفية الوظائف">
  <div class="field field-wide">
    <label for="f-q">بحث</label>
    <input id="f-q" name="q" type="search" placeholder="اسم الوظيفة أو الشركة" autocomplete="off">
  </div>
  <button type="button" class="filters-toggle" id="filtersToggle" aria-expanded="false" aria-controls="filterFields">
    <span>الفلاتر: المجال والدولة والخبرة</span>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
  </button>
  <div class="filter-fields" id="filterFields">
  <div class="field">
    <label for="f-cat">المجال</label>
    <select id="f-cat" name="cat"><option value="">كل المجالات</option>
      ${categories.map((c) => `<option value="${c.slug}">${esc(c.name)}</option>`).join('')}
    </select>
  </div>
  <div class="field">
    <label for="f-country">الدولة</label>
    <select id="f-country" name="country"><option value="">كل الدول</option>
      ${builtCountries.map((c) => `<option value="${c.slug}">${esc(c.name)}</option>`).join('')}
    </select>
  </div>
  <div class="field">
    <label for="f-level">الخبرة</label>
    <select id="f-level" name="level"><option value="">كل المستويات</option>
      ${levels.map((l) => `<option value="${l.key}">${esc(l.name)}</option>`).join('')}
    </select>
  </div>
  <div class="field">
    <label for="f-type">نوع العمل</label>
    <select id="f-type" name="type"><option value="">كل الأنواع</option>
      ${TYPE_LABELS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
    </select>
  </div>
  <div class="toggles">
    <button type="button" class="toggle" data-toggle="salary" aria-pressed="false">معلنة الراتب</button>
    <button type="button" class="toggle" data-toggle="fresh" aria-pressed="false">أُضيفت هذا الشهر</button>
    <a class="toggle" href="/jobs/?saved=1">الوظائف المحفوظة</a>
    <a class="toggle toggle-reset" href="/jobs/">مسح الفلاتر</a>
  </div>
  </div>
</form>`;
}



/* Telegram subscribe band: the only honest "come back" hook on a static site */
const TG_HANDLE = 'FibeitakJobsBot';
const TG_URL = `https://t.me/${TG_HANDLE}`;
function subscribeBand(lang) {
  const ar = lang === 'ar';
  return `<section class="subscribe"><div class="wrap subscribe-inner">
  <div class="sub-copy">
    <b>${ar ? 'وظائف جديدة كل يوم على تليجرام' : 'New jobs every day on Telegram'}</b>
    <p>${ar
      ? 'يرسل البوت الوظائف المضافة حديثاً مرة واحدة يومياً، بلا رسائل أخرى. لا حاجة إلى بريد إلكتروني ولا حساب على الموقع.'
      : 'The bot sends newly added jobs once a day and nothing else. No email address and no account on the site are needed.'}</p>
  </div>
  <div class="sub-actions">
    <a class="btn btn-primary" href="${TG_URL}" target="_blank" rel="noopener">${ar ? 'افتح البوت على تليجرام' : 'Open the bot on Telegram'}</a>
    <span class="sub-handle" dir="ltr">@${TG_HANDLE}</span>
  </div>
</div></section>`;
}

/* compact country + category entry points for the homepage */
function browseStrip(lang) {
  const ar = lang === 'ar';
  const built = countries.filter((c) => c.built);
  const cats = categories.filter((c) => countIn(c.slug) > 0);
  const cItem = (c) => `<a class="strip-chip" href="${ar ? '' : '/en'}/countries/${c.slug}/"><span class="strip-flag" aria-hidden="true">${c.flag || '🌍'}</span><span>${esc(ar ? c.name : (en.countries[c.slug] || c.name))}</span><b>${jobsForCountry(c.slug).length}</b></a>`;
  const kItem = (c) => `<a class="strip-chip" href="${ar ? '' : '/en'}/categories/${c.slug}/"><span class="strip-ic">${icon(c.icon)}</span><span>${esc(ar ? c.name : enCat(c.slug).name)}</span><b>${countIn(c.slug)}</b></a>`;
  return `<section class="browse-strip"><div class="wrap">
  <div class="strip-group">
    <span class="strip-label">${ar ? 'تصفح حسب الدولة' : 'Browse by country'}</span>
    <div class="strip-items">${built.map(cItem).join('')}</div>
  </div>
  <div class="strip-group">
    <span class="strip-label">${ar ? 'تصفح حسب المجال' : 'Browse by category'}</span>
    <div class="strip-items">${cats.map(kItem).join('')}</div>
  </div>
</div></section>`;
}

/* ---------------- home ---------------- */
function homePage() {
  const newest = open.slice(4, 10);
  const visibleCats = categories.filter((c) => countIn(c.slug) > 0);
  const body = `
<section class="hero"><div class="wrap hero-inner">
  <span class="eyebrow"><span class="dot"></span>آخر تحديث: ${fmtDate(TODAY)} · ${open.length} وظيفة مفتوحة</span>
  <h1>اعثر على وظيفتك عن بُعد</h1>
  <p class="lead">Remotik ينشر وظائف عن بعد موثّقة بالعربي: نفتح رابط التقديم الأصلي، نتأكد أن الإعلان ما زال مفتوحاً، ونكتب لكل وظيفة ملخصاً بالعربي يوضح المهام والمتطلبات ومستوى الخبرة والدول المؤهلة. <strong>لا إعلانات منتهية، ولا رواتب مخترعة.</strong></p>
  <form class="search search-adv" action="/jobs/" method="get" role="search">
    <label for="q" class="visually-hidden">ابحث في الوظائف</label>
    <input id="q" name="q" type="search" placeholder="ابحث: دعم فني، ترجمة، تصميم…" autocomplete="off">
    <select name="cat" aria-label="المجال"><option value="">كل المجالات</option>${categories.map((c) => `<option value="${c.slug}">${esc(c.name)}</option>`).join('')}</select>
    <select name="country" aria-label="الدولة"><option value="">كل الدول</option>${countries.filter((c) => c.built).map((c) => `<option value="${c.slug}">${esc(c.name)}</option>`).join('')}</select>
    <select name="type" aria-label="نوع العمل"><option value="">كل الأنواع</option>${TYPE_LABELS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
    <button class="btn btn-primary" type="submit">ابحث</button>
  </form>
  <div class="quickfilters">
    <a class="qf" href="/jobs/?level=none">بدون خبرة</a>
    <a class="qf" href="/jobs/?country=worldwide">من أي مكان</a>
    <a class="qf" href="/jobs/?salary=1">الراتب معلن</a>
    <a class="qf" href="/jobs/?fresh=1">أُضيفت حديثاً</a>
  </div>
  <div class="stats">
    <span><b>${open.length}</b> وظيفة مفتوحة</span>
    <span><b>${visibleCats.length}</b> أقسام</span>
    <span><b>${new Set(open.map((j) => j.company)).size}</b> شركات</span>
    <span><b>${open.filter((j) => j.scope === 'worldwide').length}</b> من أي مكان</span>
  </div>
</div></section>
${subscribeBand('ar')}
${browseStrip('ar')}

${featured.length ? `<section class="section"><div class="wrap">
  <div class="section-head">
    <div><div class="label">أُضيفت حديثاً</div><h2>أحدث الوظائف المضافة</h2><p>أحدث ما نُشر على الموقع، وكل إعلان منها مُراجَع في التاريخ المكتوب على الكارت.</p></div>
    <a class="link-more" href="/jobs/">كل الوظائف ${icon('arrow')}</a>
  </div>
  <div class="job-grid">${featured.map(jobCard).join('\n')}</div>
</div></section>` : ''}

<section class="section"><div class="wrap">
  <div class="section-head">
    <div><div class="label">أُضيفت حديثاً</div><h2>أحدث الوظائف</h2></div>
    <a class="link-more" href="/jobs/">كل الوظائف ${icon('arrow')}</a>
  </div>
  <div class="job-grid">${newest.map(jobCard).join('\n')}</div>
  <div style="margin-top:22px"><a class="btn btn-ghost" href="/jobs/">تصفح كل الوظائف (${open.length})</a></div>
</div></section>

<section class="section"><div class="wrap">
  <div class="section-head">
    <div><div class="label">ابحث حسب مجالك</div><h2>الأقسام</h2>
    <p>الوظائف مقسمة بحسب نوع الشغل، لأن الباحث عن دعم فني لا يبحث بنفس كلمات المترجم.</p></div>
    <a class="link-more" href="/categories/">كل الأقسام ${icon('arrow')}</a>
  </div>
  <div class="cat-grid">${visibleCats.map(catCard).join('\n')}</div>
</div></section>

<section class="section"><div class="wrap">
  <div class="section-head">
    <div><div class="label">ابحث حسب الدولة</div><h2>وظائف عن بعد حسب الدولة</h2>
    <p>الوظائف مقسمة حسب الدولة التي تقبل التقديم منها، مع تنبيه واضح للوظائف التي تقبل من أي مكان في العالم.</p></div>
    <a class="link-more" href="/countries/">كل الدول ${icon('arrow')}</a>
  </div>
  <div class="country-grid">${countries.filter((c) => c.built).map((c) => `<a class="country-card" href="/countries/${c.slug}/"><b>${esc(c.name)}</b><span>${jobsCountAr(jobsForCountry(c.slug).length)}</span></a>`).join('\n')}</div>
</div></section>

${guides.length ? `<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label">قبل ما تقدم</div><h2>أدلة عملية</h2><p>أدلة قصيرة تجيب على الأسئلة التي تتكرر قبل التقديم على أول وظيفة عن بعد.</p></div><a class="link-more" href="/guides/">كل الأدلة ${icon('arrow')}</a></div>
  <div class="guide-cards">${[...guides].sort((a, b) => (a.updated < b.updated ? 1 : -1)).slice(0, 3).map((g) => `<a class="guide-card" href="/guides/${g.slug}/"><b>${esc(g.title)}</b><p>${esc(g.description)}</p><span class="link-more">اقرأ الدليل ${icon('arrow')}</span></a>`).join('\n')}</div>
</div></section>` : ''}

<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label">قبل ما تقدم</div><h2>كيف نختار الوظائف</h2><p>ثلاث خطوات نقوم بها قبل أن يظهر أي إعلان على الموقع.</p></div><a class="link-more" href="/trust/">التفاصيل ${icon('arrow')}</a></div>
  <div class="steps">
    <div class="step"><div class="num">1</div><b>نتحقق من الرابط</b><p>نفتح رابط التقديم ونتأكد أن الإعلان موجود فعلاً على صفحة توظيف الشركة أو منصة معروفة، وليس إعلاناً محذوفاً.</p></div>
    <div class="step"><div class="num">2</div><b>نكتب بالعربي</b><p>نقرأ الإعلان الأصلي ونكتب ملخصاً ومتطلبات ومستوى الخبرة بلغتنا، بدل نسخ النص الإنجليزي كما هو.</p></div>
    <div class="step"><div class="num">3</div><b>نراجع دورياً</b><p>نعيد فحص الروابط، ونحذف الإعلان من الموقع إذا أُغلق، ونذكر تاريخ آخر مراجعة على كل صفحة.</p></div>
  </div>
</div></section>

<section class="section"><div class="wrap">
  <div class="trustband">
    <div class="trust-item">${icon('check')}<b>مصدر معلن</b><span>كل إعلان يذكر من أين جاء، ورابط الإعلان الأصلي ظاهر في الصفحة.</span></div>
    <div class="trust-item">${icon('check')}<b>تاريخ مراجعة</b><span>تاريخ النشر وتاريخ آخر مراجعة مكتوبان، بلا ادعاءات تحقق وهمية.</span></div>
    <div class="trust-item">${icon('check')}<b>مجاني للباحثين</b><span>لا نطلب فلوساً من الباحث عن عمل، ولا نتوسط في التوظيف.</span></div>
    <div class="trust-item">${icon('flag')}<b>إبلاغ سهل</b><span>زر إبلاغ في كل صفحة وظيفة، ونراجع البلاغ ونحذف الإعلان إن ثبت خطؤه.</span></div>
  </div>
</div></section>`;
  return layout({
    title: `وظائف عن بعد بالعربي — محدَّثة يومياً | ${site.name}`,
    description: `${site.description} ${open.length} وظيفة مفتوحة الآن في ${arFieldNoun(visibleCats.length)}.`,
    canonical: url('/'),
    alt: url('/en/'),
    content: body,
    jsonLd: [
      { '@context':'https://schema.org', '@type':'WebSite', name: site.name, url: site.baseUrl, inLanguage: 'ar', description: site.description,
        potentialAction: { '@type':'SearchAction', target: { '@type':'EntryPoint', urlTemplate: url('/jobs/?q={search_term_string}') }, 'query-input':'required name=search_term_string' } },
      { '@context':'https://schema.org', '@type':'Organization', name: site.name, url: site.baseUrl, description: site.description },
    ],
  });
}

/* ---------------- all jobs ---------------- */
function jobsIndexPage() {
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>وظائف عن بعد مفتوحة الآن</h1>
    <p>${open.length} وظيفة عن بعد مفتوحة الآن، مرتبة من الأحدث. استخدم الفلاتر للوصول لما يناسبك، أو <a href="/categories/" class="inline-link">تصفح حسب المجال</a>.</p>
    <p class="muted-note" style="margin-top:10px">كل وظيفة هنا لها صفحة عربية مستقلة فيها المهام والمتطلبات والدول المؤهلة وتاريخ آخر مراجعة، ورابط التقديم الأصلي على موقع الشركة. نحدّث القائمة يومياً ونحذف الإعلان إذا أُغلق.</p>
  </div>
  ${filterBar()}
  <p class="count-line" id="countLine" aria-live="polite">${open.length} وظيفة</p>
  <p class="clear-filters"><button type="button" class="link-btn" id="clearFilters" hidden>مسح الفلاتر وعرض كل الوظائف</button></p>
  <div class="job-grid" id="jobGrid">
    ${open.map(jobItem).join('\n')}
  </div>
  <div class="empty" id="emptyState" hidden>
    <span class="empty-icon">${icon('search')}</span>
    <b>لا توجد وظيفة مطابقة لهذه الفلاتر</b>
    <p>جرّب توسيع البحث: احذف الدولة أو مستوى الخبرة، أو ابدأ من أحد هذه الاقتراحات.</p>
    <div class="empty-sugg">
      <a class="strip-chip" href="/jobs/">كل الوظائف</a>
      <a class="strip-chip" href="/jobs/?country=worldwide">من أي مكان في العالم</a>
      <a class="strip-chip" href="/jobs/?level=none">بدون خبرة سابقة</a>
      <a class="strip-chip" href="/categories/">تصفح حسب المجال</a>
    </div>
  </div>
  <div class="section">
    <div class="section-head"><div><div class="label">اختصارات</div><h2>تصفح حسب المستوى</h2></div></div>
    <div class="cat-grid">${levels.map((l) => `<a class="cat-card" href="/levels/${l.slug}/"><span class="cat-icon">${icon('clock')}</span><b>${esc(l.name)}</b><span>${jobsForLevel(l.key).length} وظيفة</span></a>`).join('')}</div>
  </div>
</div>`;
  return layout({
    title: `وظائف عن بعد مفتوحة الآن | ${site.name}`,
    description: `${open.length} وظيفة عن بعد مفتوحة الآن للناطقين بالعربية في ${arFieldNoun(categories.length)}: دعم فني، ترجمة، تصميم، برمجة، تسويق، مبيعات، وموارد بشرية. مع فلترة حسب الدولة ومستوى الخبرة.`,
    canonical: url('/jobs/'),
    alt: url('/en/jobs/'),
    content: body,
    active: 'jobs',
    jsonLd: [
      { '@context':'https://schema.org', '@type':'CollectionPage', name:'كل الوظائف', url: url('/jobs/'), inLanguage:'ar',
        mainEntity: { '@type':'ItemList', numberOfItems: open.length, itemListElement: open.map((j,i)=>({ '@type':'ListItem', position:i+1, url:url(`/jobs/${j.slug}/`), name:j.titleAr })) } },
      breadcrumbLd([['/', 'الرئيسية'], ['/jobs/', 'كل الوظائف']]),
    ],
  });
}

/* ---------------- single job ---------------- */
function jobPage(j) {
  const c = catOf(j.category);
  const lv = levelOf(j.level);
  const co = companies[j.company] || {};
  const sal = salaryLine(j);
  const isClosed = j.status === 'closed';
  // وظائف تانية من نفس الشركة: بتفيد الزائر اللي عاجبته الشركة نفسها
  const sameCompany = open.filter((x) => x.company === j.company && x.slug !== j.slug).slice(0, 3);
  const sameSlugs = new Set(sameCompany.map((x) => x.slug));
  const related = open.filter((x) => x.category === j.category && x.slug !== j.slug && !sameSlugs.has(x.slug)).slice(0, 3);
  const primaryCountry = (() => {
    const slugs = countrySlugsOf(j).filter((s) => s !== 'worldwide');
    if (!slugs.length) return null;
    const cc = countries.find((x) => x.slug === slugs[0]);
    return cc && cc.built ? cc : null;
  })();
  const nearby = primaryCountry
    ? open.filter((x) => x.slug !== j.slug && !related.includes(x) && !sameCompany.some((s) => s.slug === x.slug) && countrySlugsOf(x).includes(primaryCountry.slug)).slice(0, 3)
    : [];
  const descHtml = [
    `<p>${esc(j.summary)}</p>`,
    `<h3>المهام</h3><ul>${j.responsibilities.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`,
    `<h3>المتطلبات</h3><ul>${j.requirements.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`,
    (j.niceToHave && j.niceToHave.length) ? `<h3>يفضَّل أن يكون لديك</h3><ul>${j.niceToHave.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '',
  ].join('');
  const posting = {
    '@context':'https://schema.org', '@type':'JobPosting',
    title: j.titleAr, description: descHtml,
    identifier: { '@type':'PropertyValue', name: j.company, value: j.slug },
    datePosted: j.datePosted,
    dateModified: j.lastReviewed,
    employmentType: j.employmentType,
    hiringOrganization: { '@type':'Organization', name: j.company },
    jobLocationType: 'TELECOMMUTE',
    applicantLocationRequirements: j.countries.map((n) => ({ '@type':'Country', name: n })),
    directApply: false,
    url: url(`/jobs/${j.slug}/`),
  };
  if (j.companyUrl) posting.hiringOrganization.sameAs = j.companyUrl;
  if (j.validThrough) posting.validThrough = j.validThrough;
  if (j.salary && j.salary.min && j.salary.max) {
    posting.baseSalary = { '@type':'MonetaryAmount', currency: j.salary.currency || 'USD',
      value: { '@type':'QuantitativeValue', minValue: j.salary.min, maxValue: j.salary.max, unitText: j.salary.period || 'MONTH' } };
  }
  const body = `
${breadcrumbs([['/', 'الرئيسية'], ['/jobs/', 'كل الوظائف'], [`/categories/${c.slug}/`, c.name], [null, j.titleAr]])}
<div class="wrap">
  ${isClosed ? `<div class="banner-closed"><b>هذا الإعلان أُغلق.</b> لم يعد متاحاً للتقديم، وأزلناه من قوائم الوظائف. <a href="/categories/${c.slug}/">شوف وظائف ${esc(c.name)} المفتوحة</a>.</div>` : ''}
  <div class="job-head">
    <div class="job-co">
      ${companyMark(j.company)}
      <span class="job-co-name">${esc(j.company)}</span>
      ${isFeatured(j) ? '<span class="chip chip-featured">مميزة</span>' : ''}
    </div>
    <h1>${esc(j.titleAr)}</h1>
    <p class="orig">${esc(j.titleEn)}</p>
    <div class="job-meta">
      <a class="chip chip-accent" href="/categories/${c.slug}/">${esc(c.name)}</a>
      <span class="chip">${esc(j.typeAr)}</span>
      <a class="chip" href="/levels/${lv.slug}/">${esc(lv.name)}</a>
      <span class="chip">${esc(scopeLabel(j))}</span>
      ${isClosed ? '' : `<span class="chip chip-verified" title="تاريخ آخر مراجعة للإعلان">آخر مراجعة: ${fmtDate(j.lastReviewed)}</span>`}
      ${sal ? `<span class="chip chip-salary">${esc(sal)}</span>` : ''}
      ${isFeatured(j) ? '<span class="chip chip-featured">مميزة</span>' : ''}
      ${isClosed ? '<span class="chip chip-closed">مغلق</span>' : '<span class="chip chip-open">مفتوح للتقديم</span>'}
    </div>
    ${isClosed ? '' : `<a class="btn btn-primary head-apply" href="${esc(j.applyUrl)}" target="_blank" rel="nofollow noopener">قدّم من موقع الشركة ${icon('external')}</a>`}
  </div>
  <div class="job-body">
    <div class="prose">
      <p class="lede">${esc(j.summary)}</p>
      <h2>المهام</h2>
      <ul>${j.responsibilities.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <h2>المهارات المطلوبة</h2>
      <div class="skilltags">${j.skills.map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div>
      <h2>المتطلبات</h2>
      <ul>${j.requirements.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      ${(j.niceToHave && j.niceToHave.length) ? `<h2>يفضَّل أن يكون لديك</h2><ul>${j.niceToHave.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <h2>الخبرة المطلوبة</h2>
      <p>${esc(j.levelText)} <span class="muted-note">(مستوى ${esc(lv.name)} — تقديرنا بناءً على المتطلبات المعلنة في الإعلان)</span></p>
      <h2>الراتب والمميزات</h2>
      ${j.salary ? `<p class="salary-big">${esc(j.salary.text)}</p>` : `<p class="muted-note">الإعلان لا يذكر راتباً. لا نضع تقديرات من عندنا.</p>`}
      ${(j.benefits && j.benefits.length) ? `<ul>${j.benefits.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
      <div class="callout"><b>مناسبة لمين؟</b><p>${esc(j.suits)}</p></div>
      <h2>طريقة التقديم</h2>
      <ol class="apply-steps">
        <li>افتح الإعلان الأصلي من زر «قدّم من موقع الشركة» في أعلى الصفحة، وتأكد إن الرابط بيوصل لصفحة الشركة أو المنصة نفسها.</li>
        <li>قدّم من صفحة الشركة مباشرة. ${esc(site.name)} لا يستقبل السيرة الذاتية ولا يتوسط في التوظيف، وكل مراسلاتك تكون مع الشركة.</li>
        <li>اقرأ شروط الأجر ونوع التعاقد في الإعلان قبل التقديم، خصوصاً لو الوظيفة بعقد أو بالساعة.</li>
        <li>لو الرابط لا يعمل أو الإعلان اتقفل، استخدم رابط البلاغ في نهاية الصفحة وهنراجعه ونشيل الإعلان لو ثبت خطؤه.</li>
      </ol>
      <h2>عن الشركة</h2>
      <div class="company-box">
        ${companyMark(j.company)}
        <div>
          <b>${esc(j.company)}</b>
          <p>${esc(co.about || '')}</p>
          ${j.companyUrl ? `<a href="${esc(j.companyUrl)}" target="_blank" rel="nofollow noopener" class="inline-link">موقع الشركة ${icon('external')}</a>` : ''}
        </div>
      </div>
      <h2>قبل ما تقدم</h2>
      <p>التقديم يتم على موقع الشركة نفسها. ${esc(site.name)} ليس وكيل توظيف ولا طرفاً في العملية، ولا يطلب مالاً من المتقدمين ولا يضمن القبول. اقرأ الإعلان الأصلي كاملاً فهو المرجع الرسمي في الشروط والراتب.</p>
      <h2>روابط مفيدة</h2>
      <ul class="linklist">
        <li><a href="/categories/${c.slug}/">كل وظائف ${esc(c.name)} المفتوحة</a></li>
        <li><a href="/levels/${lv.slug}/">وظائف ${esc(lv.name)} عن بعد</a></li>
        ${countrySlugsOf(j).filter((s) => s !== 'worldwide').map((s) => { const cc = countries.find((x) => x.slug === s); return (cc && cc.built) ? `<li><a href="/countries/${s}/">وظائف عن بعد تقبل التقديم من ${esc(cc.name)}</a></li>` : ''; }).join('')}
        ${(j.level === 'none' || j.level === 'junior') ? '<li><a href="/guides/online-jobs-students-egypt/">شغل أونلاين للطلاب: اللي ينفع مع الدراسة</a></li>' : ''}
        <li><a href="/guides/spot-fake-remote-jobs/">كيف تعرف أن إعلان الوظيفة حقيقي</a></li>
        <li><a href="/guides/remote-cv-guide/">كيف تكتب سيرة ذاتية للعمل عن بعد</a></li>
      </ul>
      <div class="report-row">${reportLink(j)}</div>
    </div>
    <aside class="side">
      ${isClosed ? `<div class="apply-card"><p class="closed-note">أُغلق هذا الإعلان ولم يعد يقبل التقديم.</p><a class="btn btn-ghost btn-block" href="/jobs/">وظائف مفتوحة الآن</a></div>`
      : `<div class="apply-card">
        <a class="btn btn-primary btn-block" href="${esc(j.applyUrl)}" target="_blank" rel="nofollow noopener">قدّم من موقع الشركة ${icon('external')}</a>
        <p class="note">يفتح في تبويب جديد — التقديم على موقع الشركة</p>
        ${linkcheck && linkcheck.checkedOn ? `<p class="note">آخر فحص لكل روابط التقديم على الموقع: ${fmtDate(linkcheck.checkedOn)}</p>` : ''}
        <a class="share-wa" href="https://wa.me/?text=${encodeURIComponent(`${j.titleAr} — ${j.company}\n${url(`/jobs/${j.slug}/`)}`)}" target="_blank" rel="nofollow noopener">شارك الوظيفة على واتساب</a>
      </div>`}
      <div class="verified">${icon('check')} <b>آخر مراجعة للإعلان: ${fmtDate(j.lastReviewed)}</b><br><span class="muted-note">فتحنا الإعلان الأصلي على موقع الشركة وتأكدنا إنه لسه معروض.${linkcheck && linkcheck.checkedOn && linkcheck.checkedOn !== j.lastReviewed ? ` آخر فحص لرابط التقديم: ${fmtDate(linkcheck.checkedOn)}.` : ''}</span></div>
      ${daysAgo(j.datePosted) > 180 ? `<p class="muted-note">نُشر الإعلان في ${fmtDate(j.datePosted)}، وكان لسه متاحاً على موقع الشركة وقت آخر مراجعة. راجع الإعلان الأصلي قبل ما تبعت، لأن الإعلانات القديمة بتتقفل من غير إشعار.</p>` : ''}
      <div class="facts">
        <dl>
          <div class="row"><dt>الشركة</dt><dd>${esc(j.company)}</dd></div>
          <div class="row"><dt>نوع التعاقد</dt><dd>${esc(j.typeAr)}</dd></div>
          <div class="row"><dt>مستوى الخبرة</dt><dd>${esc(lv.name)}</dd></div>
          <div class="row"><dt>المكان</dt><dd>${esc(scopeLabel(j))}</dd></div>
          <div class="row"><dt>الدول المؤهلة</dt><dd>${j.scope === 'worldwide' ? 'أي مكان في العالم' : countryLinks(j)}</dd></div>
          <div class="row"><dt>الأهلية</dt><dd>${esc(j.eligibilityNote)}</dd></div>
          <div class="row"><dt>تاريخ النشر</dt><dd>${fmtDate(j.datePosted)}${daysAgo(j.datePosted) <= 30 ? ` (${dateLabel(j.datePosted)})` : ''}</dd></div>
          <div class="row"><dt>أُضيف للموقع</dt><dd>${fmtDate(j.addedOn)}</dd></div>
          <div class="row"><dt>آخر مراجعة</dt><dd>${fmtDate(j.lastReviewed)}</dd></div>
          ${j.validThrough ? `<div class="row"><dt>ينتهي التقديم</dt><dd>${fmtDate(j.validThrough)}</dd></div>` : ''}
          <div class="row"><dt>المصدر</dt><dd><a href="${esc(j.sourceUrl)}" target="_blank" rel="nofollow noopener" class="inline-link">${esc(j.sourceName)}</a></dd></div>
          <div class="row"><dt>طريقة التقديم</dt><dd>من صفحة الشركة أو المنصة الأصلية، من الزر أعلى الصفحة</dd></div>
          <div class="row"><dt>وجدت مشكلة؟</dt><dd><a class="inline-link" href="mailto:${esc(site.contactEmail)}?subject=${encodeURIComponent('بلاغ عن إعلان: ' + j.titleAr)}&amp;body=${encodeURIComponent(`رابط صفحة الوظيفة: ${url(`/jobs/${j.slug}/`)}\nرابط الإعلان الأصلي: ${j.applyUrl}\n\nالمشكلة (الرابط لا يعمل / الإعلان مغلق / طلب رسوم / معلومات غلط): `)}">بلّغ عن رابط لا يعمل أو معلومات غلط</a></dd></div>
        </dl>
      </div>
    </aside>
  </div>
</div>
${sameCompany.length ? `<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label">وظائف مشابهة</div><h2>وظائف تانية من نفس الشركة</h2></div></div>
  <div class="job-grid">${sameCompany.map(jobCard).join('\n')}</div>
</div></section>` : ''}
${related.length ? `<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label">وظائف مشابهة</div><h2>وظائف أخرى في نفس القسم</h2></div><a class="link-more" href="/categories/${c.slug}/">كل وظائف القسم ${icon('arrow')}</a></div>
  <div class="job-grid">${related.map(jobCard).join('\n')}</div>
</div></section>` : ''}
${nearby.length ? `<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label">وظائف مشابهة</div><h2>وظائف أخرى تقبل التقديم من ${esc(primaryCountry.name)}</h2></div><a class="link-more" href="/countries/${primaryCountry.slug}/">كل وظائف ${esc(primaryCountry.name)} ${icon('arrow')}</a></div>
  <div class="job-grid">${nearby.map(jobCard).join('\n')}</div>
</div></section>` : ''}`;
  return layout({
    title: `${j.titleAr} — ${j.company} | ${site.name}`,
    description: `${j.summary}`.slice(0, 158),
    canonical: url(`/jobs/${j.slug}/`),
    alt: j.summaryEn ? url(`/en/jobs/${j.slug}/`) : null,
    content: body,
    active: 'jobs',
    noindex: isClosed,
    jsonLd: isClosed
      ? [breadcrumbLd([['/', 'الرئيسية'], ['/jobs/', 'كل الوظائف'], [`/jobs/${j.slug}/`, j.titleAr]])]
      : [posting, breadcrumbLd([['/', 'الرئيسية'], ['/jobs/', 'كل الوظائف'], [`/categories/${c.slug}/`, c.name], [`/jobs/${j.slug}/`, j.titleAr]])],
  });
}

/* ---------------- categories ---------------- */
function categoriesPage() {
  const body = `
${breadcrumbs([['/', 'الرئيسية'], [null, 'الأقسام']])}
<div class="wrap">
  <div class="page-head"><h1>الأقسام</h1><p>اختر المجال الذي يهمك واطّلع على الوظائف المفتوحة فيه. الأقسام مبنية على نوع الشغل نفسه، لا على مسمّى الوظيفة.</p></div>
  <div class="section"><div class="cat-grid">${categories.map(catCard).join('\n')}</div></div>
</div>`;
  return layout({
    title: `أقسام وظائف العمل عن بعد | ${site.name}`,
    description: 'أقسام وظائف العمل عن بعد بالعربي: البرمجة، التصميم، التسويق، خدمة العملاء، الكتابة والترجمة، المبيعات، إدارة الأعمال، إدخال البيانات، الموارد البشرية، والتعليم.',
    canonical: url('/categories/'),
    alt: url('/en/categories/'),
    content: body,
    active: 'categories',
    jsonLd: [breadcrumbLd([['/', 'الرئيسية'], ['/categories/', 'الأقسام']])],
  });
}

function categoryPage(c) {
  const list = open.filter((j) => j.category === c.slug);
  const others = categories.filter((x) => x.slug !== c.slug && countIn(x.slug) > 0).slice(0, 4);
  const body = `
${breadcrumbs([['/', 'الرئيسية'], ['/categories/', 'الأقسام'], [null, c.name]])}
<div class="wrap">
  <div class="page-head">
    <h1>وظائف ${esc(c.name)} عن بعد</h1>
    <p>${esc(c.intro)}</p>
    <div class="filters">
      <a class="filter" href="/jobs/">كل الوظائف</a>
      ${categories.filter((x) => countIn(x.slug) > 0).map((x) => `<a class="filter${x.slug === c.slug ? ' is-active' : ''}" href="/categories/${x.slug}/">${esc(x.name)}</a>`).join('')}
    </div>
  </div>
  <p class="count-line">${list.length ? `${jobsCountAr(list.length)} · آخر تحديث ${fmtDate(TODAY)}` : 'لا توجد وظائف مفتوحة في هذا القسم الآن'}</p>
  ${list.length ? `<div class="job-grid">${list.map(jobCard).join('\n')}</div>`
    : `<div class="empty"><span class="empty-icon">${icon('briefcase')}</span><b>لا توجد وظائف مفتوحة في هذا القسم حالياً.</b>
      <p>ننشر فقط الوظائف التي تُعلن صراحةً أنها عن بعد وتقبل التقديم من الدول العربية، ولا نضيف إعلاناً لنملأ الصفحة. ارجع قريباً أو <a href="/contact/">ابعتلنا وظيفة</a> تعرفها.</p></div>`}
  ${c.body && c.body.length ? `<div class="section">
    <div class="section-head"><div><div class="label">قبل ما تقدم</div><h2>عن وظائف ${esc(c.name)} عن بعد</h2></div></div>
    <div class="intro-body">${renderIntroBody(c.body)}</div>
  </div>` : ''}
  <div class="section"><div class="section-head"><div><div class="label">تصفح بطريقة أخرى</div><h2>الدول ومستويات الخبرة</h2></div></div>
    <div class="filters">
      ${countries.filter((x) => x.built && x.slug !== 'worldwide').map((x) => `<a class="filter" href="/countries/${x.slug}/">${esc(x.name)}</a>`).join('')}
      ${levels.map((x) => `<a class="filter" href="/levels/${x.slug}/">${esc(x.name)}</a>`).join('')}
    </div>
    ${guides.length ? `<p class="muted-note" style="margin-top:14px">قبل التقديم: <a href="/guides/spot-fake-remote-jobs/" class="inline-link">كيف تتحقق من الإعلان</a> · <a href="/guides/remote-cv-guide/" class="inline-link">كيف تكتب سيرتك</a> · <a href="/guides/remote-interview-questions/" class="inline-link">أسئلة المقابلة</a></p>` : ''}
  </div>
  ${others.length ? `<div class="section"><div class="section-head"><div><div class="label">أقسام أخرى</div><h2>جرّب مجالاً قريباً</h2></div></div>
  <div class="cat-grid">${others.map(catCard).join('\n')}</div></div>` : ''}
</div>`;
  return layout({
    title: `وظائف ${c.name} عن بعد — تقديم من مصر والخليج | ${site.name}`,
    description: (c.meta || c.intro || '').slice(0, 158),
    canonical: url(`/categories/${c.slug}/`),
    alt: url(`/en/categories/${c.slug}/`),
    content: body,
    active: 'categories',
    noindex: list.length === 0,
    jsonLd: [
      { '@context':'https://schema.org', '@type':'CollectionPage', name: `وظائف ${c.name} عن بعد`, url: url(`/categories/${c.slug}/`), inLanguage:'ar',
        mainEntity: { '@type':'ItemList', numberOfItems: list.length, itemListElement: list.map((j,i)=>({ '@type':'ListItem', position:i+1, url:url(`/jobs/${j.slug}/`), name:j.titleAr })) } },
      breadcrumbLd([['/', 'الرئيسية'], ['/categories/', 'الأقسام'], [`/categories/${c.slug}/`, c.name]]),
    ],
  });
}

/* ---------------- countries ---------------- */
function countriesPage() {
  const built = countries.filter((c) => c.built);
  const body = `
${breadcrumbs([['/', 'الرئيسية'], [null, 'الدول']])}
<div class="wrap">
  <div class="page-head"><h1>وظائف عن بعد حسب الدولة</h1><p>كل دولة لها ظروفها: بعض الشركات تقبل التقديم من أي مكان، وبعضها يشترط الإقامة أو حساباً بنكياً محلياً. اختر دولتك لترى الوظائف التي تقبل التقديم منها.</p></div>
  <div class="section"><div class="cat-grid">
    ${built.map((c) => `<a class="cat-card" href="/countries/${c.slug}/"><span class="cat-icon">${icon('pin')}</span><b>${esc(c.name)}</b><span>${arJobNoun(jobsForCountry(c.slug).length)} تقبل التقديم</span></a>`).join('\n')}
  </div></div>
</div>`;
  return layout({
    title: `وظائف عن بعد حسب الدولة | ${site.name}`,
    description: 'وظائف العمل عن بعد التي تقبل التقديم من مصر والسعودية والإمارات والأردن والمغرب والجزائر، وأي مكان في العالم.',
    canonical: url('/countries/'),
    alt: url('/en/countries/'),
    content: body,
    active: 'countries',
    jsonLd: [breadcrumbLd([['/', 'الرئيسية'], ['/countries/', 'الدول']])],
  });
}

function countryPage(c) {
  const list = jobsForCountry(c.slug);
  const body = `
${breadcrumbs([['/', 'الرئيسية'], ['/countries/', 'الدول'], [null, c.name]])}
<div class="wrap">
  <div class="page-head">
    <h1>وظائف عن بعد تقبل التقديم من ${esc(countryFrom(c))}</h1>
    <p>${esc(c.intro)}</p>
    <div class="filters">
      <a class="filter is-active" href="/countries/${c.slug}/">${esc(c.name)}</a>
      ${countries.filter((x) => x.built && x.slug !== c.slug).map((x) => `<a class="filter" href="/countries/${x.slug}/">${esc(x.name)}</a>`).join('')}
    </div>
  </div>
  <p class="count-line">${arJobNoun(list.length)} تقبل التقديم من ${esc(countryFrom(c))}${c.slug === 'worldwide' ? '' : ' أو من أي مكان'} · آخر تحديث ${fmtDate(TODAY)}</p>
  <div class="job-grid">${list.map(jobCard).join('\n')}</div>
  ${c.body && c.body.length ? `<div class="section">
    <div class="section-head"><div><div class="label">قبل ما تقدم</div><h2>العمل عن بعد من ${esc(countryFrom(c))}: ما يجب أن تعرفه</h2></div></div>
    <div class="intro-body">${renderIntroBody(c.body)}</div>
  </div>` : ''}
  <div class="section"><div class="section-head"><div><div class="label">تصفح حسب المجال</div><h2>أقسام بها وظائف تقبل التقديم من ${esc(countryFrom(c))}</h2></div></div>
    <div class="filters">${categories.filter((x) => list.some((j) => j.category === x.slug)).map((x) => `<a class="filter" href="/categories/${x.slug}/">${esc(x.name)}</a>`).join('')}</div>
    <p class="muted-note" style="margin-top:14px">لو لم تجد ما يناسبك: <a href="/guides/start-remote-work-from-egypt/" class="inline-link">دليل البدء بدون خبرة</a> · <a href="/guides/spot-fake-remote-jobs/" class="inline-link">كيف تتحقق من الإعلان</a></p>
  </div>
</div>`;
  return layout({
    title: `وظائف عن بعد من ${countryFrom(c)} — محدَّثة يومياً | ${site.name}`,
    description: `${c.slug === 'worldwide' ? 'وظائف عن بعد مفتوحة للتقديم من أي مكان في العالم' : `وظائف عن بعد تقبل التقديم من ${c.name} أو من أي مكان`}، محدَّثة يومياً: عقود ومهام ووظائف بدوام كامل وجزئي، بملخص عربي لكل وظيفة. العدد الحالي: ${arJobNoun(list.length)}.`,
    canonical: url(`/countries/${c.slug}/`),
    alt: url(`/en/countries/${c.slug}/`),
    content: body,
    active: 'countries',
    jsonLd: [
      { '@context':'https://schema.org', '@type':'CollectionPage', name:`وظائف عن بعد تقبل التقديم من ${countryFrom(c)}`, url: url(`/countries/${c.slug}/`), inLanguage:'ar',
        mainEntity: { '@type':'ItemList', numberOfItems: list.length, itemListElement: list.map((j,i)=>({ '@type':'ListItem', position:i+1, url:url(`/jobs/${j.slug}/`), name:j.titleAr })) } },
      breadcrumbLd([['/', 'الرئيسية'], ['/countries/', 'الدول'], [`/countries/${c.slug}/`, c.name]]),
    ],
  });
}

function levelPage(l) {
  const list = jobsForLevel(l.key);
  const body = `
${breadcrumbs([['/', 'الرئيسية'], ['/jobs/', 'كل الوظائف'], [null, l.name]])}
<div class="wrap">
  <div class="page-head">
    <h1>وظائف عن بعد ${esc(l.name)}</h1>
    <p>${esc(l.desc)}. مستوى الخبرة على كل وظيفة تقديرنا بناءً على المتطلبات المكتوبة في الإعلان الأصلي، وليس تصنيفاً رسمياً من الشركة، فراجع الإعلان نفسه دائماً.</p>
    <div class="filters">
      <a class="filter" href="/jobs/">كل الوظائف</a>
      ${levels.filter((x) => jobsForLevel(x.key).length > 0).map((x) => `<a class="filter${x.key === l.key ? ' is-active' : ''}" href="/levels/${x.slug}/">${esc(x.name)}</a>`).join('')}
    </div>
  </div>
  <p class="count-line">${list.length} ${list.length === 1 ? 'وظيفة' : 'وظائف'} · آخر تحديث ${fmtDate(TODAY)}</p>
  <div class="job-grid">${list.map(jobCard).join('\n')}</div>
  ${l.body && l.body.length ? `<div class="section">
    <div class="section-head"><div><div class="label">مستوى الخبرة</div><h2>عن وظائف ${esc(l.name)} عن بعد</h2></div></div>
    <div class="intro-body">${renderIntroBody(l.body)}</div>
  </div>` : ''}
</div>`;
  return layout({
    title: `وظائف عن بعد ${l.name} — تناسب مستواك | ${site.name}`,
    description: (l.meta || l.desc || '').slice(0, 158),
    canonical: url(`/levels/${l.slug}/`),
    alt: url(`/en/levels/${l.slug}/`),
    content: body,
    active: 'jobs',
    jsonLd: [
      { '@context':'https://schema.org', '@type':'CollectionPage', name:`وظائف عن بعد ${l.name}`, url: url(`/levels/${l.slug}/`), inLanguage:'ar',
        mainEntity: { '@type':'ItemList', numberOfItems: list.length, itemListElement: list.map((j,i)=>({ '@type':'ListItem', position:i+1, url:url(`/jobs/${j.slug}/`), name:j.titleAr })) } },
      breadcrumbLd([['/', 'الرئيسية'], ['/jobs/', 'كل الوظائف'], [`/levels/${l.slug}/`, l.name]]),
    ],
  });
}

/* ---------------- guides ---------------- */
const miniJob = (j) => `<a class="mini-job" href="/jobs/${j.slug}/"><b>${esc(j.titleAr)}</b><span>${esc(j.company)} · ${esc(scopeLabel(j))}</span></a>`;

function guidesIndex() {
  const body = `
${breadcrumbs([['/', 'الرئيسية'], [null, 'الأدلة']])}
<div class="wrap">
  <div class="page-head">
    <h1>أدلة العمل عن بعد</h1>
    <p>أدلة قصيرة وعملية نكتبها لأسئلة يبحث عنها من يبدأ العمل عن بعد في المنطقة العربية: كيف تبدأ، كيف تتحقق من الإعلان، كيف تكتب سيرتك، وكيف تجيب في المقابلة.</p>
  </div>
  <div class="section"><div class="guide-cards">
    ${guides.map((g) => `<a class="guide-card" href="/guides/${g.slug}/"><b>${esc(g.title)}</b><p>${esc(g.description)}</p><span class="link-more">اقرأ الدليل ${icon('arrow')}</span></a>`).join('\n')}
  </div></div>
</div>`;
  return layout({
    title: `أدلة العمل عن بعد: البدء والسيرة والمقابلة | ${site.name}`,
    description: 'أدلة عربية عملية للعمل عن بعد: كيف تبدأ بدون خبرة، كيف تتحقق من إعلان الوظيفة، كيف تكتب سيرة ذاتية، وأسئلة مقابلة العمل عن بعد.',
    canonical: url('/guides/'),
    content: body,
    active: 'guides',
    jsonLd: [
      { '@context':'https://schema.org', '@type':'CollectionPage', name:'أدلة العمل عن بعد', url: url('/guides/'), inLanguage:'ar',
        mainEntity: { '@type':'ItemList', numberOfItems: guides.length, itemListElement: guides.map((g,i)=>({ '@type':'ListItem', position:i+1, url:url(`/guides/${g.slug}/`), name:g.title })) } },
      breadcrumbLd([['/', 'الرئيسية'], ['/guides/', 'الأدلة']]),
    ],
  });
}

function guidePage(g) {
  const others = guides.filter((x) => x.slug !== g.slug).slice(0, 3);
  const toc = g.sections.map((s, i) => `<li><a href="#s${i}">${esc(s.h2)}</a></li>`).join('');
  const body = `
${breadcrumbs([['/', 'الرئيسية'], ['/guides/', 'الأدلة'], [null, g.title]])}
<div class="wrap"><div class="guide-layout">
  <article class="doc guide">
    <h1>${esc(g.title)}</h1>
    <p class="updated">آخر تحديث: ${fmtDate(g.updated)} · بقلم ${esc(site.authorName)}</p>
    <p class="lede">${esc(g.intro)}</p>
    <nav class="toc" aria-label="محتويات الدليل"><b>محتويات الدليل</b><ol>${toc}</ol></nav>
    ${g.sections.map((s, i) => `<section id="s${i}"><h2>${esc(s.h2)}</h2>${(s.paragraphs || []).map((p) => `<p>${rich(p)}</p>`).join('')}${(s.list && s.list.length) ? `<ul>${s.list.map((li) => `<li>${rich(li)}</li>`).join('')}</ul>` : ''}</section>`).join('\n')}
    <div class="guide-links"><b>اقرأ أيضاً</b><ul>${(g.links || []).map((l) => `<li><a href="${esc(l.href)}">${esc(l.label)}</a></li>`).join('')}</ul></div>
    <div class="callout"><b>تصفح الوظائف المفتوحة</b><p>كل وظيفة على الموقع مراجعة يدوياً ولها رابط تقديم أصلي وتاريخ آخر مراجعة. <a href="/jobs/">ابدأ من هنا</a>.</p></div>
  </article>
  <aside class="side">
    ${(() => {
      const rel = (g.relatedCategories || []).filter((slug) => open.some((j) => j.category === slug));
      const picked = rel.length
        ? open.filter((j) => rel.includes(j.category)).slice(0, 5)
        : open.slice(0, 5);
      const label = rel.length ? 'وظائف قريبة من الموضوع' : 'أحدث الوظائف';
      const relCats = rel.map((slug) => categories.find((c) => c.slug === slug)).filter(Boolean);
      return `<div class="side-box"><b>${label}</b>${picked.map(miniJob).join('')}${relCats.length ? `<div class="side-cats">${relCats.map((c) => `<a class="inline-link" href="/categories/${c.slug}/">كل وظائف ${esc(c.name)}</a>`).join('')}</div>` : ''}<a class="link-more" href="/jobs/">كل الوظائف ${icon('arrow')}</a></div>`;
    })()}
    <div class="side-box"><b>أدلة أخرى</b>${others.map((o) => `<a class="mini-job" href="/guides/${o.slug}/"><b>${esc(o.title)}</b></a>`).join('')}</div>
  </aside>
</div></div>`;
  return layout({
    title: `${g.seoTitle || g.title + ' | ' + site.name}`,
    description: g.description,
    canonical: url(`/guides/${g.slug}/`),
    alt: (en.guides && en.guides[g.slug]) ? url(`/en/guides/${g.slug}/`) : null,
    content: body,
    active: 'guides',
    ogType: 'article',
    jsonLd: [
      { '@context':'https://schema.org', '@type':'BlogPosting', headline: g.title, description: g.description,
        inLanguage:'ar', datePublished: g.updated, dateModified: g.updated,
        author: { '@type':'Person', name: site.authorName || site.ownerName },
        publisher: { '@type':'Organization', name: site.name, url: site.baseUrl },
        mainEntityOfPage: url(`/guides/${g.slug}/`),
        articleSection: 'العمل عن بعد' },
      breadcrumbLd([['/', 'الرئيسية'], ['/guides/', 'الأدلة'], [`/guides/${g.slug}/`, g.title]]),
    ],
  });
}


/* ---------------- English (under /en) ---------------- */

const EN_TYPE = { FULL_TIME: 'Full time', PART_TIME: 'Part time', CONTRACTOR: 'Contract', TEMPORARY: 'Temporary', INTERN: 'Internship' };
const enType = (j) => EN_TYPE[j.employmentType] || j.typeAr;
function salaryShortEn(j) {
  const s = j.salary;
  if (!s) return null;
  const cur = String(s.currency || '').toUpperCase();
  const sym = /^[A-Z]{3}$/.test(cur) ? cur : '';
  const per = SAL_PER_EN[String(s.period || '').toUpperCase()] || '';
  const unit = (sym ? ' ' + sym : '') + per;
  const n = (v) => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (s.min && s.max && Number(s.min) !== Number(s.max)) return `${n(s.min)}–${n(s.max)}${unit}`;
  if (s.min || s.max) return `${n(s.min || s.max)}${unit}`;
  return null;
}

const SAL_PER_EN = { HOUR: '/hour', DAY: '/day', WEEK: '/week', MONTH: '/month', YEAR: '/year', PIECE: '/piece', PROJECT: '/project' };

const enJobsCount = (n) => n === 0 ? 'No open jobs' : n === 1 ? '1 open job' : `${n} open jobs`;
const enCat = (slug) => (en.categories[slug] || { name: slug, desc: '' });
const enLevel = (key) => (en.levels[key] || { name: key, desc: '' });
const enCountry = (j) => (j.scope === 'worldwide' ? en.countries.worldwide : (en.countries[countrySlugsOf(j)[0]] || j.locationAr));
const enTitle = (j) => j.titleEn || j.titleAr;
const enNote = 'Job details are in Arabic for now; the original ad is in the employer\'s language.';

function enJobCard(j) {
  const c = enCat(j.category);
  const lv = enLevel(j.level);
  const sal = salaryShortEn(j);
  const badges = `${isFeatured(j) ? '<span class="chip chip-featured">Featured</span>' : ''}${isFreshAdd(j) ? '<span class="chip chip-new">New</span>' : (isLongOpen(j) ? '<span class="chip chip-long">Open for a while</span>' : '')}`;
  return `<article class="job-card">
  <div class="job-card-top">
    <h3><a href="${j.summaryEn ? `/en/jobs/${j.slug}/` : `/jobs/${j.slug}/`}">${esc(enTitle(j))}</a></h3>
    ${companyMark(j.company)}
  </div>
  <div class="job-card-sub">
    <span class="company">${esc(j.company)}</span>
    ${badges ? `<span class="badges">${badges}</span>` : ''}
  </div>
  <div class="tags">
    <span class="chip chip-accent">${esc(c.name)}</span>
    <span class="chip">${esc(enType(j))}</span>
    <span class="chip">${esc(lv.name)}</span>
  </div>
  <div class="foot">
    <span class="foot-loc">${icon('pin')} ${esc(enCountry(j))}</span>
    ${sal ? `<span class="foot-salary">${esc(sal)}</span>` : (hasTextSalary(j) ? `<span class="foot-salary foot-salary-text" title="${esc(salaryLine(j) || '')}">${SAL_TEXT_LABEL_EN}</span>` : '')}
    <span class="foot-date">${esc(enDateLabel(j.datePosted))}</span>
    <span class="foot-check" title="Last review of the ad">✓ checked ${enFmtDayMonth(j.lastReviewed)}</span>
  </div>
</article>`;
}

const enMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function enFmtDate(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  return `${d.getUTCDate()} ${enMonths[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function enDateLabel(iso) {
  const n = daysAgo(iso);
  if (n <= 0) return 'Posted today';
  if (n === 1) return 'Posted yesterday';
  if (n <= 30) return `${n} days ago`;
  return `Posted ${enFmtDate(iso)}`;
}

function enFilterBar() {
  const built = countries.filter((c) => c.built);
  return `<form class="filterbar" id="filterForm" role="search" aria-label="Filter jobs">
  <div class="field field-wide">
    <label for="f-q">Search</label>
    <input id="f-q" name="q" type="search" placeholder="Job title or company" autocomplete="off">
  </div>
  <button type="button" class="filters-toggle" id="filtersToggle" aria-expanded="false" aria-controls="filterFields">
    <span>Filters: category, country and level</span>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
  </button>
  <div class="filter-fields" id="filterFields">
  <div class="field">
    <label for="f-cat">Category</label>
    <select id="f-cat" name="cat"><option value="">All categories</option>
      ${categories.map((c) => `<option value="${c.slug}">${esc(enCat(c.slug).name)}</option>`).join('')}
    </select>
  </div>
  <div class="field">
    <label for="f-country">Country</label>
    <select id="f-country" name="country"><option value="">All countries</option>
      ${built.map((c) => `<option value="${c.slug}">${esc(en.countries[c.slug] || c.name)}</option>`).join('')}
    </select>
  </div>
  <div class="field">
    <label for="f-level">Experience</label>
    <select id="f-level" name="level"><option value="">All levels</option>
      ${levels.map((l) => `<option value="${l.key}">${esc(enLevel(l.key).name)}</option>`).join('')}
    </select>
  </div>
  <div class="field">
    <label for="f-type">Job type</label>
    <select id="f-type" name="type"><option value="">All types</option>
      ${Object.entries(EN_TYPE).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
    </select>
  </div>
  <div class="toggles">
    <button type="button" class="toggle" data-toggle="salary" aria-pressed="false">Salary listed</button>
    <button type="button" class="toggle" data-toggle="fresh" aria-pressed="false">Added this month</button>
    <a class="toggle toggle-reset" href="/en/jobs/">Clear filters</a>
  </div>
  </div>
</form>`;
}

function enHomePage() {
  const h = en.home;
  const newest = open.slice(4, 10);
  const feat = featured.slice(0, 4);
  const body = `
<section class="hero"><div class="wrap hero-inner">
  <span class="eyebrow"><span class="dot"></span>Updated ${enFmtDate(TODAY)} · ${open.length} ${h.openJobsLabel || 'open jobs'}</span>
  <h1>${esc(h.h1)}</h1>
  <p class="lead">${esc(h.lead)}</p>
  <form class="search" action="/en/jobs/" method="get" role="search">
    <label for="q" class="visually-hidden">Search jobs</label>
    <input id="q" name="q" type="search" placeholder="${esc(en.ui.search.placeholder)}" autocomplete="off">
    <button class="btn btn-primary" type="submit">${esc(en.ui.search.submit)}</button>
  </form>
  <div class="quickfilters">
    <a class="qf" href="/en/jobs/?level=none">No experience needed</a>
    <a class="qf" href="/en/jobs/?country=worldwide">Anywhere in the world</a>
    <a class="qf" href="/en/jobs/?salary=1">Salary listed</a>
    <a class="qf" href="/en/jobs/?fresh=1">Added recently</a>
  </div>
  <div class="stats">
    <span><b>${open.length}</b> open jobs</span>
    <span><b>${new Set(open.map((j) => j.company)).size}</b> companies</span>
    <span><b>${open.filter((j) => j.scope === 'worldwide').length}</b> open worldwide</span>
  </div>
</div></section>

${subscribeBand('en')}
${browseStrip('en')}
${feat.length ? `<section class="section"><div class="wrap">
  <div class="section-head">
    <div><div class="label">${esc(h.featuredLabel)}</div><h2>${esc(h.featuredTitle)}</h2><p>${esc(h.featuredNote)}</p></div>
    <a class="link-more" href="/en/jobs/">${esc(h.allJobs)} ${icon('arrow')}</a>
  </div>
  <div class="job-grid">${feat.map(enJobCard).join('\n')}</div>
</div></section>` : ''}

<section class="section"><div class="wrap">
  <div class="section-head">
    <div><div class="label">${esc(h.latestLabel)}</div><h2>${esc(h.latestTitle)}</h2></div>
    <a class="link-more" href="/en/jobs/">${esc(h.allJobs)} ${icon('arrow')}</a>
  </div>
  <div class="job-grid">${newest.map(enJobCard).join('\n')}</div>
  <div style="margin-top:22px"><a class="btn btn-ghost" href="/en/jobs/">${esc(h.browseAllJobs)} (${open.length})</a></div>
</div></section>

<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label">Before you apply</div><h2>How we choose jobs</h2><p>Three steps before any listing appears on the site.</p></div><a class="link-more" href="/en/trust/">Details ${icon('arrow')}</a></div>
  <div class="steps">
    ${h.steps.map((st, i) => `<div class="step"><div class="num">${i + 1}</div><b>${esc(st.title)}</b><p>${esc(st.body)}</p></div>`).join('\n')}
  </div>
</div></section>

<section class="section"><div class="wrap">
  <div class="trustband">
    ${h.trustItems.map((it) => `<div class="trust-item">${icon('check')}<b>${esc(it.title)}</b><span>${esc(it.body)}</span></div>`).join('\n')}
  </div>
</div></section>`;
  return layout({
    lang: 'en',
    alt: url('/'),
    title: h.title,
    description: h.description,
    canonical: url('/en/'),
    content: body,
    active: 'home',
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'WebSite', name: site.name, url: url('/en/'), inLanguage: 'en', description: h.description },
      { '@context': 'https://schema.org', '@type': 'Organization', name: site.name, url: site.baseUrl, description: h.description },
    ],
  });
}

function enJobsIndexPage() {
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>Open remote jobs</h1>
    <p>${open.length} remote jobs open now, newest first. Use the filters to narrow the list.</p>
    <p class="muted-note" style="margin-top:10px">${esc(enNote)} Each listing keeps its original application link, its posting date and its last review date, and closed ads are marked instead of disappearing.</p>
  </div>
  ${enFilterBar()}
  <p class="count-line" id="countLine" aria-live="polite">${open.length} jobs</p>
  <p class="clear-filters"><button type="button" class="link-btn" id="clearFilters" hidden>Clear filters and show every job</button></p>
  <div class="job-grid" id="jobGrid">
    ${open.map((j) => `<div class="job-item" data-slug="${esc(j.slug)}" data-cat="${esc(j.category)}" data-country="${esc(countrySlugsOf(j).join(' '))}" data-level="${esc(j.level)}" data-type="${esc(j.employmentType)}" data-salary="${j.salary ? '1' : '0'}" data-date="${esc(j.datePosted)}" data-search="${esc([j.titleAr, j.titleEn, j.company, j.locationAr, catOf(j.category).name, levelOf(j.level).name].join(' ').toLowerCase())}">${enJobCard(j)}</div>`).join('\n')}
  </div>
  <div class="empty" id="emptyState" hidden>
    <span class="empty-icon">${icon('search')}</span>
    <b>No job matches these filters</b>
    <p>Try widening the search: drop the country or the experience level, or start from one of these.</p>
    <div class="empty-sugg">
      <a class="strip-chip" href="/en/jobs/">All jobs</a>
      <a class="strip-chip" href="/en/jobs/?country=worldwide">Anywhere in the world</a>
      <a class="strip-chip" href="/en/jobs/?level=none">No experience needed</a>
      <a class="strip-chip" href="/en/categories/">Browse by category</a>
    </div>
  </div>
</div>`;
  return layout({
    lang: 'en',
    alt: url('/jobs/'),
    title: `Open remote jobs | ${site.nameEn || site.name}`,
    description: `${open.length} remote jobs open now for Arabic speakers: support, translation, design, development, marketing, sales and HR, with filters by country and experience level.`,
    canonical: url('/en/jobs/'),
    content: body,
    active: 'jobs',
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'All jobs', url: url('/en/jobs/'), inLanguage: 'en',
        mainEntity: { '@type': 'ItemList', numberOfItems: open.length, itemListElement: open.map((j, i) => ({ '@type': 'ListItem', position: i + 1, url: url(`/jobs/${j.slug}/`), name: enTitle(j) })) } },
    ],
  });
}



function enCategoriesPage() {
  const visible = categories.filter((c) => countIn(c.slug) > 0);
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>Browse remote jobs by category</h1>
    <p>Every open remote job on Remotik, grouped by the kind of work, so you can start from your field instead of a search box.</p>
  </div>
  <div class="cat-grid">${visible.map((c) => `<a class="cat-card" href="/en/categories/${c.slug}/"><span class="cat-icon">${icon(c.icon)}</span><b>${esc(enCat(c.slug).name)}</b><span>${enJobsCount(countIn(c.slug))}</span></a>`).join('\n')}</div>
</div>`;
  return layout({
    lang: 'en', alt: url('/categories/'),
    title: `Remote jobs by category | ${site.nameEn || site.name}`,
    description: 'Remote job categories on Remotik: development, design, marketing, support, writing and translation, sales, operations, data entry, HR, education and AI training.',
    canonical: url('/en/categories/'),
    content: body,
  });
}

function enCategoryPage(c) {
  const jobs = open.filter((j) => j.category === c.slug);
  const info = enCat(c.slug);
  const body = `
${breadcrumbs([['/en/', 'Home'], ['/en/categories/', 'Categories'], [null, info.name]])}
<div class="wrap">
  <div class="page-head">
    <h1>Remote ${esc(info.name)} jobs</h1>
    <p>${esc(info.intro || info.desc || '')}</p>
    <p class="muted-note" style="margin-top:10px">${jobs.length} open ${jobs.length === 1 ? 'job' : 'jobs'} in this category. ${esc(enNote)}</p>
  </div>
  <div class="job-grid">${jobs.map(enJobCard).join('\n')}</div>
  ${info.body && info.body.length ? `<div class="section">
    <div class="section-head"><div><div class="label">Before you apply</div><h2>About remote ${esc(info.name)} work</h2></div></div>
    <div class="intro-body">${renderIntroBody(info.body)}</div>
  </div>` : ''}
  <div class="section">
    <div class="section-head"><div><div class="label">More</div><h2>Other categories</h2></div><a class="link-more" href="/en/categories/">All categories ${icon('arrow')}</a></div>
    <div class="cat-grid">${categories.filter((x) => x.slug !== c.slug && countIn(x.slug) > 0).slice(0, 8).map((x) => `<a class="cat-card" href="/en/categories/${x.slug}/"><span class="cat-icon">${icon(x.icon)}</span><b>${esc(enCat(x.slug).name)}</b><span>${countIn(x.slug)} open</span></a>`).join('')}</div>
  </div>
</div>`;
  return layout({
    lang: 'en', alt: url(`/categories/${c.slug}/`),
    title: `Remote ${info.name} jobs | ${site.nameEn || site.name}`,
    description: `${jobs.length} remote ${info.name} jobs open now, with English summaries and the original application link for each.`,
    canonical: url(`/en/categories/${c.slug}/`),
    content: body,
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: `Remote ${info.name} jobs`, url: url(`/en/categories/${c.slug}/`), inLanguage: 'en' }],
  });
}


function enCountriesPage() {
  const built = countries.filter((c) => c.built);
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>Remote jobs by country</h1>
    <p>Listings grouped by the country they accept applicants from, with worldwide roles listed separately.</p>
  </div>
  <div class="country-grid">${built.map((c) => `<a class="country-card" href="/en/countries/${c.slug}/"><b>${esc(en.countries[c.slug] || c.name)}</b><span>${jobsForCountry(c.slug).length} open</span></a>`).join('\n')}</div>
</div>`;
  return layout({
    lang: 'en', alt: url('/countries/'),
    title: `Remote jobs by country | ${site.nameEn || site.name}`,
    description: 'Remote jobs by country: Egypt, Saudi Arabia, the UAE, Jordan, Morocco, Algeria and roles open worldwide.',
    canonical: url('/en/countries/'),
    content: body,
  });
}

function enCountryPage(c) {
  const jobs = jobsForCountry(c.slug);
  const name = en.countries[c.slug] || c.name;
  const intro = (en.countriesIntro && en.countriesIntro[c.slug]) || '';
  const body = `
${breadcrumbs([['/en/', 'Home'], ['/en/countries/', 'Countries'], [null, name]])}
<div class="wrap">
  <div class="page-head">
    <h1>Remote jobs open to applicants in ${esc(name)}</h1>
    <p>${esc(intro)}</p>
    <p class="muted-note" style="margin-top:10px">${jobs.length} open ${jobs.length === 1 ? 'job' : 'jobs'}. ${esc(enNote)}</p>
  </div>
  <div class="job-grid">${jobs.map(enJobCard).join('\n')}</div>
  ${(en.countriesBody && en.countriesBody[c.slug]) ? `<div class="section">
    <div class="section-head"><div><div class="label">Before you apply</div><h2>Applying from ${esc(name)}</h2></div></div>
    <div class="intro-body">${renderIntroBody(en.countriesBody[c.slug])}</div>
  </div>` : ''}
  <div class="section">
    <div class="section-head"><div><div class="label">More</div><h2>Other countries</h2></div><a class="link-more" href="/en/countries/">All countries ${icon('arrow')}</a></div>
    <div class="country-grid">${countries.filter((x) => x.built && x.slug !== c.slug).map((x) => `<a class="country-card" href="/en/countries/${x.slug}/"><b>${esc(en.countries[x.slug] || x.name)}</b><span>${jobsForCountry(x.slug).length} open</span></a>`).join('')}</div>
  </div>
</div>`;
  return layout({
    lang: 'en', alt: url(`/countries/${c.slug}/`),
    title: `Remote jobs open to applicants in ${name} | ${site.nameEn || site.name}`,
    description: `${jobs.length} remote jobs open to applicants in ${name}, with English summaries and the original application link for each.`,
    canonical: url(`/en/countries/${c.slug}/`),
    content: body,
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: `Remote jobs open to applicants in ${name}`, url: url(`/en/countries/${c.slug}/`), inLanguage: 'en' }],
  });
}

function enLevelsPage() {
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>Remote jobs by experience level</h1>
    <p>Choose the level that matches what employers ask for, from roles that need no previous experience to senior roles.</p>
  </div>
  <div class="cat-grid">${levels.map((l) => `<a class="cat-card" href="/en/levels/${l.slug}/"><span class="cat-icon">${icon('clock')}</span><b>${esc(enLevel(l.key).name)}</b><span>${jobsForLevel(l.key).length} open</span></a>`).join('\n')}</div>
</div>`;
  return layout({
    lang: 'en', alt: url('/levels/'),
    title: `Remote jobs by experience level | ${site.nameEn || site.name}`,
    description: 'Remote jobs grouped by experience level: no experience, junior, mid level and senior.',
    canonical: url('/en/levels/'),
    content: body,
  });
}

function enLevelPage(l) {
  const jobs = jobsForLevel(l.key);
  const info = enLevel(l.key);
  const body = `
${breadcrumbs([['/en/', 'Home'], ['/en/levels/', 'Levels'], [null, info.name]])}
<div class="wrap">
  <div class="page-head">
    <h1>${esc(info.name)} remote jobs</h1>
    <p>${esc(info.desc || '')}</p>
    <p class="muted-note" style="margin-top:10px">${jobs.length} open ${jobs.length === 1 ? 'job' : 'jobs'} at this level. The level is our estimate from the requirements stated in each ad. ${esc(enNote)}</p>
  </div>
  <div class="job-grid">${jobs.map(enJobCard).join('\n')}</div>
  ${info.body && info.body.length ? `<div class="section">
    <div class="section-head"><div><div class="label">Before you apply</div><h2>Applying at this level</h2></div></div>
    <div class="intro-body">${renderIntroBody(info.body)}</div>
  </div>` : ''}
</div>`;
  return layout({
    lang: 'en', alt: url(`/levels/${l.slug}/`),
    title: `${info.name} remote jobs | ${site.nameEn || site.name}`,
    description: `${jobs.length} ${info.name.toLowerCase()} remote jobs open now, with English summaries and the original application link.`,
    canonical: url(`/en/levels/${l.slug}/`),
    content: body,
  });
}


function enGuidesIndex() {
  const list = guides.filter((g) => en.guides && en.guides[g.slug]);
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>Remote work guides</h1>
    <p>Short guides to the questions that come up before a first remote application: what to check in an ad, how to write the CV, and how to prepare for a remote interview.</p>
  </div>
  <div class="guide-cards">${list.map((g) => `<a class="guide-card" href="/en/guides/${g.slug}/"><b>${esc(en.guides[g.slug].title)}</b><p>${esc(en.guides[g.slug].description)}</p><span class="link-more">Read the guide ${icon('arrow')}</span></a>`).join('\n')}</div>
</div>`;
  return layout({
    lang: 'en', alt: url('/guides/'),
    title: `Remote work guides | ${site.nameEn || site.name}`,
    description: 'Practical guides to remote work: spotting a fake job ad, writing a CV that gets read, and preparing for a remote interview.',
    canonical: url('/en/guides/'),
    content: body,
  });
}

function enGuidePage(g) {
  const t = en.guides[g.slug];
  const body = `
${breadcrumbs([['/en/', 'Home'], ['/en/guides/', 'Guides'], [null, t.title]])}
<div class="wrap"><div class="doc">
  <h1>${esc(t.title)}</h1>
  <p class="updated">Last updated: ${enFmtDate(g.updated)}</p>
  <p class="lede">${esc(t.intro)}</p>
  ${t.sections.map((sec) => `<h2>${esc(sec.h2)}</h2>${(sec.paragraphs || []).map((para) => `<p>${rich(para)}</p>`).join('\n')}${(sec.list && sec.list.length) ? `<ul>${sec.list.map((li) => `<li>${rich(li)}</li>`).join('')}</ul>` : ''}`).join('\n')}
  <div class="callout"><b>Looking for work now?</b><p><a class="inline-link" href="/en/jobs/">Browse the open remote jobs</a> - every listing has an English summary and the original application link.</p></div>
</div></div>`;
  return layout({
    lang: 'en', alt: url(`/guides/${g.slug}/`),
    title: `${t.title} | ${site.nameEn || site.name}`,
    description: t.description,
    canonical: url(`/en/guides/${g.slug}/`),
    content: body,
    ogType: 'article',
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'Article', headline: t.title, description: t.description,
      inLanguage: 'en', datePublished: g.updated, dateModified: g.updated,
      author: { '@type': 'Organization', name: site.nameEn || site.name },
      publisher: { '@type': 'Organization', name: site.nameEn || site.name, url: site.baseUrl },
      mainEntityOfPage: url(`/en/guides/${g.slug}/`) }],
  });
}

function enJobPage(j) {
  const c = enCat(j.category);
  const lv = enLevel(j.level);
  const co = companies[j.company] || {};
  const isClosed = j.status === 'closed';
  const sal = salaryShortEn(j);
  const countryTxt = j.scope === 'worldwide' ? 'Anywhere in the world' : (j.countries || []).map((n) => n).join(', ');
  const enUrl = `/en/jobs/${j.slug}/`;
  const sameCompany = open.filter((x) => x.company === j.company && x.slug !== j.slug && x.summaryEn).slice(0, 3);
  const related = open.filter((x) => x.category === j.category && x.slug !== j.slug && x.summaryEn && !sameCompany.some((s2) => s2.slug === x.slug)).slice(0, 3);
  const body = `
${breadcrumbs([['/en/', 'Home'], ['/en/jobs/', 'All jobs'], [null, enTitle(j)]])}
<div class="wrap">
<div class="job-head">
  <div class="job-co">
    ${companyMark(j.company)}
    <span class="job-co-name">${esc(j.company)}</span>
    ${isFeatured(j) ? '<span class="chip chip-featured">Featured</span>' : ''}
  </div>
  <h1>${esc(enTitle(j))}</h1>
  <p class="orig"><span class="muted-note">Original title:</span> ${esc(j.titleAr)}</p>
  <div class="job-meta">
    <span class="chip chip-accent">${esc(c.name)}</span>
    <span class="chip">${esc(enType(j))}</span>
    <span class="chip">${esc(lv.name)}</span>
    <span class="chip">${esc(enCountry(j))}</span>
    ${isClosed ? '' : `<span class="chip chip-verified" title="Date we last reviewed the ad">Last reviewed ${enFmtDate(j.lastReviewed)}</span>`}
    ${sal ? `<span class="chip chip-salary">${esc(sal)}</span>` : ''}
    ${isClosed ? '<span class="chip chip-closed">Closed</span>' : '<span class="chip chip-open">Open for applications</span>'}
  </div>
  ${isClosed ? '' : `<a class="btn btn-primary head-apply" href="${esc(j.applyUrl)}" target="_blank" rel="nofollow noopener">Apply on the company site ${icon('external')}</a>`}
</div>
<div class="job-body">
  <div class="prose">
    <p class="lede">${esc(j.summaryEn)}</p>
    ${(j.responsibilitiesEn && j.responsibilitiesEn.length) ? `<h2>What you will do</h2><ul>${j.responsibilitiesEn.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${(j.requirementsEn && j.requirementsEn.length) ? `<h2>Requirements</h2><ul>${j.requirementsEn.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <h2>Experience</h2>
    <p>${esc(lv.name)} <span class="muted-note">(our estimate from the requirements stated in the ad)</span></p>
    <h2>Pay and benefits</h2>
    ${sal ? `<p class="salary-big">${esc(sal)}</p><p class="muted-note">Short form of the pay stated in the ad; the exact wording is in the original ad and on the Arabic page.</p>` : (j.salary && j.salary.text ? `<p class="muted-note">The ad states the pay in words rather than a fixed range, so we quote it as written:</p><p class="salary-big" dir="auto">${esc(j.salary.text)}</p><p class="muted-note">This is the ad's own wording, in Arabic; the original ad is the reference.</p>` : '<p class="muted-note">The ad does not state a salary. We do not estimate one.</p>')}
    <div class="callout"><b>Full details</b><p>The employer's ad is in its original language. Our full breakdown of this role - tasks, requirements and eligible countries - is on the <a class="inline-link" href="/jobs/${j.slug}/">Arabic page for this job</a>.</p></div>
    <h2>How to apply</h2>
    <ol class="apply-steps">
      <li>Open the original ad with the apply button at the top of this page, and check the link reaches the company's own site or a recognised platform.</li>
      <li>Apply on the company's page. ${esc(site.nameEn || site.name)} does not collect CVs and does not broker hiring, so all correspondence stays between you and the employer.</li>
      <li>Read the pay terms and the contract type in the ad before you apply, especially for contract or hourly roles.</li>
      <li>If the link is dead or the ad has closed, write to <a class="inline-link" href="mailto:${esc(site.contactEmail)}">${esc(site.contactEmail)}</a> and we will review it and remove the listing.</li>
    </ol>
    ${j.companyUrl ? `<h2>About ${esc(j.company)}</h2><div class="company-box">${companyMark(j.company)}<div><b>${esc(j.company)}</b><p><a href="${esc(j.companyUrl)}" target="_blank" rel="nofollow noopener" class="inline-link">Company website ${icon('external')}</a></p></div></div>` : ''}
  </div>
  <aside class="side">
    ${isClosed ? `<div class="apply-card"><p class="closed-note">This listing has closed.</p><a class="btn btn-ghost btn-block" href="/en/jobs/">Open jobs</a></div>`
      : `<div class="apply-card">
      <a class="btn btn-primary btn-block" href="${esc(j.applyUrl)}" target="_blank" rel="nofollow noopener">Apply on the company site ${icon('external')}</a>
      <p class="note">Opens in a new tab - the application is on the employer's site</p>
    </div>`}
    <div class="verified">${icon('check')} <b>Ad last reviewed ${enFmtDate(j.lastReviewed)}</b><br><span class="muted-note">We opened the original ad on the company's site and confirmed it is still live.</span></div>
    <div class="facts">
      <dl>
        <div class="row"><dt>Company</dt><dd>${esc(j.company)}</dd></div>
        <div class="row"><dt>Contract type</dt><dd>${esc(enType(j))}</dd></div>
        <div class="row"><dt>Experience level</dt><dd>${esc(lv.name)}</dd></div>
        <div class="row"><dt>Location</dt><dd>${esc(enCountry(j))}</dd></div>
        <div class="row"><dt>Eligible countries</dt><dd>${esc(countryTxt)}</dd></div>
        <div class="row"><dt>Posted</dt><dd>${enFmtDate(j.datePosted)}</dd></div>
        <div class="row"><dt>Added</dt><dd>${enFmtDate(j.addedOn)}</dd></div>
        <div class="row"><dt>Last reviewed</dt><dd>${enFmtDate(j.lastReviewed)}</dd></div>
        ${j.validThrough ? `<div class="row"><dt>Applications close</dt><dd>${enFmtDate(j.validThrough)}</dd></div>` : ''}
        <div class="row"><dt>Source</dt><dd><a href="${esc(j.sourceUrl)}" target="_blank" rel="nofollow noopener" class="inline-link">${esc(j.sourceName)}</a></dd></div>
        <div class="row"><dt>Found a problem?</dt><dd><a class="inline-link" href="mailto:${esc(site.contactEmail)}?subject=${encodeURIComponent('Job report: ' + enTitle(j))}&amp;body=${encodeURIComponent(`Job page: ${url(enUrl)}\nOriginal ad: ${j.applyUrl}\n\nProblem (dead link / closed ad / asks for money / wrong information): `)}">Report a dead link or wrong information</a></dd></div>
      </dl>
    </div>
  </aside>
</div>
${sameCompany.length ? `<section class="section"><div class="wrap"><div class="section-head"><div><div class="label">Similar jobs</div><h2>More jobs at the same company</h2></div></div><div class="job-grid">${sameCompany.map(enJobCard).join('\n')}</div></div></section>` : ''}
${related.length ? `<section class="section"><div class="wrap"><div class="section-head"><div><div class="label">Similar jobs</div><h2>More jobs in the same category</h2></div><a class="link-more" href="/en/jobs/">All jobs ${icon('arrow')}</a></div><div class="job-grid">${related.map(enJobCard).join('\n')}</div></div></section>` : ''}
</div>`;
  return layout({
    lang: 'en',
    alt: url(`/jobs/${j.slug}/`),
    title: `${enTitle(j)} - ${j.company} | ${site.nameEn || site.name}`,
    description: `${j.summaryEn}`.slice(0, 158),
    canonical: url(enUrl),
    content: body,
    ogType: 'article',
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'JobPosting', title: enTitle(j), description: j.summaryEn,
        identifier: { '@type': 'PropertyValue', name: j.company, value: j.slug },
        datePosted: j.datePosted, dateModified: j.lastReviewed, employmentType: j.employmentType,
        hiringOrganization: { '@type': 'Organization', name: j.company, ...(j.companyUrl ? { sameAs: j.companyUrl } : {}) },
        jobLocationType: 'TELECOMMUTE',
        applicantLocationRequirements: (j.countries || []).map((n) => ({ '@type': 'Country', name: n })),
        directApply: false, url: url(enUrl) },
      breadcrumbLd([['/en/', 'Home'], ['/en/jobs/', 'All jobs'], [enUrl, enTitle(j)]]),
    ],
  });
}

function enDocPage(slug) {
  const d = en.pages[slug];
  const body = `
<div class="wrap"><div class="doc">
  <h1>${esc(d.title)}</h1>
  <p class="updated">Last updated: ${enFmtDate(TODAY)}</p>
  ${d.html ? d.html : d.body.map((para, i) => i === 1 && slug === 'contact' ? `<p><a class="inline-link" href="mailto:${esc(site.contactEmail)}">${esc(site.contactEmail)}</a></p>` : `<p>${esc(para)}</p>`).join('\n  ')}
</div></div>`;
  return layout({
    lang: 'en',
    alt: url(`/${slug}/`),
    title: `${d.title} | ${site.nameEn || site.name}`,
    description: d.description,
    canonical: url(`/en/${slug}/`),
    content: body,
    active: slug,
  });
}

/* ---------------- static pages ---------------- */
function docPage({ slug, title, description, html, active = '' }) {
  const EN_TWINS = new Set(['about', 'contact', 'trust', 'editorial', 'privacy', 'terms']);
  const body = `
${breadcrumbs([['/', 'الرئيسية'], [null, title]])}
<div class="wrap"><div class="doc">
  <h1>${esc(title)}</h1>
  <p class="updated">آخر تحديث: ${fmtDate(TODAY)}</p>
  ${html}
</div></div>`;
  return layout({
    title: `${title} | ${site.nameEn || site.name}`,
    description,
    canonical: url(`/${slug}/`),
    alt: EN_TWINS.has(slug) ? url(`/en/${slug}/`) : null,
    content: body,
    active,
    jsonLd: [breadcrumbLd([['/', 'الرئيسية'], [`/${slug}/`, title]])],
  });
}

const aboutHtml = `
<p>${esc(site.name)} موقع عربي يجمع وظائف العمل عن بعد التي تقبل التقديم من الدول العربية أو من أي مكان في العالم، ويكتب لكل وظيفة صفحة بالعربي بدل نسخ الإعلان الأصلي.</p>
<h2>من يكتب الموقع</h2>
<div class="author-box">
  <span class="logo" data-tone="2" aria-hidden="true">${esc((site.authorName || site.name)[0])}</span>
  <div>
    <b>${esc(site.authorName || site.ownerName)}</b>
    <p>${esc(site.authorBio || 'أكتب صفحات الوظائف على الموقع: أقرأ الإعلان الأصلي، أتحقق من رابط التقديم، وأكتب الملخص والمتطلبات بالعربي.')}</p>
  </div>
</div>
<h2>كيف نختار الوظائف</h2>
<ul>
  <li>نحصل على الإعلانات من صفحات التوظيف الرسمية للشركات (مثل Lever وGreenhouse وWorkable وAshby) ومن منصات توظيف معروفة.</li>
  <li>نفتح رابط التقديم ونتأكد أن الإعلان موجود فعلاً ولم يُحذف.</li>
  <li>نقرأ الإعلان ونكتب له ملخصاً والمهام والمتطلبات ومستوى الخبرة التقديري بالعربي.</li>
  <li>نذكر المصدر وتاريخ النشر وتاريخ آخر مراجعة في كل صفحة.</li>
</ul>
<h2>نحن لسنا شركة توظيف</h2>
<p>الموقع لا يوظّف ولا يتوسط ولا يطلب مالاً من الباحثين عن عمل، ولا يضمن القبول في أي وظيفة. التقديم يتم على موقع الشركة، وهي المرجع الرسمي في الشروط والراتب.</p>
<h2>الأخطاء والتصحيح</h2>
<p>إذا وجدت معلومة خاطئة في ملخص، أو رابطاً لا يعمل، أو إعلاناً أُغلق، فاستخدم زر الإبلاغ في صفحة الوظيفة أو <a href="/contact/">صفحة التواصل</a>. نصحّح أو نحذف، والأولوية دائماً للإعلان الأصلي.</p>
<h2>الشفافية</h2>
<p>لا نأخذ أموالاً مقابل إخفاء إعلان أو تغيير تقييمه أو تعديل ملخصه، ولا نطلب مالاً من الباحثين عن عمل. الإعلان المميز مقعد أعلى في الموقع، وقد يكون اختياراً تحريرياً أو مقعداً مدفوعاً، وأي مقعد مدفوع يظهر عليه وسم واضح. تفاصيل التحقق في صفحة <a href="/trust/">كيف نتحقق من الوظائف</a>، وتفاصيل النشر للشركات في صفحة <a href="/companies/">للشركات</a>.</p>`;

const trustHtml = `
<p>هذه الصفحة تشرح بالضبط ما نفحصه قبل نشر أي وظيفة، وما لا نستطيع التحقق منه، حتى تعرف ما الذي تعتمد عليه.</p>
<h2>ما نفحصه بالفعل</h2>
<ul>
  <li><b>رابط التقديم:</b> نفتح الرابط ونتأكد أنه يعمل ويؤدي إلى إعلان الوظيفة نفسه، لا إلى صفحة عامة.</li>
  <li><b>مصدر الإعلان:</b> ننشر فقط إعلانات من صفحات توظيف الشركات أو منصات توظيف معروفة، ونذكر المصدر في الصفحة.</li>
  <li><b>وضوح الإعلان:</b> يجب أن يذكر الإعلان مهام ومتطلبات حقيقية. الإعلانات الغامضة أو التي تطلب رسوماً لا ننشرها.</li>
  <li><b>الدول المؤهلة:</b> نذكر الدولة أو الدول المكتوبة في الإعلان، ومن أي مكان لو كان الإعلان مفتوحاً عالمياً.</li>
  <li><b>المراجعة الدورية:</b> نعيد فحص الروابط، وإذا أُغلق الإعلان نزيله من القوائم ونكتب على صفحته أنه مغلق.</li>
</ul>
<h2>ما لا نضمنه</h2>
<ul>
  <li>لا نضمن أن الشركة سترد أو توظفك.</li>
  <li>لا نتحقق من داخل الشركة ولا من نواياها بعد النشر.</li>
  <li>لا نضمن دقة الراتب أو الشروط، فهي من الإعلان الأصلي وقد تتغير.</li>
  <li>مستوى الخبرة على كل وظيفة تقدير تحريري بناءً على نص الإعلان، وليس تصنيفاً رسمياً.</li>
</ul>
<h2>إذا وجدت إعلاناً مشبوهاً</h2>
<p>استخدم زر <b>أبلغ عن هذا الإعلان</b> في صفحة الوظيفة. أبلغنا فوراً إذا طلبت منك الشركة مالاً أو بيانات بنكية أو رسوماً للتدريب، أو إذا كان الرابط لا يعمل. نراجع البلاغ ونحذف الإعلان إن ثبت خطؤه.</p>
<h2>إعلانات مغلقة</h2>
<p>لا نترك إعلاناً منتهياً في القوائم أو في خريطة الموقع. صفحة الإعلان المغلق تظل متاحة للوصول من الروابط القديمة، لكنها تُوسم بأنها مغلقة، وتُحذف منها بيانات الوظيفة المنظمة، وتُستبعد من الفهرسة.</p>
<h2>التقديم مجاني</h2>
<p>التقديم على أي وظيفة في ${esc(site.name)} مجاني تماماً للباحث عن عمل. لا رسوم تقديم، ولا رسوم تسجيل، ولا وسطاء، ولا بيع بيانات، ولا نطلب رقم بطاقة أو أي بيانات دفع في أي خطوة.</p>
<p>إذا طلبت منك شركة أو شخص مالاً مقابل وظيفة أو تدريب أو «تثبيت» تقديمك، فهذا ليس من الموقع. أبلغنا عنه من زر الإبلاغ في صفحة الوظيفة أو من <a href="/contact/">صفحة التواصل</a>.</p>
<p>الشركات وحدها يمكنها الدفع، مقابل نشر إعلان أو مقعد مميز. الدفع لا يغيّر المراجعة ولا يضمن النشر، وأي مقعد مدفوع يظهر عليه وسم واضح. التفاصيل في صفحة <a href="/companies/">للشركات</a>.</p>`;

const companiesHtml = `
<p class="lede">يصل ${site.name} إلى من يبحث عن عمل عن بعد من مصر والخليج وبقية الدول العربية. إذا كانت لديك وظيفة عن بعد وترغب في نشرها هنا، فتوضح هذه الصفحة ما نحتاجه بالضبط وما يحدث بعد الإرسال.</p>
<div class="callout"><b>التقديم على الوظائف مجاني دائماً</b><p>لا يطلب الموقع من الباحث عن عمل أي مال: لا رسوم تقديم، ولا رسوم تسجيل، ولا وساطة، ولا بيع بيانات. الذي يدفع هنا شركة ترغب في نشر إعلان، فقط.</p></div>
<h2>انشر وظيفة</h2>
<p>أرسل إعلان الوظيفة إلى بريد الموقع، واكتب في أول الرسالة «نشر وظيفة». يُراجع كل طلب يدوياً قبل النشر، ونفتح رابط التقديم بأنفسنا ونتأكد أنه يعمل ويؤدي إلى إعلان الوظيفة نفسه.</p>
<div class="steps">
  <div class="step"><div class="num">1</div><b>ترسل الطلب</b><p>رابط الإعلان الأصلي وتفاصيل الوظيفة إلى بريد الموقع.</p></div>
  <div class="step"><div class="num">2</div><b>نراجع الإعلان</b><p>نفتح الرابط ونتأكد أن الإعلان عن بعد فعلاً، وأنه مفتوح، ويقبل التقديم من الدول المكتوبة فيه.</p></div>
  <div class="step"><div class="num">3</div><b>نكتب الصفحة بالعربي</b><p>نكتب ملخصاً والمهام والمتطلبات بالعربي من نص الإعلان، دون نسخ ولصق، ثم يُنشر بعد المراجعة.</p></div>
</div>
<h3>ما نحتاجه منك</h3>
<ul>
  <li><b>رابط الإعلان أو التقديم:</b> على صفحة التوظيف لديكم أو على منصة توظيف معروفة، لا صفحة رئيسية ولا نموذج عام.</li>
  <li><b>اسم الشركة ونوع التعاقد:</b> دوام كامل، أو دوام جزئي، أو عقد، أو تدريب.</li>
  <li><b>الدول المسموح لها بالتقديم:</b> اذكرها بوضوح، وهل مصر من بينها. وإذا كانت الوظيفة مفتوحة من أي مكان فاكتب «من أي مكان».</li>
  <li><b>الراتب:</b> إذا نشرت الإعلان براتب نكتبه كما هو، وإذا لم يُنشر نكتب «غير معلن» ولا نخمّن رقماً.</li>
  <li><b>مهام ومتطلبات حقيقية:</b> الإعلانات الغامضة أو التي تطلب مالاً من المتقدم لا تُنشر هنا.</li>
</ul>
<p>نرفض الإعلان إذا لم يكن عن بعد، أو إذا كان الرابط لا يؤدي إلى إعلان حقيقي، أو إذا كان فيه أي طلب مال من المتقدم.</p>
<h2>إعلان مميز</h2>
<p>يحصل الإعلان المميز على موضع أعلى من غيره في الموقع:</p>
<ul>
  <li>مكان بارز في الصفحة الرئيسية.</li>
  <li>وسم «مميزة» على بطاقة الوظيفة في القوائم.</li>
  <li>ظهور في مقدمة صفحة التخصص وصفحة الدولة المرتبطة بالوظيفة.</li>
</ul>
<p>المقعد المميز لا يغيّر المراجعة: يُراجع الإعلان بالمعايير نفسها، والدفع لا يضمن النشر إذا لم يكن الإعلان مناسباً. وأي مقعد مدفوع يظهر عليه وسم واضح بأنه مدفوع، ليعرف القارئ الفرق.</p>
<h2>الأسعار</h2>
<p>${esc(site.companyPriceText)}</p>
<h2>تواصل مع إدارة الموقع</h2>
<p>لطلب نشر أو سؤال عن إعلان مميز، راسل إدارة الموقع:</p>
<p class="contact-mail"><a href="mailto:${esc(site.contactEmail)}?subject=${encodeURIComponent('نشر وظيفة — ' + site.name)}">${esc(site.contactEmail)}</a></p>
<p class="muted-note">اكتب في عنوان الرسالة «نشر وظيفة» أو «إعلان مميز» ليصل إلى المسؤول مباشرة.</p>`;

const contactHtml = site.contactEmail
  ? `<p>لأي استفسار، أو لإرسال وظيفة عن بعد ترغب في نشرها، أو للإبلاغ عن إعلان لا يعمل، راسلنا على:</p>
<p class="contact-mail"><a href="mailto:${esc(site.contactEmail)}">${esc(site.contactEmail)}</a></p>
<h2>للإبلاغ عن إعلان</h2>
<ul><li>رابط صفحة الوظيفة على موقعنا أو رابط الإعلان الأصلي.</li><li>سبب الإبلاغ: الرابط لا يعمل، الإعلان أُغلق، طلب رسوم، أو معلومات غلط.</li></ul>
<h2>لإرسال وظيفة</h2>
<ul><li>رابط الإعلان الأصلي على صفحة توظيف الشركة.</li><li>اسم الشركة ونوع التعاقد.</li><li>الدول المسموح لها بالتقديم، وهل تقبل مصر.</li></ul>
<p>نراجع كل طلب قبل النشر، والنشر مجاني ولا يأخذ منك أي بيانات دفع.</p>`
  : `<p class="notice">بريد الموقع قيد التجهيز وسيُضاف هنا قبل الإطلاق. حالياً أي ملاحظة أو إبلاغ يمكن إرساله عبر القناة التي عرفت منها الموقع.</p>
<h2>لو بتبلغ عن إعلان</h2>
<ul><li>رابط صفحة الوظيفة على موقعنا أو رابط الإعلان الأصلي.</li><li>سبب الإبلاغ: الرابط لا يعمل، الإعلان أُغلق، طلب رسوم، أو معلومات غلط.</li></ul>
<h2>لو بتبعت وظيفة</h2>
<ul><li>رابط الإعلان الأصلي على صفحة توظيف الشركة.</li><li>اسم الشركة ونوع التعاقد.</li><li>الدول المسموح لها بالتقديم، وهل تقبل مصر.</li></ul>
<p>نراجع كل طلب قبل النشر، والنشر مجاني.</p>`;

const privacyHtml = `
<p>هذه الصفحة توضح البيانات التي يتعامل معها ${esc(site.name)} وكيف، وأي خدمات خارجية قد تعمل على الموقع.</p>
<h2>لا حسابات ولا تسجيل</h2>
<p>الموقع لا يطلب إنشاء حساب، ولا يطلب اسماً أو بريداً أو رقم هاتف لتصفح الوظائف. لا تعليقات ولا نماذج تسجيل ولا رفع سيرة ذاتية.</p>
<h2>بيانات فنية</h2>
<p>مثل أي موقع، يمر الطلب عبر مزوّد الاستضافة الذي قد يسجل بيانات فنية أساسية (عنوان IP، نوع المتصفح، الصفحة المطلوبة) لأغراض التشغيل والأمان. لا نستخدم هذه البيانات لتعريف الأشخاص.</p>
<h2>ملفات تعريف الارتباط والإعلانات</h2>
<p>ملفات تعريف الارتباط على الموقع كلها من Google: واحدة للتحليلات، ولو ظهرت إعلانات تبقى من شبكات إعلانية مثل <b>Google AdSense</b> لتغطية تكلفة تشغيل الموقع. لا نضع ملفات تعريف ارتباط خاصة بنا، وهذه الشبكات تعمل بسياساتها الخاصة:</p>
<ul>
  <li>قد يستخدم مزوّدو الطرف الثالث، ومنهم Google، ملفات تعريف ارتباط لعرض إعلانات بناءً على زياراتك السابقة لهذا الموقع أو مواقع أخرى.</li>
  <li>استخدام Google لملف تعريف ارتباط الإعلانات (DoubleClick) يمكّنها وشركاءها من عرض إعلانات لك بناءً على زيارتك لموقعنا و/أو مواقع أخرى على الإنترنت.</li>
  <li>يمكنك إيقاف الإعلانات المخصصة من إعدادات إعلانات Google على الرابط <a href="https://www.google.com/settings/ads" target="_blank" rel="nofollow noopener">google.com/settings/ads</a>، أو إيقاف ملفات تعريف الارتباط لبعض مزوّدي الطرف الثالث من <a href="https://www.aboutads.info/choices/" target="_blank" rel="nofollow noopener">aboutads.info</a>.</li>
  <li>لمزيد من التفاصيل راجع <a href="https://policies.google.com/technologies/ads" target="_blank" rel="nofollow noopener">سياسة Google للإعلانات</a>.</li>
  <li>لا نتحكم في ملفات تعريف الارتباط التي تضعها شبكات الإعلانات، ولا في البيانات التي تجمعها.</li>
</ul>
<h2>التحليلات</h2>
<p>نستخدم Google Analytics لمعرفة عدد الزيارات والصفحات الأكثر زيارة، ونحسّن المحتوى على هذا الأساس. تسجّل الأداة بيانات عامة مثل الصفحة المطلوبة ونوع المتصفح والدولة، ولا نستخدمها لمعرفة هوية الزائر.</p>
<p>عند أول زيارة يسألك الموقع عن الموافقة على التحليلات، وإذا رفضت لا نحمّل أداة التحليلات إطلاقاً. يمكنك تغيير اختيارك في أي وقت من رابط «إعدادات ملفات تعريف الارتباط» في أسفل الصفحة.</p>
<p>وإذا أردت إيقافها من المتصفح نفسه، فهناك <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="nofollow noopener">إضافة رسمية من Google</a> توقف التحليلات على كل المواقع.</p>
<h2>الخطوط والملفات</h2>
<p>خطوط الموقع مستضافة عندنا ولا تُحمَّل من خوادم خارجية، فلا يُرسل عنوان IP الخاص بك إلى جهة أخرى أثناء تحميل الخطوط.</p>
<h2>الروابط الخارجية</h2>
<p>كل وظيفة تحتوي رابطاً لموقع الشركة أو منصة التوظيف. عند الضغط عليه تنتقل إلى موقع خارجي له سياسة خصوصية مستقلة، ولا نتحكم في محتواه أو بياناته.</p>
<h2>حقوقك</h2>
<p>إذا راسلتنا بالبريد نحتفظ بالرسالة للرد فقط، ويمكنك طلب حذفها في أي وقت. لو كنت في الاتحاد الأوروبي أو المملكة المتحدة، يمكنك الاعتراض على الإعلانات المخصصة من روابط الإيقاف أعلاه.</p>
<h2>التغييرات</h2>
<p>قد نحدّث هذه الصفحة، ويسري التحديث من تاريخ نشره عليها.</p>`;

const termsHtml = `
<p>باستخدامك ${esc(site.name)} فإنك توافق على الشروط التالية.</p>
<h2>طبيعة الموقع</h2>
<p>الموقع ينشر إعلانات وظائف عن بعد جمعناها من مصادر عامة، ويكتب لها ملخصاً بالعربي. لسنا طرفاً في عملية التوظيف ولا وكيلاً عن أي شركة، ولا نتحمل مسؤولية قرارات الشركات أو ردها أو عدم ردها.</p>
<h2>دقة المعلومات</h2>
<p>نتأكد أن الإعلان مفتوح وأن الرابط يعمل وقت المراجعة المذكورة في الصفحة، لكن الإعلانات تتغير. المرجع الرسمي دائماً هو الإعلان الأصلي على موقع الشركة، ويجب قراءته كاملاً قبل التقديم.</p>
<h2>محتوى الملخصات</h2>
<p>الملخصات والمتطلبات المكتوبة بالعربي من إعداد الموقع، وهي شرح وليست ترجمة رسمية للإعلان. النصوص الأصلية وشعارات الشركات مملوكة لأصحابها، وتُستخدم هنا للتعريف فقط.</p>
<h2>ما لا نضمنه</h2>
<ul>
  <li>لا نضمن القبول في أي وظيفة.</li>
  <li>لا نضمن استمرار أي إعلان مفتوحاً.</li>
  <li>لا نتحمل مسؤولية أي خسارة ناتجة عن الاعتماد على معلومات الموقع بدل الإعلان الأصلي.</li>
</ul>
<h2>الاستخدام المسموح</h2>
<p>يمكنك تصفح الموقع ومشاركة روابط الصفحات. لا يجوز نسخ محتوى الموقع العربي أو إعادة نشره كما هو، ولا استخدام أدوات آلية لسحب بيانات الموقع بشكل مكثف.</p>
<h2>الإعلانات</h2>
<p>قد يعرض الموقع إعلانات من شبكات خارجية. لا علاقة لنا بمحتوى الإعلانات أو بالمنتجات المعلن عنها، وتفاصيل ملفات تعريف الارتباط في <a href="/privacy/">سياسة الخصوصية</a>.</p>
<h2>الملكية</h2>
<p>تصميم الموقع ونصوصه العربية مملوكة لـ ${esc(site.name)}. أسماء الشركات وشعاراتها مملوكة لأصحابها.</p>
<h2>تعديل الشروط</h2>
<p>قد نحدّث هذه الشروط، ويسري التحديث من تاريخ نشره على هذه الصفحة.</p>`;

/* ---------------- feed / sitemap / robots ---------------- */
function feed() {
  const items = open.slice(0, 25).map((j) => `<item>
  <title>${esc(j.titleAr)} — ${esc(j.company)}</title>
  <link>${url(`/jobs/${j.slug}/`)}</link>
  <guid isPermaLink="true">${url(`/jobs/${j.slug}/`)}</guid>
  <pubDate>${new Date(j.datePosted + 'T09:00:00Z').toUTCString()}</pubDate>
  <description>${esc(j.summary)}</description>
</item>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>${esc(site.name)}</title>
<link>${site.baseUrl}/</link>
<description>${esc(site.description)}</description>
<language>ar</language>
<lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items}
</channel></rss>`;
}

/* lastmod should mean "this page's content changed", not "we built today".
   Listing pages take the newest review date among the jobs they show;
   written pages carry the date their text was last edited. */
const newest = (list) => list.reduce((a, j) => (j.lastReviewed > a ? j.lastReviewed : a), '2026-12-01');
const JOBS_NEWEST = newest(open);
const STATIC_UPDATED = {
  about: '2026-12-12', trust: '2026-12-12', companies: '2026-12-12',
  contact: '2026-12-12', privacy: '2026-12-13', terms: '2026-12-12',
};
function sitemap() {
  const urls = [
    ['/', JOBS_NEWEST, '1.0'], ['/jobs/', JOBS_NEWEST, '0.9'], ['/categories/', JOBS_NEWEST, '0.7'], ['/countries/', JOBS_NEWEST, '0.7'],
    ...categories.filter((c) => countIn(c.slug) > 0).map((c) => [`/categories/${c.slug}/`, newest(open.filter((j) => j.category === c.slug)), '0.7']),
    ...countries.filter((c) => c.built).map((c) => [`/countries/${c.slug}/`, newest(jobsForCountry(c.slug)), '0.6']),
    ...levels.filter((l) => jobsForLevel(l.key).length > 0).map((l) => [`/levels/${l.slug}/`, newest(jobsForLevel(l.key)), '0.6']),
    ...open.map((j) => [`/jobs/${j.slug}/`, j.lastReviewed, '0.8']),
    ...open.filter((j) => j.summaryEn).map((j) => [`/en/jobs/${j.slug}/`, j.lastReviewed, '0.6']),
    ['/en/countries/', JOBS_NEWEST, '0.5'],
    ...countries.filter((c) => c.built).map((c) => [`/en/countries/${c.slug}/`, newest(jobsForCountry(c.slug)), '0.5']),
    ['/en/levels/', JOBS_NEWEST, '0.4'],
    ...levels.map((l) => [`/en/levels/${l.slug}/`, newest(jobsForLevel(l.key)), '0.4']),
    ...guides.filter((g) => en.guides && en.guides[g.slug]).map((g) => [`/en/guides/${g.slug}/`, g.updated, '0.5']),
    ['/en/guides/', JOBS_NEWEST, '0.4'],
    ['/en/categories/', JOBS_NEWEST, '0.5'],
    ...categories.filter((c) => countIn(c.slug) > 0).map((c) => [`/en/categories/${c.slug}/`, newest(open.filter((j) => j.category === c.slug)), '0.5']),
    ...(guides.length ? [['/guides/', guides.reduce((a, g) => (g.updated > a ? g.updated : a), '2026-12-01'), '0.6'], ...guides.map((g) => [`/guides/${g.slug}/`, g.updated, '0.6'])] : []),
    ['/en/', JOBS_NEWEST, '0.7'], ['/en/jobs/', JOBS_NEWEST, '0.6'],
    ['/en/about/', STATIC_UPDATED.about, '0.3'], ['/en/trust/', STATIC_UPDATED.trust, '0.3'],
    ['/en/editorial/', STATIC_UPDATED.trust, '0.3'], ['/en/contact/', STATIC_UPDATED.contact, '0.2'],
    ['/en/privacy/', STATIC_UPDATED.privacy, '0.2'], ['/en/terms/', STATIC_UPDATED.terms, '0.2'],
    ['/about/', STATIC_UPDATED.about, '0.4'], ['/trust/', STATIC_UPDATED.trust, '0.5'], ['/companies/', STATIC_UPDATED.companies, '0.5'], ['/en/companies/', STATIC_UPDATED.companies, '0.4'],
    ['/editorial/', STATIC_UPDATED.trust, '0.5'], ['/contact/', STATIC_UPDATED.contact, '0.3'], ['/privacy/', STATIC_UPDATED.privacy, '0.2'], ['/terms/', STATIC_UPDATED.terms, '0.2'],
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([p, lm, pr]) => `  <url><loc>${url(p)}</loc><lastmod>${lm}</lastmod><priority>${pr}</priority></url>`).join('\n')}
</urlset>`;
}

/* ---------------- build ---------------- */
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.cpSync(path.join(ROOT, 'assets'), path.join(OUT, 'assets'), { recursive: true });

const write = (rel, html) => {
  const p = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, html);
};

write('index.html', homePage());
write('jobs/index.html', jobsIndexPage());
for (const j of jobs) write(`jobs/${j.slug}/index.html`, jobPage(j));
for (const j of jobs) if (j.summaryEn) write(`en/jobs/${j.slug}/index.html`, enJobPage(j));
write('categories/index.html', categoriesPage());
for (const c of categories) write(`categories/${c.slug}/index.html`, categoryPage(c));
write('countries/index.html', countriesPage());
for (const c of countries.filter((x) => x.built)) write(`countries/${c.slug}/index.html`, countryPage(c));
for (const l of levels.filter((x) => jobsForLevel(x.key).length > 0)) write(`levels/${l.slug}/index.html`, levelPage(l));
const editorialHtml = `
<p>توضح هذه الصفحة من يكتب المحتوى على ${site.name}، وما نكتبه بأنفسنا وما يأتي من صاحب الوظيفة، وكيف نتحقق قبل النشر، وكيف نصحّح عند الخطأ.</p>
<h2>من يكتب</h2>
<p>يكتب المحتوى فريق تحرير ${site.name}، ولا نستخدم نصوصاً مولّدة آلياً بديلاً عن قراءة الإعلان الأصلي. لكل صفحة وظيفة تاريخ نشر وتاريخ آخر مراجعة، ومصدر الإعلان الأصلي مذكور فيها.</p>
<h2>ما نكتبه وما يأتي من الشركة</h2>
<p>الملخص والمهام والمتطلبات ومستوى الخبرة والدول المؤهلة: هذه كتابتنا بالعربي بعد قراءة الإعلان الأصلي. أما اسم الشركة والراتب وأي أرقام أو شروط رسمية فتُنقل كما وردت في الإعلان. وإذا لم يذكر الإعلان راتباً نكتب أنه غير معلن ولا نقدّر رقماً من عندنا.</p>
<h2>كيف نتحقق</h2>
<p>نفتح رابط التقديم ونتأكد أن الإعلان ما زال موجوداً على صفحة توظيف الشركة أو منصة معروفة. الإعلانات المغلقة تُزال من قوائم الوظائف المفتوحة، وإذا بقيت لها صفحة تظل مكتوباً عليها أنها مغلقة. نعيد فحص الروابط دورياً ونذكر تاريخ آخر فحص على الصفحة.</p>
<h2>التصحيح</h2>
<p>إذا وجدت معلومة خاطئة أو رابطاً لا يعمل، ففي كل صفحة وظيفة زر إبلاغ. نراجع البلاغ ونصحّح أو نزيل الإعلان إذا ثبت خطؤه، ونحدّث تاريخ المراجعة. يظهر التصحيح على الصفحة نفسها، لا في مكان آخر.</p>
<h2>الإعلانات المميزة</h2>
<p>يظهر الإعلان المميز في موضع أوضح على الموقع، وهذا يتعلق بالترتيب فقط: ليس وعداً بالقبول، وليس وساطة في التوظيف، ولا نبيع ترتيب نتائج البحث. التقديم يتم دائماً على موقع الشركة نفسها.</p>`;

write('about/index.html', docPage({ slug:'about', title:'عن الموقع', description:`من يكتب ${site.name}، وكيف نختار الوظائف ونكتبها بالعربي، وسياسة التصحيح.`, html: aboutHtml, active:'about' }));
write('trust/index.html', docPage({ slug:'trust', title:'كيف نتحقق من الوظائف', description:'ما نفحصه قبل نشر أي وظيفة، وما لا نضمنه، وكيف تبلغ عن إعلان مشبوه.', html: trustHtml }));
write('companies/index.html', docPage({ slug:'companies', title:'للشركات', description:`انشر وظيفة عن بعد على ${site.name}: ما نحتاجه من الشركة، والإعلان المميز، والأسعار. التقديم للباحثين عن عمل مجاني.`, html: companiesHtml, active:'companies' }));
write('contact/index.html', docPage({ slug:'contact', title:'تواصل معنا', description:`راسل ${site.name} لإرسال وظيفة عن بعد أو للإبلاغ عن إعلان لا يعمل.`, html: contactHtml }));
write('privacy/index.html', docPage({ slug:'privacy', title:'سياسة الخصوصية', description:'البيانات التي يتعامل معها الموقع، وملفات تعريف الارتباط، وسياسة إعلانات Google.', html: privacyHtml }));
write('editorial/index.html', docPage({ slug:'editorial', title:'سياسة التحرير', description:`كيف يكتب فريق ${site.name} صفحات الوظائف، وما يأتي من الشركة، وكيف نتحقق ونصحّح.`, html: editorialHtml }));
write('terms/index.html', docPage({ slug:'terms', title:'شروط الاستخدام', description:`شروط استخدام ${site.name} وحدود مسؤوليتنا.`, html: termsHtml }));
if (guides.length) {
  write('guides/index.html', guidesIndex());
  for (const g of guides) write(`guides/${g.slug}/index.html`, guidePage(g));
}
write('en/index.html', enHomePage());
write('en/jobs/index.html', enJobsIndexPage());
for (const slug of ['about', 'contact', 'trust', 'editorial', 'privacy', 'terms', 'companies']) write(`en/${slug}/index.html`, enDocPage(slug));
write('en/categories/index.html', enCategoriesPage());
for (const c of categories.filter((x) => countIn(x.slug) > 0)) write(`en/categories/${c.slug}/index.html`, enCategoryPage(c));
write('en/countries/index.html', enCountriesPage());
for (const c of countries.filter((x) => x.built)) write(`en/countries/${c.slug}/index.html`, enCountryPage(c));
write('en/levels/index.html', enLevelsPage());
for (const l of levels) write(`en/levels/${l.slug}/index.html`, enLevelPage(l));
write('en/guides/index.html', enGuidesIndex());
for (const g of guides.filter((x) => en.guides && en.guides[x.slug])) write(`en/guides/${g.slug}/index.html`, enGuidePage(g));
const notFoundHtml = `
<section class="nf"><div class="wrap nf-inner">
  <div class="nf-code" aria-hidden="true">404</div>
  <h1>الصفحة غير موجودة</h1>
  <p class="nf-lead">قد يكون الرابط قديماً، أو أُزيلت الوظيفة لأن الإعلان أُغلق. جرّب البحث أو ابدأ من الأقسام.</p>
  <form class="search" action="/jobs/" method="get" role="search">
    <label for="nf-q" class="visually-hidden">ابحث في الوظائف</label>
    <input id="nf-q" name="q" type="search" placeholder="ابحث: دعم فني، ترجمة، تصميم…" autocomplete="off">
    <button class="btn btn-primary" type="submit">ابحث</button>
  </form>
  <div class="nf-links">
    <a class="strip-chip" href="/jobs/"><span class="strip-ic">${icon('briefcase')}</span><span>كل الوظائف (${open.length})</span></a>
    <a class="strip-chip" href="/categories/"><span class="strip-ic">${icon('code')}</span><span>الأقسام</span></a>
    <a class="strip-chip" href="/countries/"><span class="strip-flag" aria-hidden="true">🌍</span><span>حسب الدولة</span></a>
    <a class="strip-chip" href="/guides/"><span class="strip-ic">${icon('translate')}</span><span>الأدلة</span></a>
  </div>
  ${open.length ? `<div class="nf-jobs"><div class="section-head"><div><div class="label">أحدث الوظائف</div><h2>وظائف مفتوحة الآن</h2></div><a class="link-more" href="/jobs/">كل الوظائف ${icon('arrow')}</a></div>
  <div class="job-grid">${open.slice(0, 3).map(jobCard).join('')}</div></div>` : ''}
</div></section>`;
write('404.html', layout({
  title: `الصفحة غير موجودة | ${site.name}`,
  description: 'الصفحة التي تبحث عنها غير موجودة.',
  canonical: url('/404.html'), noindex: true,
  content: notFoundHtml,
}));
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), sitemap());
const sitemapAudit = auditSitemap();
fs.writeFileSync(path.join(OUT, '_headers'), `/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: SAMEORIGIN
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: geolocation=(), microphone=(), camera=()

/assets/fonts/*
  Cache-Control: public, max-age=31536000, immutable

/assets/*
  Cache-Control: public, max-age=604800
`);
// The git-connected Pages project also builds this dist on a pages.dev hostname that is not
// the site's address. It redirects everything to the real domain; the direct-upload deploy for
// the real domain strips this file so the canonical host never redirects to itself.
fs.writeFileSync(path.join(OUT, '_redirects'), `/* ${site.baseUrl.replace(/\/$/, '')}/:splat 301\n`);
fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${url('/sitemap.xml')}\n`);
fs.writeFileSync(path.join(OUT, 'feed.xml'), feed());
if (site.adsense && site.adsense.publisherId) {
  fs.writeFileSync(path.join(OUT, 'ads.txt'), `google.com, ${site.adsense.publisherId.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);
}
const pages = fs.readdirSync(OUT, { recursive: true }).filter((f) => String(f).endsWith('.html')).length;
console.log(`✓ built ${pages} pages · ${open.length} open jobs · ${categories.length} categories · ${countries.filter((c) => c.built).length} countries`);
const sitemapOk = reportSitemapAudit(sitemapAudit);
const countsOk = auditCounts(open.length);
if (!sitemapOk || !countsOk) process.exit(1);
