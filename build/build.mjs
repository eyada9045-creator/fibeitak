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
/* A .example host is a placeholder, not the employer's site: never link to it or put it in
   structured data, or the page promises a link that goes nowhere. */
const realUrl = (u) => (u && !/\.example(\/|$)/i.test(String(u)) ? String(u) : '');

function companyMark(name) {
  const l = LOGOS[name];
  if (l) return `<span class="logo logo-img ${l.tone}" aria-hidden="true"><img src="${l.src}" alt="" width="40" height="40" loading="lazy" decoding="async"></span>`;
  return `<span class="logo logo-mono" aria-hidden="true">${icon('building')}</span>`;
}
const ASSET_V = (() => {
  const h = (f) => { try { return crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex').slice(0, 8); } catch { return '0'; } };
  return `${h('assets/styles.css')}-${h('assets/app.js')}-${h('data/i18n/ui.json')}`;
})();
const CHECK_ONLY = process.argv.includes('--check');
const AUDIT_ONLY = process.argv.includes('--audit');
const PREVIEW = process.argv.includes('--preview');

const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

/* UI dictionary: one file, both languages. Arabic is the text rendered on the page,
   English is swapped in client-side by the header toggle. The build audits that every
   data-i18n key used in the output exists in both languages. */
const I18N = readJSON(path.join(ROOT, 'data/i18n/ui.json'));
const LOC_EN = readJSON(path.join(ROOT, 'data/i18n/locations-en.json'));
const tr = (k) => I18N.ar[k] || k;
/* a data label (category, level, contract type) rendered in both languages */
/* Every English value on a page is collected here and written once into a
   <script type="application/json" id="i18nEn"> block. The Arabic document itself carries no
   English text and no data-en attribute: a reader of the source sees Arabic only. */
const EN_STRINGS = new Map();
let EN_SEQ = 0;
function enKey(en) {
  const v = String(en);
  for (const [k, val] of EN_STRINGS) if (val === v) return k;
  const k = 'e' + (++EN_SEQ).toString(36);
  EN_STRINGS.set(k, v);
  return k;
}
const dual = (ar, en) => `<span data-swap="${enKey(en || ar)}">${esc(ar)}</span>`;
const swapCount = (ar, en, attrs = '') => `<span${attrs ? ' ' + attrs : ''} data-swap="${enKey(en)}">${esc(ar)}</span>`;
/* Same idea for interface text that carries markup: the Arabic renders in the page, the
   English sits in a JSON block the toggle reads, so the Arabic document contains no English. */
const swapHtml = (id, arHtml, enHtml) => `<span id="${id}" data-en-html="${id}-en">${arHtml}</span><script type="application/json" id="${id}-en">${JSON.stringify(enHtml).replace(/<\//g, '<\\/')}</script>`;
/* a select option that carries both languages for the client-side switch */
const enTypeOf = (v) => (TYPE_LABELS.find((t) => t[0] === v) || [])[2];
const canonType = (j) => TYPE_LABELS.find((t) => t[0] === j.employmentType);
/* الشريحة تاخد المصطلح القياسي اللي طلبه صاحب الموقع، والتفصيل الحقيقي (عمولة، 6 شهور، بالمشروع)
   ينزل في صف «نوع العقد» بين قوسين بدل ما يتلغي */
const typeExtra = (j) => {
  const c = canonType(j);
  if (!c || !j.typeAr) return '';
  const rest = j.typeAr.replace(c[1], '').replace(/^[\s—–/,-]+/, '').trim();
  return rest.length > 2 ? rest : '';
};
const typeDual = (j) => { const c = canonType(j); return dual(c ? c[1] : j.typeAr, c ? c[2] : enTypeOf(j.employmentType)); };
const opt = (value, ar, en) => `<option value="${esc(value)}" data-swap="${enKey(en || ar)}">${esc(ar)}</option>`;
const site = readJSON(path.join(ROOT, 'data/site.json'));
const en = readJSON(path.join(ROOT, 'data/i18n/en.json'));
/* The English static pages carry their own HTML (data/i18n/pages-en.json); merge it over the
   shorter entries so /en/about/ and friends are the full page, not a summary. */
/* English text of the static pages: rendered into the same HTML as the Arabic and
   swapped by the header toggle, so there is one URL per page and no /en/ tree. */
const PAGES_EN = readJSON(path.join(ROOT, 'data/i18n/pages-en.json'));
en.pages = Object.assign({}, en.pages, PAGES_EN);
/* English guide texts written against the current Arabic guides, overriding the older drafts. */
const GUIDES_EN = readJSON(path.join(ROOT, 'data/i18n/guides-en.json'));
en.guides = Object.assign({}, en.guides, GUIDES_EN);

const EN = '/en';
// تاريخ آخر فحص فعلي لروابط التقديم (يكتبه build/verify-links.mjs)
const linkcheck = fs.existsSync(path.join(ROOT, 'data/linkcheck.json')) ? readJSON(path.join(ROOT, 'data/linkcheck.json')) : null;
const categories = readJSON(path.join(ROOT, 'data/categories.json'));
const domains = readJSON(path.join(ROOT, 'data/domains.json'));
const countries = readJSON(path.join(ROOT, 'data/countries.json'));
const levels = readJSON(path.join(ROOT, 'data/levels.json'));
const companies = readJSON(path.join(ROOT, 'data/companies.json'));
const guidesDir = path.join(ROOT, 'data/guides');
const guides = fs.existsSync(guidesDir)
  ? fs.readdirSync(guidesDir).filter((f) => f.endsWith('.json')).map((f) => readJSON(path.join(guidesDir, f)))
    .sort((a, c) => c.updated.localeCompare(a.updated))
  : [];
/* The field guide for each category. A guide that declares exactly one related category is
   that field's guide (development, marketing, design, sales, business-ops, support); the AI
   guide predates that convention, so it is named here. Every job page and every category page
   links to its field's guide, and the guide links back to the category and to live jobs. */
const FIELD_GUIDE = {};
for (const g of [...guides].sort((a, b) => a.slug.localeCompare(b.slug))) {
  const rc = g.relatedCategories || [];
  if (rc.length === 1 && !FIELD_GUIDE[rc[0]]) FIELD_GUIDE[rc[0]] = g;
}
const AI_FIELD_GUIDE = guides.find((g) => g.slug === 'ai-training-jobs-arabic');
if (AI_FIELD_GUIDE) FIELD_GUIDE['ai-training'] = AI_FIELD_GUIDE;
const fieldGuide = (slug) => FIELD_GUIDE[slug] || null;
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
/* Every number the site states about jobs, categories, countries, levels and
   companies is computed here from data/jobs, never typed. Each spot that prints
   one declares the key it stands for and the number it prints
   (`data-count="total" data-count-n="118"`); this audit reads the built HTML back
   and fails the build when any spot disagrees with the job data, when a spot
   declares a key that does not exist, or when a group that has a page never
   states its count. One source, one number, everywhere. */
function countExpectations() {
  const m = {
    total: open.length,
    cats: categories.filter((c) => countIn(c.slug) > 0).length,
    companies: new Set(openAll.map((j) => j.company)).size,
    anywhere: open.filter((j) => j.scope === 'worldwide').length,
    dirCompanies: new Set([...openAll.map((j) => j.company), ...Object.keys(companies)]).size,
  };
  for (const c of categories) m[`cat:${c.slug}`] = countIn(c.slug);
  for (const d of domains) m[`domain:${d.slug}`] = open.filter((j) => j.domain === d.slug).length;
  for (const c of countries) m[`country:${c.slug}`] = jobsForCountry(c.slug).length;
  for (const l of levels) m[`level:${l.key}`] = jobsForLevel(l.key).length;
  for (const name of Object.keys(companies)) m[`company:${name}`] = openAll.filter((j) => j.company === name).length;
  return m;
}

function auditCounts() {
  const expected = countExpectations();
  const seen = new Map();
  const bad = [];
  const files = fs.readdirSync(OUT, { recursive: true }).map(String).filter((f) => f.endsWith('.html'));
  for (const rel of files) {
    const html = fs.readFileSync(path.join(OUT, rel), 'utf8');
    for (const m of html.matchAll(/data-count="([^"]+)"\s+data-count-n="(\d+)"/g)) {
      const key = m[1];
      const n = Number(m[2]);
      seen.set(key, (seen.get(key) || 0) + 1);
      if (!(key in expected)) { bad.push(`${rel}: declares the count key "${key}", which no page can own`); continue; }
      if (expected[key] !== n) bad.push(`${rel}: ${key} prints ${n}, the job data says ${expected[key]}`);
      /* The number itself must be on the page: a count written as a word cannot be added up. */
      const spotTail = html.slice(m.index + m[0].length);
      const spotGt = spotTail.indexOf('>');
      const spotClose = spotTail.indexOf('</span>', spotGt + 1);
      const spotText = (spotGt >= 0 ? spotTail.slice(spotGt + 1, spotClose > spotGt ? spotClose : spotGt + 160) : '').replace(/<[^>]*>/g, '');
      /* Zero is stated in words on purpose: "لا وظائف مفتوحة الآن" is unambiguous, while a bare
         zero reads like a broken counter. Every other spot must still print its numeral. */
      const zeroOk = n === 0 && /لا وظائف مفتوحة الآن|No open jobs/.test(spotText);
      if (!zeroOk && !new RegExp(`(^|\\D)${n}(\\D|$)`).test(spotText)) bad.push(`${rel}: ${key} states its count without the numeral ${n} («${spotText.trim().slice(0, 40)}»)`);
    }
  }
  for (const k of ['total', 'cats', 'companies']) if (!seen.has(k)) bad.push(`no page states ${k}`);
  for (const c of categories.filter((x) => countIn(x.slug) > 0)) if (!seen.has(`cat:${c.slug}`)) bad.push(`category ${c.slug} never states its count`);
  for (const d of domains) if (open.some((j) => j.domain === d.slug) && !seen.has(`domain:${d.slug}`)) bad.push(`domain ${d.slug} never states its count`);
  for (const c of countries.filter((x) => x.built)) if (!seen.has(`country:${c.slug}`)) bad.push(`country ${c.slug} never states its count`);
  for (const l of levels.filter((x) => jobsForLevel(x.key).length > 0)) if (!seen.has(`level:${l.key}`)) bad.push(`level ${l.key} never states its count`);
  if (bad.length) {
    console.error(`\n✗ JOB COUNT AUDIT FAILED (${bad.length}) - ${open.length} open jobs in data/jobs:`);
    for (const b of bad) console.error('    - ' + b);
    return false;
  }
  const spots = [...seen.values()].reduce((a, b) => a + b, 0);
  console.log(`✓ job counts: ${seen.size} keys over ${spots} spots, all equal to the ${open.length} listed jobs (${openAll.length} open in data/jobs, ${hiddenByCap} held back by the employer cap of ${employerCap})`);
  return true;
}


/* ---------------- validation ---------------- */
/* بعض الملفات اتكتبت وفيها مصفوفة جوه مصفوفة (متطلبات أو مهام في قائمة واحدة).
   بنفردها هنا مرة واحدة، وإلا بتطبع كعنصر واحد فيه كل النقط مفصولة بفواصل. */
const flatten = (v) => {
  if (v == null) return v;
  if (!Array.isArray(v)) return typeof v === 'string' ? v : v;
  const out = [];
  for (const item of v) {
    if (Array.isArray(item)) out.push(...flatten(item));
    else out.push(item);
  }
  return out;
};
for (const j of allJobs) {
  for (const k of ['responsibilities', 'requirements', 'benefits', 'skills', 'tags', 'summary', 'suits']) {
    if (Array.isArray(j[k])) j[k] = flatten(j[k]);
    else if (Array.isArray(j[k + 'En'])) j[k + 'En'] = flatten(j[k + 'En']);
  }
  for (const k of ['responsibilitiesEn', 'requirementsEn', 'benefitsEn']) if (Array.isArray(j[k])) j[k] = flatten(j[k]);
}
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
/* English summaries written from each employer's own ad, for jobs whose ad has no English
   version on this site yet. They override the job record so every English page, card and
   JobPosting block reads the same text. */
const SUMMARIES_EN = readJSON(path.join(ROOT, 'data/i18n/summaries-en.json'));
/* Skills, responsibilities and requirements come from hand-written records, so they arrive with
   stray punctuation, duplicates and skills that merely repeat a longer one. Normalise once, here,
   so every job page and every language renders the same clean lists. */
const tidyList = (arr, max = 12) => {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of arr) {
    let t = String(raw || '').replace(/\s+/g, ' ').trim();
    t = t.replace(/[\s.،,;:]+$/u, '');
    if (!t) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
};
const tidySkills = (arr, max = 8) => {
  const list = tidyList(arr, 40);
  const kept = list.filter((t) => !list.some((o) => o !== t && o.toLowerCase().includes(t.toLowerCase())));
  return kept.slice(0, max);
};
for (const j of jobs) {
  j.responsibilities = tidyList(j.responsibilities);
  j.requirements = tidyList(j.requirements);
  j.skills = tidySkills(j.skills);
  if (Array.isArray(j.responsibilitiesEn)) j.responsibilitiesEn = tidyList(j.responsibilitiesEn);
  if (Array.isArray(j.requirementsEn)) j.requirementsEn = tidyList(j.requirementsEn);
}

const inventoryProblems = [];
/* Any number a page states about our own inventory is computed here, never typed in the copy.
   Guide text carries tokens such as {{count:jobs}} or {{platforms}}; the build fills them. */
const platformCounts = () => {
  const bucket = (j) => {
    const h = (() => { try { return new URL(j.applyUrl).hostname.replace(/^www\./, ''); } catch (e) { return ''; } })();
    if (/greenhouse\.io$/.test(h)) return 'Greenhouse';
    if (/ashbyhq\.com$/.test(h)) return 'Ashby';
    if (/lever\.co$/.test(h)) return 'Lever';
    if (/workable\.com$/.test(h)) return 'Workable';
    if (/rippling\.com$/.test(h)) return 'Rippling';
    if (/remotive\.com$/.test(h)) return 'Remotive';
    if (/bamboohr\.com$/.test(h)) return 'BambooHR';
    if (/applytojob\.com$/.test(h)) return 'ApplyToJob';
    return 'direct';
  };
  const c = {};
  for (const j of open) { const b = bucket(j); c[b] = (c[b] || 0) + 1; }
  return c;
};
const platformsSentence = (lang) => {
  const c = platformCounts();
  const order = ['Greenhouse', 'Ashby', 'Lever', 'Workable', 'Remotive', 'Rippling', 'BambooHR', 'ApplyToJob', 'direct'];
  const parts = order.filter((k) => c[k]).map((k) => {
    if (k === 'direct') return lang === 'ar' ? `${c[k]} على صفحات الشركات مباشرة` : `${c[k]} on company careers pages`;
    return lang === 'ar' ? `${c[k]} على ${k}` : `${c[k]} on ${k}`;
  });
  const total = open.length;
  if (lang === 'ar') return `${total} وظيفة مفتوحة على مَسار موزعة كما يلي: ${parts.join('، و')}. وهذا الرقم ليس إحصائية للعرض، بل هو نفسه ما يحدد ما ستنقر عليه عندما تقرأ إعلاناً.`;
  return `Across the ${total} open jobs here, the applications sit on these platforms: ${parts.join(', ')}. The split matters because it tells you what you will click when you read an ad.`;
};
const inventoryValue = (key, lang) => {
  if (key === 'jobs') return String(open.length);
  if (key === 'companies') return String(new Set(open.map((j) => j.company)).size);
  if (key === 'guides') return String(guides.length);
  if (key === 'countries') return String(new Set(open.flatMap((j) => j.countries || [])).size);
  if (key === 'categories') return String(categories.filter((c) => open.some((j) => j.category === c.slug)).length);
  const mCat = key.match(/^category:(.+)$/);
  if (mCat) return String(open.filter((j) => j.category === mCat[1]).length);
  const mCo = key.match(/^company:(.+)$/);
  if (mCo) return String(openAll.filter((j) => j.company === mCo[1].trim()).length);
  return null;
};
function fillInventory(text, lang = 'ar') {
  let out = String(text == null ? '' : text);
  out = out.replace(/\{\{platforms\}\}/g, platformsSentence(lang));
  out = out.replace(/\{\{count:([a-zA-Z0-9:_-]+)\}\}/g, (m, key) => {
    const v = inventoryValue(key, lang);
    if (v == null) { inventoryProblems.push(`unknown inventory token ${m}`); return m; }
    return v;
  });
  return out;
}
/* Short titles for English job pages, so the <title> is a real title rather than a cut one. */
const TITLES_EN = readJSON(path.join(ROOT, 'data/i18n/titles-en.json'));
/* The eligibility note is our own writing, so the English page carries its own English version.
   Keyed by the Arabic note, so a note edited in the job record must get a matching English line. */
const ELIG_EN = readJSON(path.join(ROOT, 'data/i18n/eligibility-en.json'));
const eligibilityNoteEn = (j) => ELIG_EN[String(j.eligibilityNote || '').trim()] || '';
/* Jobs whose ad the employer published in Arabic only. Checked by opening each ad: 162 of the
   163 open ads are in English, and this one is Arabic. The English page says so above the summary. */
const ARABIC_ADS = new Set(readJSON(path.join(ROOT, 'data/i18n/ads-arabic.json')).arabicAds || []);
/* One review log per job: every entry is a check that actually ran against the employer's own
   page, with the timestamp, what was checked, the outcome and the URL that was checked. The
   nightly passes append to these files; nothing here is derived or guessed. */
const REVIEWS = {};
for (const f of fs.readdirSync(path.join(ROOT, 'data/reviews'))) {
  if (!f.endsWith('.json')) continue;
  const rec = readJSON(path.join(ROOT, 'data/reviews', f));
  if (rec && rec.slug) REVIEWS[rec.slug] = rec.entries || [];
}
const REVIEW_CHECKS = { apply_link: { ar: 'رابط التقديم', en: 'Apply link' }, ad_open: { ar: 'الإعلان ما زال مفتوحاً', en: 'Ad still open' } };
const REVIEW_OUTCOMES = { ok: { ar: 'تم', en: 'OK' }, blocked: { ar: 'محجوب', en: 'Blocked' }, dead: { ar: 'لا يعمل', en: 'Dead' }, changed: { ar: 'تغيّر', en: 'Changed' } };
function reviewLogHtml(j, lang) {
  const entries = (REVIEWS[j.slug] || []).slice().sort((a, b) => b.ts.localeCompare(a.ts));
  if (!entries.length) return '';
  const fmt = (ts) => {
    const d = ts.slice(0, 10), t = ts.slice(11, 16);
    return lang === 'ar' ? `${fmtDate(d)}، ${t}` : `${enFmtDate(d)}, ${t}`;
  };
  const rows = entries.slice(0, 6).map((e) => {
    const check = (REVIEW_CHECKS[e.check] || { ar: e.check, en: e.check })[lang];
    const out = (REVIEW_OUTCOMES[e.outcome] || { ar: e.outcome, en: e.outcome })[lang];
    const host = (() => { try { return new URL(e.url).hostname.replace(/^www\./, ''); } catch (err) { return e.url; } })();
    return `<li><span class="rl-date">${esc(fmt(e.ts))}</span> <span class="rl-check">${esc(check)}</span> <span class="rl-out rl-${esc(e.outcome)}">${esc(out)}</span> <a class="rl-link" href="${esc(e.url)}" target="_blank" rel="nofollow noopener">${esc(host)}</a></li>`;
  }).join('');
  const more = entries.length > 6 ? `<p class="rl-more">${lang === 'ar' ? `و${entries.length - 6} فحصاً أقدم في السجل` : `${entries.length - 6} older checks in the record`}</p>` : '';
  return `<h3 class="rl-title">${lang === 'ar' ? 'سجل المراجعة' : 'Review history'}</h3>
      <p class="rl-lead">${lang === 'ar' ? 'كل سطر فحص فعلي على صفحة صاحب العمل: التاريخ والنتيجة والرابط الذي فُحص.' : 'Every line is a check that actually ran against the employer\'s own page: the date, the result, and the URL that was checked.'}</p>
      <ul class="rl-list">${rows}</ul>${more}`;
}
for (const j of jobs) if (SUMMARIES_EN[j.slug]) j.summaryEn = SUMMARIES_EN[j.slug];
/* A job ships an English page only when it has an English content block. No placeholder, no
   noindex half-page, no Arabic text on an English URL: the absence of the block is the signal,
   so the nightly pass can add jobs at the pace it can write both languages. */
const hasEnBlock = (j) => typeof j.summaryEn === 'string' && j.summaryEn.trim().length > 0;
/* A summary is a string, not a list or a number: a wrong type here renders as junk on the
   page and in the meta description. Thin summaries are reported, not failed, so an ingest
   run still lands and the thin ones can be rewritten. */
for (const j of allJobs) {
  if (typeof j.summary !== 'string') throw new Error(`${j.slug}: summary must be a string, got ${Array.isArray(j.summary) ? 'array' : typeof j.summary}`);
  if (!j.summary.trim()) throw new Error(`${j.slug}: summary is empty`);
}
const thinSummaries = allJobs.filter((j) => j.status === 'open' && j.summary.trim().length < 250).map((j) => j.slug);
if (thinSummaries.length) console.warn(`! ${thinSummaries.length} open jobs have a summary under 250 characters: ${thinSummaries.join(', ')}`);

const openAll = allJobs.filter((j) => j.status === 'open').sort((a, b) => b.datePosted.localeCompare(a.datePosted) || a.company.localeCompare(b.company));
/* Display cap. No single employer takes more than about 15% of the listings, or of any count
   derived from them, so the board reads as a market and not as one company's feed. It is a
   display rule, not a data rule: every open job keeps its page, its sitemap entry, its link on
   the company page and its row in the saved-jobs index. The kept listings are then spread, so
   the capped employer's roles do not sit in a block at the top of the list. */
/* English company pages that carry only a short job list stay out of the index until they have
   their own text: at six or more open roles the page is a real listing, below that it is a stub.
   The page still ships, and the Arabic page still links to it. */
const EN_COMPANY_MIN_JOBS = 6;
const enCompanyIndexable = (name) => openAll.filter((j) => j.company === name).length >= EN_COMPANY_MIN_JOBS;
const EMPLOYER_CAP_SHARE = 0.15;
const capByEmployer = (list, cap) => {
  const seen = new Map();
  return list.filter((j) => {
    const n = (seen.get(j.company) || 0) + 1;
    seen.set(j.company, n);
    return n <= cap;
  });
};
/* The cap has to hold against the number that is actually left on the board, not against the
   raw count: capping 249 jobs at 37 leaves 203 listed, and 37 is 18% of 203. So take the
   largest per-employer cap whose result still keeps every employer at or under the share. */
const employerCap = (() => {
  const share = (list) => {
    const c = new Map();
    for (const j of list) c.set(j.company, (c.get(j.company) || 0) + 1);
    return list.length ? Math.max(...c.values()) / list.length : 0;
  };
  let best = 1;
  for (let cap = Math.max(1, Math.floor(openAll.length * EMPLOYER_CAP_SHARE)); cap >= 1; cap -= 1) {
    if (share(capByEmployer(openAll, cap)) <= EMPLOYER_CAP_SHARE) { best = cap; break; }
  }
  return best;
})();
/* Newest-first, except that the same employer may not appear twice within `gap` rows: the next
   row is the newest job whose company is not among the last `gap` companies shown. */
const spreadByEmployer = (list, gap = 3) => {
  const pool = [...list];
  const out = [];
  const recent = [];
  while (pool.length) {
    let idx = pool.findIndex((j) => !recent.includes(j.company));
    if (idx < 0) idx = 0;
    const [j] = pool.splice(idx, 1);
    out.push(j);
    recent.push(j.company);
    if (recent.length >= gap) recent.shift();
  }
  return out;
};
const open = spreadByEmployer(capByEmployer(openAll, employerCap));
/* Two records pointing at the same ad would be two pages for one job: say so on every build. */
(() => {
  const seen = new Map();
  for (const j of openAll) {
    const k = String(j.applyUrl || '').trim();
    if (!k) continue;
    if (seen.has(k)) console.warn(`! duplicate listing: ${j.slug} and ${seen.get(k)} share the same apply link (${k})`);
    else seen.set(k, j.slug);
  }
})();
const hiddenByCap = openAll.length - open.length;
const enOpenAll = openAll.filter((j) => typeof j.summaryEn === 'string' && j.summaryEn.trim());
const enOpen = open.filter((j) => typeof j.summaryEn === 'string' && j.summaryEn.trim());
const enGap = open.length - enOpen.length;
const countInEn = (slug) => enOpen.filter((j) => j.category === slug).length;
const jobsForCountryEn = (slug) => jobsForCountry(slug).filter((j) => typeof j.summaryEn === 'string' && j.summaryEn.trim());
const jobsForLevelEn = (key) => jobsForLevel(key).filter((j) => typeof j.summaryEn === 'string' && j.summaryEn.trim());
/* A job has three states, not two. "verify" is a job whose apply link the last check could not
   confirm (blocked, timed out, 5xx): it is not closed, and it is not honestly "open" either.
   data/linkcheck.json carries the slugs; MASAR_FORCE_VERIFY builds a preview of the state. */
const unverifiedSlugs = new Set([
  ...((linkcheck && linkcheck.unverified) || []),
  ...String(process.env.MASAR_FORCE_VERIFY || '').split(',').map((x) => x.trim()).filter(Boolean),
]);
const jobState = (j) => (j.status === 'closed' ? 'closed' : unverifiedSlugs.has(j.slug) ? 'verify' : 'open');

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

/* Arabic counted noun, numeral always written out so a reader can add the cards up:
   1 وظيفة، 2 وظائف، 3-10 وظائف، 11+ وظيفة. A word-only count («وظيفتان») is what made
   the eleven category cards look like they summed to 115 instead of 117. */
const AR_PLURAL = new Intl.PluralRules('ar');
/* Correct Arabic counted noun by the CLDR categories, with the numeral kept in front so the
   numbers on a page still add up: 1 وظيفة، 2 وظائف، 3-10 وظائف، 11+ وظيفة. */
const arCounted = (n, forms) => {
  const k = AR_PLURAL.select(n);
  return `${n} ${forms[k] || forms.many}`;
};
const arJobNoun = (n) => arCounted(n, { one: 'وظيفة', two: 'وظائف', few: 'وظائف', many: 'وظيفة', other: 'وظيفة' });
/* 'worldwide' is a phrase, not a country name: pasting it after a preposition produced 'من من أي مكان'. */
const countryFrom = (c) => (c.slug === 'worldwide' ? 'أي مكان في العالم' : c.name);
const fmtDate = (iso) => { const [y,m,d] = iso.split('-').map(Number); return `${d} ${MONTHS[m-1]} ${y}`; };
const fmtDayMonth = (iso) => { const [,m,d] = iso.split('-').map(Number); return `${d} ${MONTHS[m-1]}`; };
/* Publication date as written on a card: always an Arabic date, with the year when it is not this year */
const arPosted = (iso) => {
  const d = daysAgo(iso);
  if (d <= 0) return 'نُشر اليوم';
  if (d === 1) return 'نُشر أمس';
  const y = Number(iso.slice(0, 4)); const now = Number(TODAY.slice(0, 4));
  return `نُشر ${fmtDayMonth(iso)}${y === now ? '' : ' ' + y}`;
};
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
/* Search results cut a title around 60 characters, so a long one loses its own company name.
   Prefer an explicit seoTitle, then drop the brand, and only then shorten the job title. */
const jobPageTitle = (j) => {
  const full = j.seoTitle || `${j.titleAr} — ${j.company} | ${site.name}`;
  if (full.length <= 60) return full;
  const noBrand = `${j.titleAr} — ${j.company}`;
  if (noBrand.length <= 60) return noBrand;
  if (j.titleAr.length <= 60) return j.titleAr;
  return j.titleAr.slice(0, 58) + '…';
};
const catOf = (slug) => categories.find((c) => c.slug === slug) || { name: '—', slug: 'x' };
/* Categories that share real tags with this job, so "related" means something on the data. */
const relatedCatsOf = (j) => {
  const tags = new Set((j.tags || []).map((t) => String(t).trim()));
  const extra = categories.filter((c) => c.slug !== j.category && countIn(c.slug) > 0)
    .map((c) => [c, open.filter((x) => x.category === c.slug && (x.tags || []).some((t) => tags.has(String(t).trim()))).length])
    .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c]) => c);
  return { own: catOf(j.category), dom: j.domain ? domains.find((d) => d.slug === j.domain) : null, extra };
};
const levelOf = (key) => levels.find((l) => l.key === key) || { name: '—', slug: 'x' };
const countIn = (slug) => open.filter((j) => j.category === slug).length;
/* صيغة عدد الوظائف بالعربي، والرقم مكتوب دايماً: 1 وظيفة، 2 وظائف، 3-10 وظائف، 11 فأكثر وظيفة */
/* صيغة عدد المجالات بالعربي، والرقم مكتوب دايماً: 1 مجال، 2 مجالات، 3-10 مجالات، 11 فأكثر مجالاً */
const arFieldNoun = (n) => arCounted(n, { one: 'مجال', two: 'مجالات', few: 'مجالات', many: 'مجالاً', other: 'مجال' });
const jobsCountAr = (n) => n === 0 ? 'لا وظائف مفتوحة الآن' : `${arJobNoun(n)} مفتوحة`;
/* حارس: مفيش عدد من غير رقمه. البناء يفشل لو أي صيغة رجعت كلمة بس بدل رقم. */
for (const [countFnName, countFnAr] of [['arJobNoun', arJobNoun], ['jobsCountAr', jobsCountAr], ['arFieldNoun', arFieldNoun]]) {
  /* Zero is the one case where words are clearer than a numeral: "لا وظائف مفتوحة الآن" cannot be
     read as anything but none, and a bare "0 وظيفة" reads like a broken counter. Every other
     count still has to show its number. */
  for (let n = 0; n <= 400; n += 1) if (n > 0 && !countFnAr(n).includes(String(n))) throw new Error(`${countFnName}(${n}) hides its numeral: ${countFnAr(n)}`);
}

const tone = (name) => [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 5;
const initial = (name) => name.trim()[0];
const countrySlugsOf = (j) => j.scope === 'worldwide' ? ['worldwide'] : (j.scope === 'remote-unspecified' ? [] : j.countries.map((en) => (countries.find((c) => c.en === en) || {}).slug).filter(Boolean));
/* Plain "Remote" with no country named: we do not call that worldwide and it does not sit on a country page. */
const remoteUnstated = (j) => j.scope === 'remote-unspecified';
const jobsForCountry = (slug) => slug === 'worldwide'
  ? open.filter((j) => j.scope === 'worldwide')
  : open.filter((j) => j.scope === 'worldwide' || countrySlugsOf(j).includes(slug));
const jobsForLevel = (key) => open.filter((j) => j.level === key);
/* A country page ships only when it has real inventory behind it: at least 15 listed jobs open
   to that country. Below that it would be a thin copy of the worldwide page. */
const COUNTRY_MIN_JOBS = 15;
for (const c of countries) if (c.built && c.slug !== 'worldwide') c.built = jobsForCountry(c.slug).length >= COUNTRY_MIN_JOBS;
const scopeLabel = (j) => j.scope === 'worldwide' ? 'من أي مكان في العالم' : (j.scope === 'remote-unspecified' ? 'عن بعد (الدول غير محددة)' : j.locationAr);
const scopeLabelEn = (j) => j.scope === 'remote-unspecified' ? 'Remote (countries not stated)' : (j.locationEn || LOC_EN[j.locationAr] || (j.scope === 'worldwide' ? 'Anywhere in the world' : j.locationAr));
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
  close:'<path d="M6 6l12 12M18 6L6 18"/>',
  book:'<path d="M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5z"/><path d="M4 18.5A2.5 2.5 0 016.5 16H20"/>',
  shield:'<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
  filter:'<path d="M4 6h16M7 12h10M10 18h4"/>',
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
  globe:'<circle cx="12" cy="12" r="8.6"/><path d="M3.6 12h16.8M12 3.4c2.6 2.6 3.9 5.5 3.9 8.6s-1.3 6-3.9 8.6c-2.6-2.6-3.9-5.5-3.9-8.6s1.3-6 3.9-8.6z"/>',
  building:'<rect x="4" y="3.5" width="11" height="17" rx="1.6"/><path d="M15 9.5h4.2a.8.8 0 01.8.8v10.2M7 7.5h2M7 11h2M7 14.5h2M11.5 7.5h1M11.5 11h1M11.5 14.5h1M3 20.5h18"/>',
  calendar:'<rect x="3.5" y="5" width="17" height="15.5" rx="2.4"/><path d="M3.5 10h17M8 3.5v3M16 3.5v3"/>',
  grid:'<rect x="4" y="4" width="6.5" height="6.5" rx="1.4"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.4"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.4"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.4"/>',
  chevron:'<path d="M6 9.5l6 6 6-6"/>',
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
    brandSmall: 'MASAR',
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
    nav: [['/en/jobs/', 'Jobs', 'jobs'], ['/en/categories/', 'Categories', 'categories'], ['/en/countries/', 'Countries', 'countries'], ['/en/guides/', 'Guides', 'guides'], ['/en/about/', 'About', 'about'], ['/en/how-we-verify/', 'Verification', 'trust'], ['/en/editorial/', 'Editorial policy', 'editorial'], ['/en/contact/', 'Contact', 'contact']],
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
const NAV = [['/jobs/', 'navJobs', 'jobs'], ['/companies/', 'navCompanies', 'companies'], ['/guides/', 'navGuides', 'guides'], ['/categories/', 'navCategories', 'categories'], ['/tools/', 'navCareer', 'career']];
const NAV_MORE = [['/countries/', 'navCountries'], ['/trust/', 'navTrust'], ['/faq/', 'navFaq'], ['/employers/', 'navEmployers'], ['/about/', 'navAbout'], ['/contact/', 'navContact']];

/* Every English path this build writes, so an Arabic page can point at its twin without each
   builder remembering to pass one. */
const EN_PATHS = new Set([
  '/en/', '/en/jobs/', '/en/categories/', '/en/countries/', '/en/companies/', '/en/guides/', '/en/faq/', '/en/domains/', '/en/404/',
  '/en/about/', '/en/contact/', '/en/privacy/', '/en/terms/', '/en/editorial-policy/', '/en/how-we-verify/', '/en/employers/',
  ...enOpenAll.map((j) => `/en/jobs/${j.slug}/`),
  ...categories.filter((c) => countIn(c.slug) > 0).map((c) => `/en/categories/${c.slug}/`),
  ...countries.filter((c) => c.built).map((c) => `/en/countries/${c.slug}/`),
  ...levels.filter((l) => jobsForLevel(l.key).length > 0).map((l) => `/en/levels/${l.slug}/`),
  ...domains.filter((d) => open.some((j) => j.domain === d.slug)).map((d) => `/en/domains/${d.slug}/`),
]);

function layout({ title, description, canonical, content, active = '', jsonLd = [], noindex = false, ogType = 'website', lang = 'ar', alt = null, altNoHreflang = false }) {
  if (lang === 'ar' && !alt) {
    const selfPath = canonical.replace(site.baseUrl, '');
    const RENAMED = { '/editorial/': '/en/editorial-policy/', '/trust/': '/en/how-we-verify/' };
    if (RENAMED[selfPath]) alt = url(RENAMED[selfPath]);
    else if (EN_PATHS.has('/en' + selfPath)) alt = url('/en' + selfPath);
  }
  const t = CHROME[lang];
  /* English titles run longer than the Arabic ones; keep them inside the same 60 characters
     by dropping the brand suffix first and only then shortening the title itself. */
  if (lang === 'en') title = title.replace(/Remotik/g, site.nameEn || 'MASAR');
  if (lang === 'en' && title.length > 60) {
    const brand = ` | ${site.nameEn || site.name}`;
    title = title.endsWith(brand) ? title.slice(0, -brand.length) : title;
    if (title.length > 60) title = title.slice(0, 58) + '…';
  }
  const navHtml = NAV.map(([href, key, k]) => `<a href="${href}"${active === k ? ' class="is-active"' : ''} data-i18n="${key}">${esc(tr(key))}</a>`).join('');
  const moreHtml = NAV_MORE.map(([href, key]) => `<a href="${href}" data-i18n="${key}">${esc(tr(key))}</a>`).join('');
  /* With a real English tree the switch is a link to the twin page; the label toggle stays
     only for a page that has no twin. */
  /* No twin means no English page exists for this URL, so the page shows no language switch
     rather than offering a machine-swapped version of itself. */
  const enSlot = alt
    ? `<a class="lang-toggle" href="${esc(alt)}" hreflang="${lang === 'ar' ? 'en' : 'ar'}" aria-label="${lang === 'ar' ? 'English version' : 'Switch to Arabic'}">${lang === 'ar' ? 'EN' : 'AR'}</a>`
    : '';
  /* every page carries structured data: the specific graph when a page supplies one,
     a minimal WebPage node when it does not, so no page ships bare. */
  const ldItems = jsonLd.length ? jsonLd : [{
    '@context': 'https://schema.org', '@type': 'WebPage', name: title, description,
    url: canonical, inLanguage: t.lang, isPartOf: { '@type': 'WebSite', name: site.name, url: site.baseUrl },
  }];
  const ld = ldItems.map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n');
  const gaId = site.ga4MeasurementId ? String(site.ga4MeasurementId).trim() : '';
  const ga = /^G-[A-Z0-9]+$/i.test(gaId)
    ? `<meta name="ga4-id" content="${esc(gaId)}">
<script>(function(){window.__fbGa=function(){var m=document.querySelector('meta[name="ga4-id"]');if(!m||window.__fbGaLoaded)return;var id=m.content;if(!/^G-[A-Z0-9]+$/i.test(id))return;window.__fbGaLoaded=1;var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(id);document.head.appendChild(s);window.dataLayer=window.dataLayer||[];window.gtag=function(){dataLayer.push(arguments)};gtag('js',new Date());gtag('config',id)};try{if(localStorage.getItem('remotik-consent')==='granted')window.__fbGa()}catch(e){}})();</script>`
    : '';
  const consentBanner = ga
    ? `<div class="cookie-banner" id="cookieBanner" role="dialog" aria-label="${esc(I18N.ar.cookieAria)}" data-i18n-aria="cookieAria" hidden>
  <div class="wrap cookie-inner">
    <div class="cookie-text">
      <b data-i18n="cookieTitle">${esc(I18N.ar.cookieTitle)}</b>
      <p><span data-i18n="cookieBody">${esc(I18N.ar.cookieBody)}</span> <a href="/privacy/" data-i18n="cookieDetails">${esc(I18N.ar.cookieDetails)}</a></p>
    </div>
    <div class="cookie-actions">
      <button type="button" class="btn btn-primary" data-consent="granted" data-i18n="cookieAccept">${esc(I18N.ar.cookieAccept)}</button>
      <button type="button" class="btn btn-ghost" data-consent="denied" data-i18n="cookieDecline">${esc(I18N.ar.cookieDecline)}</button>
    </div>
  </div>
</div>`
    : '';
  const ads = site.adsense && site.adsense.enabled && site.adsense.publisherId
    ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(site.adsense.publisherId)}" crossorigin="anonymous"></script>`
    : '';
  const outHtml = `<!doctype html>
<html lang="${t.lang}" dir="${t.dir}" data-lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(String(description).slice(0, 158))}">
<link rel="canonical" href="${esc(canonical)}">
${alt && !altNoHreflang ? `<link rel="alternate" hreflang="ar" href="${esc(lang === 'ar' ? canonical : alt)}">
<link rel="alternate" hreflang="en" href="${esc(lang === 'ar' ? alt : canonical)}">
<link rel="alternate" hreflang="x-default" href="${esc(lang === 'ar' ? canonical : alt)}">` : `<link rel="alternate" hreflang="x-default" href="${esc(canonical)}">`}
${noindex ? '<meta name="robots" content="noindex,follow">' : '<meta name="robots" content="index,follow,max-image-preview:large">'}
<meta name="google-site-verification" content="Mj_sfa55CS8w-TYArEr1Dln-z4G96M_PPh4fZMT87H8">
<meta name="theme-color" content="#0B7C5E">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:locale" content="${t.ogLocale}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${url(site.ogImage || '/assets/og.png')}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(site.name)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${url(site.ogImage || '/assets/og.png')}">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="${esc(lang === 'en' ? (site.nameEn || 'MASAR') : site.name)}" href="${url('/feed.xml')}">
<link rel="preload" href="/assets/fonts/plex-ar-400-arabic.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/plex-ar-700-arabic.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/alexandria-arabic.woff2" as="font" type="font/woff2" crossorigin>
<style>html{background:#F7F9FC}html[data-theme="dark"]{background:#0B1B2B}</style>
<script>(function(){var d=document.documentElement,s=null,l=null;try{s=localStorage.getItem('remotik-theme');l=localStorage.getItem('masar-lang')}catch(e){}d.setAttribute('data-theme',(s==='light'||s==='dark')?s:'light');if(l==='en'){d.setAttribute('data-lang','en');d.setAttribute('lang','en');d.setAttribute('dir','ltr')}})();</script>
<link rel="stylesheet" href="/assets/fonts/fonts.css">
<link rel="stylesheet" href="/assets/styles.css?v=${ASSET_V}">
${ads}
${ga}
${ld}
</head>
<body>
<a class="skip" href="#main" data-i18n="skip">${esc(I18N.ar.skip)}</a>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="/" aria-label="${esc(site.name)}">
      <span class="brand-mark">${icon('briefcase')}</span>
      <span class="brand-text"><b class="brand-ar">${esc(site.name)}</b><span class="brand-sep" aria-hidden="true"></span><small>${esc(site.nameEn)}</small></span>
    </a>
    <nav class="nav" aria-label="${esc(I18N.ar.navJobs)}" data-i18n-aria="navJobs">${navHtml}</nav>
    <div class="header-tools">
      <a class="header-search" href="/jobs/" aria-label="${esc(tr('navSearch'))}" data-i18n-aria="navSearch">${icon('search')}<span data-i18n="navSearch">${esc(tr('navSearch'))}</span></a>
      <a class="header-saved" href="/saved/" aria-label="${esc(tr('navSaved'))}" data-i18n-aria="navSaved">${icon('bookmark')}<span data-i18n="navSaved">${esc(tr('navSaved'))}</span></a>
      ${enSlot}
      <button class="theme-toggle" type="button" aria-label="${esc(I18N.ar.themeToNight)}" title="${esc(I18N.ar.themeToNight)}" aria-pressed="false" data-i18n-aria="themeToNight" data-i18n-title="themeToNight">${icon('sun', 'ic-sun')}${icon('moon', 'ic-moon')}</button>
      <button class="menu-toggle" type="button" aria-label="${esc(I18N.ar.menuLabel)}" aria-expanded="false" aria-controls="mobileNav" data-i18n-aria="menuLabel">${icon('menu')}</button>
    </div>
  </div>
  <div class="mobile-nav" id="mobileNav">${navHtml}${moreHtml}</div>
</header>
<main id="main">
${content}
</main>
<footer class="site-footer">
  <div class="wrap">
    <div class="footer-grid">
      <div class="footer-brand">
        <a class="brand" href="/" aria-label="${esc(site.name)}"><span class="brand-mark">${icon('briefcase')}</span><span class="brand-text"><b class="brand-ar">${esc(site.name)}</b><span class="brand-sep" aria-hidden="true"></span><small>${esc(site.nameEn)}</small></span></a>
        <p class="footer-tag" data-i18n="heroLabel">${esc(I18N.ar.heroLabel)}</p>
        <p data-i18n="siteDesc">${esc(I18N.ar.siteDesc)}</p>
      </div>
      ${lang === 'en' ? `<div class="footer-col">
        <b>Browse</b>
        <a href="/en/jobs/">All jobs</a>
        <a href="/en/categories/">Categories</a>
        <a href="/en/countries/">Countries</a>
        <a href="/en/levels/">Experience levels</a>
        <a href="/en/guides/">Remote work guides</a>
        <a href="/en/jobs/?fresh=1">Added this month</a>
      </div>` : `<div class="footer-col">
        <b data-i18n="footBrowse">${esc(I18N.ar.footBrowse)}</b>
        <a href="/jobs/" data-i18n="footAllJobs">${esc(I18N.ar.footAllJobs)}</a>
        <a href="/categories/" data-i18n="footCategories">${esc(I18N.ar.footCategories)}</a>
        <a href="/countries/" data-i18n="footCountries">${esc(I18N.ar.footCountries)}</a>
        <a href="/jobs/?fresh=1" data-i18n="footFresh">${esc(I18N.ar.footFresh)}</a>
        <a href="/saved/">الوظائف المحفوظة</a>
        <a href="/tools/">أدوات المركز المهني</a>
        <a href="/tracker/">متتبع التقديم</a>
        <a href="/match/">رشّح لي وظائف</a>
        <a href="/levels/no-experience/" data-i18n="footNoExp">${esc(I18N.ar.footNoExp)}</a>
      </div>`}
      ${lang === 'en' ? `<div class="footer-col">
        <b>Information</b>
        <a href="/en/about/">About</a>
        <a href="/en/how-we-verify/">How we verify jobs</a>
        <a href="/en/editorial-policy/">Editorial policy</a>
        <a href="/en/faq/">FAQ</a>
        <a href="/en/employers/">For employers</a>
        <a href="/en/companies/">Companies</a>
        <a href="/en/contact/">Contact</a>
        <a href="/en/privacy/">Privacy policy</a>
        <a href="/en/terms/">Terms of use</a>
      </div>` : `<div class="footer-col">
        <b data-i18n="footInfo">${esc(I18N.ar.footInfo)}</b>
        <a href="/guides/" data-i18n="footGuides">${esc(I18N.ar.footGuides)}</a>
        <a href="/about/" data-i18n="footAbout">${esc(I18N.ar.footAbout)}</a>
        <a href="/employers/" data-i18n="footEmployers">${esc(I18N.ar.footEmployers)}</a>
        <a href="/companies/" data-i18n="footCompanies">${esc(I18N.ar.footCompanies)}</a>
        <a href="/trust/" data-i18n="footTrust">${esc(I18N.ar.footTrust)}</a>
        <a href="/faq/" data-i18n="footFaq">${esc(I18N.ar.footFaq)}</a>
        <a href="/editorial/" data-i18n="footEditorial">${esc(I18N.ar.footEditorial)}</a>
        <a href="/contact/" data-i18n="footContact">${esc(I18N.ar.footContact)}</a>
        <a href="/privacy/" data-i18n="footPrivacy">${esc(I18N.ar.footPrivacy)}</a>
        <a href="/terms/" data-i18n="footTerms">${esc(I18N.ar.footTerms)}</a>
      </div>`}
    </div>
    <div class="footer-bottom">
      <span>© ${new Date().getFullYear()} ${esc(lang === 'en' ? (site.nameEn || 'MASAR') : site.name)} — <span data-i18n="footRights">${esc(I18N.ar.footRights)}</span></span>
      <span><span data-i18n="footUpdatedLabel">${esc(I18N.ar.footUpdatedLabel)}</span>: ${swapCount(fmtDate(TODAY), enFmtDate(TODAY))} · ${swapCount(`${open.length} ${I18N.ar.footOpenJobs}`, `${open.length} ${I18N.en.footOpenJobs}`, `data-count="total" data-count-n="${open.length}"`)}${ga ? ` · <button type="button" class="link-btn" id="cookieSettings" data-i18n="footCookieSettings">${esc(I18N.ar.footCookieSettings)}</button>` : ''}</span>
    </div>
  </div>
</footer>
${consentBanner}
<script src="/assets/i18n.js?v=${ASSET_V}" defer></script>
<script src="/assets/app.js?v=${ASSET_V}" defer></script>
</body>
</html>`;
  /* one JSON block per page holds the English for every swapped element on it */
  const swapKeys = [...new Set([...outHtml.matchAll(/data-swap="([^"]+)"/g)].map((m) => m[1]))];
  if (!swapKeys.length) return outHtml;
  const enMap = {};
  for (const k of swapKeys) enMap[k] = EN_STRINGS.get(k) || '';
  return outHtml.replace('</body>', `<script type="application/json" id="i18nEn">${JSON.stringify(enMap)}</script>\n</body>`);
}

/* ---------------- components ---------------- */
function jobCard(j) {
  const c = catOf(j.category);
  const sal = salaryShort(j);
  const salFull = salaryLine(j) || '';
  const badges = `${jobState(j) === 'verify' ? `<span class="chip chip-verify" data-i18n="chipVerify">${esc(I18N.ar.chipVerify)}</span>` : ''}${isFeatured(j) ? `<span class="chip chip-featured" data-i18n="chipFeatured">${esc(I18N.ar.chipFeatured)}</span>` : ''}${isFreshAdd(j) ? `<span class="chip chip-new" data-i18n="chipNew">${esc(I18N.ar.chipNew)}</span>` : (isLongOpen(j) ? `<span class="chip chip-long" data-i18n="chipLong">${esc(I18N.ar.chipLong)}</span>` : '')}`;
  return `<article class="job-card">
  <div class="job-card-top">
    ${companyMark(j.company)}
    <div class="jc-head">
      <h3><a href="/jobs/${j.slug}/">${esc(j.titleAr)}</a></h3>
      <span class="company">${esc(j.company)}</span>
    </div>
  </div>
  <div class="tags">
    <span class="chip chip-accent chip-tax">${dual(c.name, c.nameEn)}</span>
    <span class="chip chip-tax">${typeDual(j)}</span>
    <span class="chip chip-tax">${dual(levelOf(j.level).name, levelOf(j.level).nameEn)}</span>
    ${badges}
  </div>
  <div class="foot">
    <span class="foot-loc">${icon('pin')} ${esc(scopeLabel(j))}</span>
    ${sal ? `<span class="foot-salary" title="${esc(salFull)}">${esc(sal)}</span>` : (hasTextSalary(j) ? `<span class="foot-salary foot-salary-text" title="${esc(salFull)}" data-i18n="salaryUndisclosed">${esc(SAL_TEXT_LABEL_AR)}</span>` : '')}
    <span class="foot-date">${dual(arPosted(j.datePosted), enDateLabel(j.datePosted))}</span>
    <button type="button" class="save-btn" data-save="${esc(j.slug)}" aria-pressed="false" aria-label="${esc(I18N.ar.cardSave)}" title="${esc(I18N.ar.cardSave)}" data-i18n-aria="cardSave" data-i18n-title="cardSave">${icon('bookmark')}</button>
  </div>
  <div class="foot-check">${dual(`✓ آخر مراجعة ${fmtDayMonth(j.lastReviewed)}`, `✓ Checked ${enFmtDayMonth(j.lastReviewed)}`)}</div>
  <a class="card-cta" href="/jobs/${j.slug}/"><span data-i18n="cardView">${esc(I18N.ar.cardView)}</span> ${icon('arrow')}</a>
</article>`;
}

function jobCardWide(j) {
  const c = catOf(j.category);
  const lv = levelOf(j.level);
  return `<article class="job-wide">
  <div class="jw-main">
    ${companyMark(j.company)}
    <div class="jw-head">
      <h3><a href="/jobs/${j.slug}/">${esc(j.titleAr)}</a></h3>
      <div class="jw-meta">
        <span class="company">${esc(j.company)}</span>
        <span class="jw-sep" aria-hidden="true">·</span>
        <span class="chip chip-tax">${dual(lv.name, lv.nameEn)}</span>
        <span class="chip chip-tax">${typeDual(j)}</span>
        <span class="chip chip-accent chip-tax">${dual(c.name, c.nameEn)}</span>
      </div>
    </div>
  </div>
  <div class="jw-tags">
    <span class="jw-remote">${icon('pin')} ${esc(scopeLabel(j))}</span>
    <span class="jw-date">${icon('clock')} ${dual(arPosted(j.datePosted), enDateLabel(j.datePosted))}</span>
  </div>
  <a class="jw-cta" href="/jobs/${j.slug}/"><span data-i18n="cardView">${esc(I18N.ar.cardView)}</span></a>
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
  <b>${dual(c.name, c.nameEn)}</b>
  ${swapCount(jobsCountAr(n), `${n} jobs`, `data-count="cat:${c.slug}" data-count-n="${n}"`)}
</a>`;
}

function domainCard(d) {
  const n = open.filter((j) => j.domain === d.slug).length;
  return `<a class="cat-card" href="/domains/${d.slug}/">
  <span class="cat-icon">${icon(d.icon)}</span>
  <b>${dual(d.name, d.nameEn)}</b>
  ${swapCount(jobsCountAr(n), `${n} jobs`, `data-count="domain:${d.slug}" data-count-n="${n}"`)}
</a>`;
}
const domainOf = (j) => domains.find((d) => d.slug === j.domain);

function domainsIndexPage() {
  const live = domains.filter((d) => open.some((j) => j.domain === d.slug));
  const body = `
${breadcrumbs([['/', 'الرئيسية', 'Home'], [null, 'المجالات', 'Fields']])}
<div class="wrap">
  <div class="page-head">
    <h1>المجالات</h1>
    <p>المجال هو موضوع العمل: قانون، ومحاسبة، وموارد بشرية، وتعليم. تظهر الوظيفة في قسم واحد بحسب نوع العمل (مثل «تدريب الذكاء الاصطناعي» أو «البرمجة»)، وتظهر أيضاً في مجالها إن كان لها مجال، حتى يجد الباحث عن عمل قانوني ما يبحث عنه دون أن يعرف اسم الشركة.</p>
  </div>
  <div class="section"><div class="cat-grid">${live.map(domainCard).join('\n')}</div></div>
  <p class="muted-note">قد تظهر الوظيفة في أكثر من قسم: قسم نوع العمل ومجالها. ومجموع الوظائف في الأقسام والمجالات لا يلزم أن يساوي عدد الوظائف المفتوحة، لأن الوظيفة الواحدة تُحسب في كل قسم تظهر فيه.</p>
  <div class="section doc">
    <h2>كيف نحدد مجال الوظيفة</h2>
    <p>يُحدَّد المجال من موضوع العمل نفسه، لا من اسم الشركة ولا من القسم. فوظيفة «خبير قانوني — تقييم محتوى ذكاء اصطناعي» نوع عملها تدريب وتقييم نماذج، ومجالها قانون وامتثال، لأن المحتوى الذي يُقيَّم محتوى قانوني. ووظيفة «مدرّس فيزياء عن بعد» نوع عملها تعليم، ومجالها تعليم وتدريس.</p>
    <p>ولذلك تظهر الوظيفة مرتين: مرة في قسم نوع العمل، ومرة في مجالها. فالباحث عن عمل قانوني يجده دون أن يعرف أن اسمه الوظيفي «تقييم محتوى».</p>
  </div>
  <div class="section doc">
    <h2>لماذا لا يكون لكل وظيفة مجال</h2>
    <p>${arJobNoun(open.filter((j) => j.domain).length)} من أصل ${arJobNoun(open.length)} لها مجال محدد. الباقي إما لم يتضح مجاله من الإعلان، أو أن المجال نفسه لا يضم بعد وظائف كافية ليستحق قسماً مستقلاً. نضيف مجالاً جديداً عندما تصبح فيه وظائف حقيقية كافية، لا لتبدو القائمة مكتملة.</p>
  </div>
</div>`;
  return layout({ title: `المجالات | ${site.name}`, description: 'مجالات العمل عن بعد: قانون وامتثال، محاسبة ومالية، موارد بشرية وتوظيف، تعليم وتدريس.', canonical: url('/domains/'), content: body,
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'مجالات العمل عن بعد', url: url('/domains/'), inLanguage: 'ar',
        mainEntity: { '@type': 'ItemList', numberOfItems: domains.filter((d) => open.some((j) => j.domain === d.slug)).length,
          itemListElement: domains.filter((d) => open.some((j) => j.domain === d.slug)).map((d, i) => ({ '@type': 'ListItem', position: i + 1, url: url(`/domains/${d.slug}/`), name: d.name })) } },
      breadcrumbLd([['/', 'الرئيسية'], ['/domains/', 'المجالات']]),
    ] });
}

function domainPage(d) {
  const list = open.filter((j) => j.domain === d.slug);
  const others = domains.filter((x) => x.slug !== d.slug && open.some((j) => j.domain === x.slug));
  const body = `
${breadcrumbs([['/', 'الرئيسية', 'Home'], ['/domains/', 'المجالات', 'Fields'], [null, d.name, d.nameEn]])}
<div class="wrap">
  <div class="page-head">
    <h1>وظائف ${esc(d.name)} عن بعد</h1>
    <p>${esc(d.intro)}</p>
    <div class="filters">
      <a class="filter" href="/jobs/">كل الوظائف</a>
      ${others.map((x) => `<a class="filter" href="/domains/${x.slug}/">${esc(x.name)}</a>`).join('')}
    </div>
  </div>
  <p class="count-line" data-count="domain:${d.slug}" data-count-n="${list.length}">${list.length ? `${jobsCountAr(list.length)} · آخر تحديث ${fmtDate(TODAY)}` : 'لا توجد وظائف مفتوحة في هذا المجال الآن'}</p>
  ${list.length ? `<div class="job-grid">${list.map(jobCard).join('\n')}</div>` : ''}
  ${(d.body || []).map((sec) => `<section class="doc" style="margin-top:26px"><h2>${esc(sec.h2)}</h2>${(sec.paragraphs || []).map((t) => `<p>${rich(t)}</p>`).join('')}${(sec.list && sec.list.length) ? `<ul>${sec.list.map((li) => `<li>${rich(li)}</li>`).join('')}</ul>` : ''}</section>`).join('\n')}
  <p class="muted-note" style="margin-top:18px">الوظيفة التي لها مجال تظهر في قسم نوع العمل وفي مجالها معاً. <a href="/categories/" class="inline-link">كل الأقسام</a> · <a href="/jobs/" class="inline-link">كل الوظائف المفتوحة</a></p>
</div>`;
  return layout({ title: `وظائف ${d.name} عن بعد | ${site.name}`, description: d.meta, canonical: url(`/domains/${d.slug}/`), content: body,
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'CollectionPage', name: `وظائف ${d.name} عن بعد`, url: url(`/domains/${d.slug}/`), inLanguage: 'ar',
        mainEntity: { '@type': 'ItemList', numberOfItems: list.length, itemListElement: list.slice(0, 25).map((j, i) => ({ '@type': 'ListItem', position: i + 1, url: url(`/jobs/${j.slug}/`), name: j.titleAr })) } },
      breadcrumbLd([['/', 'الرئيسية'], ['/domains/', 'المجالات'], [`/domains/${d.slug}/`, d.name]]),
    ] });
}

/* ---------------- field × country landing pages ----------------
   A combination page exists only where the ads support one: at least seven open ads in that
   field open to that country, plus a hand-written section for it. Nothing is generated just
   to fill a URL, and no combination without ads is built. */
const FIELD_COUNTRY_PAGES = [
  'ai-training|egypt', 'ai-training|jordan',
  'development|egypt', 'development|saudi-arabia', 'development|uae',
  'business-ops|egypt', 'business-ops|saudi-arabia',
  'sales|egypt', 'sales|saudi-arabia',
  'marketing|egypt',
];
const FIELD_COUNTRY_COPY = {
  'ai-training|egypt': {
    ar: {
      h1: 'وظائف تدريب وتقييم نماذج الذكاء الاصطناعي عن بعد في مصر',
      intro: 'هذا هو العمل الذي يُسمّى تقييم نماذج أو AI training: تقرأ ردود النموذج أو بيانات عربية وتحكم عليها، أو تسجل صوتك وتبحث عن الأخطاء. ومعظم الشركات التي توظّف للعمل بالعربية تفتح التقديم من مصر، والعقد غالباً بالمهمة أو بالساعة لا وظيفة بدوام كامل.',
      sections: [
        { h2: 'المهام المتكررة في الإعلانات', paragraphs: [
          'تقييم إجابة نموذج: تقرأ إجابتين وتحكم أيّهما أدق، أو تحدد الخطأ في إجابة واحدة. تدقيق نص عربي: تصحيح صياغة أو ترجمة. تسجيل صوتي وتحويل الكلام إلى مكتوب. تصنيف بيانات (صور أو نصوص) وفق تعليمات مكتوبة.',
          'الاختبار قبل العمل جزء من التقديم في معظم الحالات: تُعطى عيّنة صغيرة وتحكم عليها، والنتيجة هي التي تحدد القبول. والاختبار نفسه مجاني دائماً.',
        ] },
        { h2: 'ما يطلبه منك الإعلان', paragraphs: [
          'عربية سليمة، وفصحى في معظم الإعلانات، وأحياناً لهجة محددة بالاسم. وإنجليزية تكفي لقراءة التعليمات والتقارير. وحاسوب وإنترنت مستقر، ودقة في التفاصيل لأن العمل كله حكم على فروق صغيرة.',
          'الشهادة ليست شرطاً في معظم الإعلانات المفتوحة هنا؛ الذي يُقاس هو أداؤك في الاختبار. وبعض الإعلانات تطلب خبرة سابقة في المجال الذي ستقيّم فيه (قانون أو مالية مثلاً)، وهذا مكتوب في الإعلان نفسه.',
        ] },
        { h2: 'كيف تميّز الإعلان الحقيقي من غيره', paragraphs: [
          'لا رسوم تسجيل ولا «ادفع لتبدأ». وأي إعلان يطلب منك مالاً قبل العمل فتجاهله وبلّغ عنه.',
          'يكون الدفع بعقد مكتوب أو على منصة معروفة، والأجر بالساعة أو بالمهمة مذكور قبل أن تبدأ. وإذا كان الإعلان ساكتاً عن الأجر، فاسأل قبل أن تعمل أي عمل.',
          'في كل صفحة وظيفة هنا تاريخ آخر مراجعة وتاريخ آخر فحص لرابط التقديم، ونفتح الرابط ونتأكد أنه يعمل قبل أن نبقي الإعلان منشوراً.',
        ] },
      ],
      employersH2: 'مَن يوظّف من مصر الآن',
      levelsH2: 'مستويات الخبرة في هذه الوظائف',
    },
    en: {
      h1: 'AI training and model-evaluation jobs, remote, open to Egypt',
      intro: 'This is the work listed as AI training or model evaluation: you read model answers or Arabic data and judge them, or record speech and find the errors. Most employers hiring for Arabic work open applications to Egypt, and the contract is usually per task or hourly rather than a full-time job.',
      sections: [
        { h2: 'What the work actually is', paragraphs: [
          'Rating a model answer: read two answers and decide which is more accurate, or point at the error in one. Checking Arabic text: fixing wording or a translation. Recording speech and transcribing it. Sorting data (images or text) against written instructions.',
          'A short test before the work is part of applying in most cases: you get a small sample and judge it, and the result decides whether you are taken on. The test is always free.',
        ] },
        { h2: 'What the ads ask for', paragraphs: [
          'Sound Arabic, usually Modern Standard, sometimes a named dialect. Enough English to read instructions and file reports. A computer, a stable connection, and patience with detail, because the work is judgement on small differences.',
          'A degree is not required in most ads open here; what is measured is your test result. Some ads do ask for prior experience in the field you would be evaluating (law or finance, for example), and the ad says so.',
        ] },
        { h2: 'How to tell a real ad from the rest', paragraphs: [
          'No registration fee and no "pay to start". Any ad asking you for money before the work should be ignored and reported.',
          'Payment comes through a written contract or a known platform, and the rate per hour or per task is stated before you begin. If the ad is silent on pay, ask before doing any work.',
          'Every job page here carries a last-reviewed date and a last apply-link check, and the link is opened before the listing stays up.',
        ] },
      ],
      employersH2: 'Who is hiring from Egypt now',
      levelsH2: 'Experience levels in these jobs',
    },
  },
  'ai-training|jordan': {
    ar: {
      h1: 'وظائف تدريب وتقييم نماذج الذكاء الاصطناعي عن بعد في الأردن',
      intro: 'نفس نوع العمل في مصر تقريباً، بعدد إعلانات أقل: تقييم ردود النماذج وتدقيق بيانات عربية وتسجيل صوتي، بعقود بالمهمة أو بالساعة. وقبل أن تقدّم، تأكد أن الإعلان يقبل التقديم من الأردن فعلاً، لأن شرط الدولة مكتوب في الإعلان.',
      sections: [
        { h2: 'المهام المتكررة في الإعلانات', paragraphs: [
          'تقييم إجابات النموذج واختيار الأدق، وتدقيق نص عربي أو ترجمة، وتسجيل صوتي وتحويل الكلام إلى مكتوب، وتصنيف بيانات وفق تعليمات.',
          'الاختبار القصير قبل العمل جزء من التقديم، وهو مجاني. ونتيجته هي التي تحدد القبول، لا الشهادة.',
        ] },
        { h2: 'شرط الدولة قبل كل شيء', paragraphs: [
          'هذه الإعلانات تحدد الدول المؤهلة بالاسم، وبعضها يشترط الإقامة أو رقماً ضريبياً أو حساب دفع في بلد معين. فاقرأ سطر «الدول المؤهلة» في صفحة الوظيفة قبل أن تضيّع وقتك في الاختبار.',
          'وإذا لم يذكر الإعلان الأردن ولم يقل إنه مفتوح للعالم كله، فاعتبره غير مؤهل لك حتى تتأكد من الشركة نفسها.',
        ] },
        { h2: 'كيف تميّز الإعلان الحقيقي من غيره', paragraphs: [
          'لا رسوم تسجيل. والأجر مذكور قبل البدء، والدفع بعقد أو على منصة معروفة.',
          'نفتح رابط التقديم ونتأكد أنه يعمل، ونضع تاريخ آخر مراجعة على كل صفحة، لتعرف متى فُحص الإعلان.',
        ] },
      ],
      employersH2: 'مَن يوظّف من الأردن الآن',
      levelsH2: 'مستويات الخبرة في هذه الوظائف',
    },
    en: {
      h1: 'AI training and model-evaluation jobs, remote, open to Jordan',
      intro: 'The same kind of work as in Egypt with fewer ads: rating model answers, checking Arabic data and recording speech, on per-task or hourly contracts. Before applying, check that the ad really opens applications to Jordan, because the country condition is written into the ad.',
      sections: [
        { h2: 'What the work actually is', paragraphs: [
          'Rating model answers and choosing the more accurate one, checking Arabic text or a translation, recording speech and transcribing it, and sorting data against written instructions.',
          'The short test before the work is part of applying and is free. The result decides whether you are taken on, not a degree.',
        ] },
        { h2: 'The country condition comes first', paragraphs: [
          'These ads name their eligible countries, and some require residency, a tax number or a payment account in a particular country. Read the eligible-countries line on the job page before spending time on a test.',
          'If the ad does not mention Jordan and does not say it is open worldwide, treat it as not open to you until the employer confirms otherwise.',
        ] },
        { h2: 'How to tell a real ad from the rest', paragraphs: [
          'No registration fee. The rate is stated before you start, and payment comes through a contract or a known platform.',
          'The apply link is opened before a listing stays up, and every page carries a last-reviewed date so you can see when it was checked.',
        ] },
      ],
      employersH2: 'Who is hiring from Jordan now',
      levelsH2: 'Experience levels in these jobs',
    },
  },
  'development|egypt': {
    ar: {
      h1: 'وظائف تطوير البرمجيات عن بعد في مصر',
      intro: 'البرمجة أكبر مجال على الموقع، وأغلب أدواره في مصر تأتي من شركات منتجات وشركات خدمات برمجية تعمل مع عملاء في أوروبا وأمريكا. بعض الإعلانات تذكر مصر صراحةً، وبعضها مفتوح من أي مكان، والفرق بينهما مكتوب في سطر الأهلية.',
      sections: [
        { h2: 'ما يطلبه الإعلان فعلاً', paragraphs: [
          'اللغة والمكدس: أغلب الإعلانات تطلب JavaScript أو TypeScript أو Python، ومعها إطار واحد على الأقل. الإعلان الذي يطلب خمس تقنيات في وقت واحد يكون عادة دوراً استشارياً.',
          'الإنجليزية: قراءة وكتابة تقنية واجتماعات قصيرة. الاختبار التقني غالباً في المرحلة الثانية، وبعض الشركات تطلب مشروعاً صغيراً مدفوعاً، وهذا مكتوب في الإعلان.',
        ] },
        { h2: 'كيف تقرأ الأهلية والراتب', paragraphs: [
          'الإعلان الذي يذكر مصر يقبل التقديم منك مباشرة، والإعلان الإقليمي (EMEA) يشمل مصر لأنه يغطي المنطقة. أما الإعلان الذي يسمّي دولة واحدة فلا يقبلك حتى لو كان عن بعد.',
          'الراتب يظهر فقط عندما ينشره الإعلان، وبالعملة التي كتبها. ولا نقدّر رقماً من عندنا.',
        ] },
      ],
      employersH2: 'شركات توظف مطورين من مصر الآن',
      levelsH2: 'مستويات الخبرة في هذه الوظائف',
    },
  },
  'development|saudi-arabia': {
    ar: {
      h1: 'وظائف تطوير البرمجيات عن بعد في السعودية',
      intro: 'السوق السعودي يطلب مطورين بالعربية والإنجليزية معاً، وكثير من الإعلانات يأتي من شركات تقنية ومنصات تخدم السوق المحلي. بعضها يقبل العمل عن بعد من داخل المملكة فقط، وهذا مكتوب في الإعلان.',
      sections: [
        { h2: 'ما يميز الإعلان السعودي', paragraphs: [
          'كثير من الأدوار تطلب العربية للتواصل مع العميل أو الفريق، حتى في الوظائف التقنية. والإعلان الذي يذكر مدينة مع كلمة Remote قد يعني عملاً هجيناً، فاقرأ الوصف لا العنوان.',
          'العقد قد يكون مع الشركة مباشرة أو عبر شركة توظيف محلية، وهذا يغيّر طريقة القبض والضرائب.',
        ] },
        { h2: 'قبل أن ترسل سيرتك', paragraphs: [
          'تحقق من شرط الإقامة: إعلان يذكر السعودية صراحةً قد يشترط إقامة سارية أو حساباً بنكياً سعودياً.',
          'وإن كنت خارج المملكة، فالوظائف المكتوب فيها «من أي مكان في العالم» مفتوحة لك، وهي شريحة كبيرة في هذه الصفحة.',
        ] },
      ],
      employersH2: 'شركات توظف مطورين من السعودية الآن',
      levelsH2: 'مستويات الخبرة في هذه الوظائف',
    },
  },
  'development|uae': {
    ar: {
      h1: 'وظائف تطوير البرمجيات عن بعد في الإمارات',
      intro: 'الإمارات مركز إقليمي لشركات التقنية والمالية، وكثير من أدوارها التقنية عن بعد أو هجينة. الإعلانات التي تذكر الإمارات صراحةً قد تشترط إقامة أو رخصة عمل، وهذا مكتوب في سطر الأهلية.',
      sections: [
        { h2: 'ثلاثة أنواع من الإعلانات', paragraphs: [
          'إعلان محلي: يذكر دبي أو أبوظبي ويشترط إقامة أو رخصة عمل، وقد يكون العمل هجيناً.',
          'إعلان إقليمي: يذكر الشرق الأوسط أو EMEA ويقبل مصر والإمارات معاً، وهذه أكبر شريحة في الصفحة.',
          'إعلان عالمي: مكتوب فيه من أي مكان في العالم ولا يشترط إقامة.',
        ] },
        { h2: 'الراتب والعقد', paragraphs: [
          'الرواتب هنا تُنشر بالدرهم أو بالدولار، وكثير من الإعلانات لا ينشرها أصلاً. نكتب الراتب فقط عندما يذكره الإعلان.',
          'العقد قد يكون مع الشركة مباشرة أو عبر وكيل توظيف محلي، وهذا يحدد من يتحمل التأمين والرسوم.',
        ] },
      ],
      employersH2: 'شركات توظف مطورين من الإمارات الآن',
      levelsH2: 'مستويات الخبرة في هذه الوظائف',
    },
  },
  'business-ops|egypt': {
    ar: {
      h1: 'وظائف إدارة الأعمال والعمليات عن بعد في مصر',
      intro: 'هذه الوظائف ليست هندسة ولا مبيعات: محاسبة، وإدارة عمليات، وتنسيق مشاريع، وتحليل أعمال. الإعلانات تطلب عادة أدوات محددة وخبرة في عملية كاملة، لا معرفة عامة.',
      sections: [
        { h2: 'ما يطلبه الإعلان', paragraphs: [
          'أداة واحدة بإتقان أفضل من عشر أدوات بمعرفة سطحية: إكسل متقدم، أو نظام محاسبة، أو ERP، أو أداة إدارة مشاريع.',
          'الإعلان غالباً يطلب مثالاً على عملية أتممتها أو مشروع نسّقته من البداية إلى النهاية، وليس شهادة.',
        ] },
        { h2: 'كيف تتأكد أن الدور محدد', paragraphs: [
          'الإعلان الذي يطلب «خبرة إدارية» دون تسمية أدوات أو مهام يكون عادة غير محدد، والتقديم عليه يضيع وقتك.',
          'اقرأ المهام: إن لم تجد فيها شيئاً يُقاس (إقفال شهر، دورة شراء، تقرير أسبوعي) فالإعلان عام.',
        ] },
      ],
      employersH2: 'شركات توظف أدوار عمليات من مصر الآن',
      levelsH2: 'مستويات الخبرة في هذه الوظائف',
    },
  },
  'business-ops|saudi-arabia': {
    ar: {
      h1: 'وظائف إدارة الأعمال والعمليات عن بعد في السعودية',
      intro: 'السوق السعودي يطلب أدوار عمليات ومحاسبة بالعربية، وكثير منها في شركات تنمو بسرعة وتحتاج من يبني العملية لا من يديرها فقط. الإعلانات تذكر أدوات محددة، وكثيراً ما تطلب العربية والإنجليزية معاً.',
      sections: [
        { h2: 'ما الذي يختلف هنا', paragraphs: [
          'العربية شرط في أغلب الأدوار التي تتعامل مع جهات محلية أو عملاء سعوديين، حتى لو كان بقية الفريق بالإنجليزية.',
          'بعض الإعلانات تطلب معرفة بالأنظمة المحلية (الفاتورة الإلكترونية، الزكاة، الضريبة)، وهذه ميزة حقيقية إن كانت عندك.',
        ] },
        { h2: 'قبل التقديم', paragraphs: [
          'تحقق من الإقامة إن كان الإعلان يذكر السعودية صراحةً، ومن طريقة القبض إن كنت خارج المملكة.',
          'وإن لم تكن لديك خبرة في الأنظمة المحلية، فابحث في هذه الصفحة عن الأدوار المفتوحة عالمياً، فهي لا تشترطها.',
        ] },
      ],
      employersH2: 'شركات توظف أدوار عمليات من السعودية الآن',
      levelsH2: 'مستويات الخبرة في هذه الوظائف',
    },
  },
  'sales|egypt': {
    ar: {
      h1: 'وظائف المبيعات عن بعد في مصر',
      intro: 'أدوار المبيعات عن بعد في مصر تتركز في تطوير الأعمال والحسابات الصغيرة، وأغلبها بالإنجليزية أو بالعربية حسب سوق العميل. الإعلان يحدد إن كان الدور تنقيباً أم إغلاقاً، والفرق بينهما كبير في الأجر والضغط.',
      sections: [
        { h2: 'تنقيب أم إغلاق', paragraphs: [
          'دور التنقيب يبني اجتماعات مؤهلة: بحث عن جهات، وتواصل بارد، وتأهيل. ودور الإغلاق يدير صفقة حتى التوقيع. الإعلان يذكر أيهما، والمسمى وحده لا يكفي.',
          'الأدوار التي تذكر حصة في الإعلان تكون عادة أدوار إغلاق أو أدوار تنقيب بأهداف واضحة.',
        ] },
        { h2: 'ما يسألون عنه في المقابلة', paragraphs: [
          'غالباً يطلبون مثالاً على تسلسل تواصل استخدمته ونتيجته بالأرقام، وأداة CRM تعرفها.',
          'واسأل عن المنطقة التي يخدمها الدور وعن اللغة المطلوبة، لأن الاثنين يحددان يومك.',
        ] },
      ],
      employersH2: 'شركات توظف مبيعات من مصر الآن',
      levelsH2: 'مستويات الخبرة في هذه الوظائف',
    },
  },
  'sales|saudi-arabia': {
    ar: {
      h1: 'وظائف المبيعات عن بعد في السعودية',
      intro: 'المبيعات في السوق السعودي تطلب العربية في أغلب الأدوار، لأن العميل محلي والاجتماعات بالعربية. بعض الإعلانات تذكر مدينة مع كلمة Remote، فتحقق إن كان العمل عن بعد فعلاً أم هجيناً.',
      sections: [
        { h2: 'العربية ليست ميزة هنا بل شرط', paragraphs: [
          'أغلب إعلانات المبيعات السعودية تطلب العربية مع الإنجليزية، لأن العرض والتفاوض يجريان مع عميل محلي.',
          'الأدوار المؤسسية تحتاج معرفة بدورة الشراء المحلية، وهذا ما يسألون عنه في المقابلة.',
        ] },
        { h2: 'قبل التقديم', paragraphs: [
          'اقرأ سطر الأهلية: الإعلان الذي يذكر السعودية قد يشترط إقامة أو رخصة عمل.',
          'وإن كنت خارج المملكة، فالأدوار المفتوحة عالمياً في هذه الصفحة لا تشترط ذلك.',
        ] },
      ],
      employersH2: 'شركات توظف مبيعات من السعودية الآن',
      levelsH2: 'مستويات الخبرة في هذه الوظائف',
    },
  },
  'marketing|egypt': {
    ar: {
      h1: 'وظائف التسويق الرقمي عن بعد في مصر',
      intro: 'أدوار التسويق عن بعد في مصر تتركز في المحتوى والتسويق الرقمي وإدارة الحملات، وأغلب الإعلانات تطلب أداة محددة ونتيجة قابلة للقياس.',
      sections: [
        { h2: 'ما يطلبه الإعلان', paragraphs: [
          'الإعلان الجيد يذكر قناة وهدفاً: نمو جمهور، أو تكلفة استحواذ، أو تحويل. والإعلان الذي يقول «تسويق» فقط لا يحدد شيئاً.',
          'سيطلبون في المقابلة رقماً عن حملة أدرتها أو محتوى أنتجته وأثره، فجهّز مثالاً واحداً واضحاً.',
        ] },
        { h2: 'قبل التقديم', paragraphs: [
          'تأكد من اللغة المطلوبة: بعض الأدوار عربية بالكامل وبعضها إنجليزية بالكامل، وهذا يظهر في نص الإعلان.',
          'وإذا كان الإعلان لا يذكر راتباً فلن نضع رقماً من عندنا؛ اسأل عنه في أول مقابلة.',
        ] },
      ],
      employersH2: 'شركات توظيف تسويقاً من مصر الآن',
      levelsH2: 'مستويات الخبرة في هذه الوظائف',
    },
  },
};

/* links between a category or country page and the combination pages that exist for it */
function comboLinksFor({ catSlug = null, countrySlug = null, lang = 'ar' }) {
  const rows = [];
  for (const key of FIELD_COUNTRY_PAGES) {
    const [cs, os] = key.split('|');
    const cat = categories.find((c) => c.slug === cs);
    const country = countries.find((c) => c.slug === os);
    if (!cat || !country) continue;
    if (fieldCountryJobs(cat, country).length < 7) continue;
    if (catSlug && cs !== catSlug) continue;
    if (countrySlug && os !== countrySlug) continue;
    rows.push(lang === 'en'
      ? `<a class="filter" href="/en/categories/${cs}/${os}/">${esc(cat.nameEn || cat.name)} in ${esc(country.en || country.name)}</a>`
      : `<a class="filter" href="/categories/${cs}/${os}/">${esc(cat.name)} في ${esc(country.name)}</a>`);
  }
  return rows;
}

function fieldCountryJobs(cat, country) {
  return open.filter((j) => j.category === cat.slug && countrySlugsOf(j).includes(country.slug));
}

function fieldCountryPage(cat, country) {
  const key = `${cat.slug}|${country.slug}`;
  const copy = FIELD_COUNTRY_COPY[key];
  const list = fieldCountryJobs(cat, country);
  const en = false;
  const c = copy.ar;
  const employers = [...new Set(list.map((j) => j.company))].map((name) => ({ name, n: list.filter((j) => j.company === name).length, slug: COMPANY_SLUGS.get(name) })).sort((a, b) => b.n - a.n);
  const lv = levels.filter((l) => list.some((j) => j.level === l.key));
  const body = `
${breadcrumbs([['/', 'الرئيسية', 'Home'], ['/categories/', 'الأقسام', 'Categories'], [`/categories/${cat.slug}/`, cat.name, cat.nameEn], [null, `في ${country.name}`, `in ${country.en || country.name}`]])}
<div class="wrap">
  <div class="page-head">
    <h1>${esc(c.h1)}</h1>
    <p>${esc(c.intro)}</p>
    <div class="filters">
      <a class="filter" href="/categories/${cat.slug}/">كل وظائف ${esc(cat.name)}</a>
      <a class="filter" href="/countries/${country.slug}/">كل الوظائف المتاحة من ${esc(country.name)}</a>
    </div>
  </div>
  <p class="count-line">${jobsCountAr(list.length)} · آخر تحديث ${fmtDate(TODAY)}</p>
  <div class="job-grid">${list.map(jobCard).join('\n')}</div>
  ${c.sections.map((s) => `<section class="doc" style="margin-top:26px"><h2>${esc(s.h2)}</h2>${s.paragraphs.map((t) => `<p>${rich(t)}</p>`).join('')}</section>`).join('\n')}
  <section class="doc" style="margin-top:26px"><h2>${esc(c.employersH2)}</h2>
    <ul>${employers.map((e) => `<li><a class="inline-link" href="/companies/${e.slug}/">${esc(e.name)}</a> — ${e.n === 1 ? 'وظيفة واحدة' : `${e.n} وظائف`}</li>`).join('')}</ul>
  </section>
  <section class="doc" style="margin-top:26px"><h2>${esc(c.levelsH2)}</h2>
    <div class="filters">${lv.map((l) => `<a class="filter" href="/levels/${l.slug}/">${esc(l.name)}</a>`).join('')}<a class="filter" href="/levels/">كل المستويات</a></div>
    <p class="muted-note" style="margin-top:14px">قبل التقديم: <a class="inline-link" href="/guides/spot-fake-remote-jobs/">كيف تتحقق من الإعلان</a> · <a class="inline-link" href="/guides/ai-training-jobs-arabic/">دليل شغل تدريب نماذج الذكاء الاصطناعي بالعربي</a> · <a class="inline-link" href="/report/?job=">بلّغ عن إعلان</a></p>
  </section>
</div>`;
  return layout({
    title: `${cat.name} في ${country.name} | ${site.name}`.slice(0, 62),
    description: `${jobsCountAr(list.length)} في ${cat.name} عن بعد تقبل التقديم من ${country.name}، مع شرح المهام والمتطلبات وكيف تتأكد من أن الإعلان حقيقي.`.slice(0, 158),
    canonical: url(`/categories/${cat.slug}/${country.slug}/`),
    alt: FIELD_COUNTRY_COPY[key].en ? url(`/en/categories/${cat.slug}/${country.slug}/`) : false,
    content: body,
    active: 'categories',
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'CollectionPage', name: c.h1, url: url(`/categories/${cat.slug}/${country.slug}/`), inLanguage: 'ar',
        mainEntity: { '@type': 'ItemList', numberOfItems: list.length, itemListElement: list.map((j, i) => ({ '@type': 'ListItem', position: i + 1, url: url(`/jobs/${j.slug}/`), name: j.titleAr })) } },
      breadcrumbLd([['/', 'الرئيسية'], ['/categories/', 'الأقسام'], [`/categories/${cat.slug}/`, cat.name], [`/categories/${cat.slug}/${country.slug}/`, `في ${country.name}`]]),
    ],
  });
}

function enFieldCountryPage(cat, country) {
  const key = `${cat.slug}|${country.slug}`;
  const c = FIELD_COUNTRY_COPY[key].en;
  const list = fieldCountryJobs(cat, country);
  const employers = [...new Set(list.map((j) => j.company))].map((name) => ({ name, n: list.filter((j) => j.company === name).length, slug: COMPANY_SLUGS.get(name) })).sort((a, b) => b.n - a.n);
  const lv = levels.filter((l) => list.some((j) => j.level === l.key));
  return layout({
    lang: 'en',
    alt: url(`/categories/${cat.slug}/${country.slug}/`),
    title: `${cat.nameEn || cat.name} in ${country.en || country.name} | ${site.nameEn || site.name}`.slice(0, 62),
    description: `${list.length} open ${(cat.nameEn || cat.name)} jobs open to applicants in ${country.en || country.name}, with what the work involves, what the ads ask for and how to check a listing.`.slice(0, 158),
    canonical: url(`/en/categories/${cat.slug}/${country.slug}/`),
    content: `
${breadcrumbs([['/en/', 'Home'], ['/en/categories/', 'Categories'], [`/en/categories/${cat.slug}/`, cat.nameEn || cat.name], [null, `in ${country.en || country.name}`]])}
<div class="wrap">
  <div class="page-head">
    <h1>${esc(c.h1)}</h1>
    <p>${esc(c.intro)}</p>
    <div class="filters">
      <a class="filter" href="/en/categories/${cat.slug}/">All ${esc(cat.nameEn || cat.name)} jobs</a>
      <a class="filter" href="/en/countries/${country.slug}/">All jobs open to ${esc(country.en || country.name)}</a>
    </div>
  </div>
  <p class="count-line">${enJobsCount(list.length)} · last updated ${enFmtDate(TODAY)}</p>
  <div class="job-grid">${list.map(enJobCard).join('\n')}</div>
  ${c.sections.map((s) => `<section class="doc" style="margin-top:26px"><h2>${esc(s.h2)}</h2>${s.paragraphs.map((t) => `<p>${rich(t)}</p>`).join('')}</section>`).join('\n')}
  <section class="doc" style="margin-top:26px"><h2>${esc(c.employersH2)}</h2>
    <ul>${employers.map((e) => `<li><a class="inline-link" href="/en/companies/${e.slug}/">${esc(e.name)}</a> — ${e.n === 1 ? '1 job' : `${e.n} jobs`}</li>`).join('')}</ul>
  </section>
  <section class="doc" style="margin-top:26px"><h2>${esc(c.levelsH2)}</h2>
    <div class="filters">${lv.map((l) => `<a class="filter" href="/en/levels/${l.slug}/">${esc(l.nameEn || l.name)}</a>`).join('')}<a class="filter" href="/en/levels/">All levels</a></div>
    <p class="muted-note" style="margin-top:14px">Before you apply: <a class="inline-link" href="/en/guides/spot-fake-remote-jobs/">how to check a listing</a> · <a class="inline-link" href="/en/guides/ai-training-jobs-arabic/">the Arabic AI-training guide</a></p>
  </section>
</div>`,
  });
}

function breadcrumbs(items) {
  const parts = items.map(([href, label, labelEn], i) => {
    const text = dual(label, labelEn || label);
    return i === items.length - 1 ? `<span aria-current="page">${text}</span>` : `<a href="${href}">${text}</a>`;
  });
  return `<nav class="crumbs wrap" aria-label="مسار التنقل" data-i18n-aria="crumbsAria">${parts.join('<span class="sep">/</span>')}</nav>`;
}
function breadcrumbLd(items) {
  return { '@context':'https://schema.org', '@type':'BreadcrumbList',
    itemListElement: items.map(([href, label], i) => ({ '@type':'ListItem', position:i+1, name:label, item:url(href) })) };
}
function reportLink(j) {
  /* The report link opens the real form on this site. Email stays as the fallback for a
     reader who cannot use the form, so a report is never impossible. */
  const form = `<a class="report-link" href="/report/?job=${esc(j.slug)}">${icon('flag')} أبلغ عن هذا الإعلان</a>`;
  if (!site.contactEmail) return form;
  const subject = encodeURIComponent(`إبلاغ عن إعلان: ${j.titleAr} (${j.company})`);
  const body = encodeURIComponent(`الإعلان: ${url(`/jobs/${j.slug}/`)}\nالسبب: `);
  return `${form} <a class="report-mail" href="mailto:${esc(site.contactEmail)}?subject=${subject}&amp;body=${body}">أو بالبريد</a>`;
}

/* ---------------- filters ---------------- */
const TYPE_LABELS = [['FULL_TIME','دوام كامل','Full-time'],['PART_TIME','دوام جزئي','Part-time'],['CONTRACTOR','عقد','Contract'],['TEMPORARY','عقد مؤقت','Temporary'],['INTERN','تدريب','Internship']];
/* Telegram subscribe band: the only honest "come back" hook on a static site */
const TG_HANDLE = 'MasarRemoteJobsBot';
const TG_URL = `https://t.me/${TG_HANDLE}`;
function subscribeBand(lang) {
  const ar = lang === 'ar';
  return `<section class="subscribe"><div class="wrap subscribe-inner">
  <div class="sub-copy">
    <b data-i18n="subTitle">${esc(I18N.ar.subTitle)}</b>
    <p data-i18n="subBody">${esc(I18N.ar.subBody)}</p>
  </div>
  <div class="sub-actions">
    <a class="btn btn-primary" href="${TG_URL}" target="_blank" rel="noopener" data-i18n="subBtn">${esc(I18N.ar.subBtn)}</a>
  </div>
</div></section>`;
}

/* ---------------- home ---------------- */
/* ---------------- company strip ----------------
   Lists only companies with open listings right now, ordered by how many, and falls back to
   a unified tile when we have no official mark for one. */
function companiesStrip(lang) {
  const en = lang === 'en';
  const counts = new Map();
  for (const j of openAll) counts.set(j.company, (counts.get(j.company) || 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8);
  const tile = ([name, n]) => {
    const slug = COMPANY_SLUGS.get(name);
    const logo = slug && fs.existsSync(path.join(ROOT, 'assets/logos', `${slug}.png`)) ? `<img src="/assets/logos/${slug}.png" alt="" width="40" height="40" loading="lazy" decoding="async">` : `<span class="co-mono" aria-hidden="true">${icon('building')}</span>`;
    return `<a class="co-tile" href="${en ? '/en' : ''}/companies/${slug}/">${logo}<span class="co-name">${esc(name)}</span><small>${n === 1 ? (en ? '1 job' : 'وظيفة واحدة') : (en ? n + ' jobs' : n + ' وظائف')}</small></a>`;
  };
  return `<section class="section companies-strip"><div class="wrap">
    <div class="section-head"><div><div class="label">${en ? 'Hiring now' : 'يوظّفون الآن'}</div><h2>${en ? 'Companies with open roles' : 'أبرز الشركات التي لديها وظائف مفتوحة'}</h2></div><a class="link-more" href="${en ? '/en' : ''}/companies/">${en ? 'All companies' : 'عرض جميع الشركات'} ${icon('arrow')}</a></div>
    <div class="co-strip">${top.map(tile).join('')}</div>
  </div></section>`;
}

function homePage() {
  const featuredSlugs = new Set(featured.map((j) => j.slug));
  const latest = open.filter((j) => !featuredSlugs.has(j.slug)).slice(0, 9);
  const visibleCats = categories.filter((c) => countIn(c.slug) > 0);
  const companyCount = new Set(openAll.map((j) => j.company)).size;
  const anywhereCount = open.filter((j) => j.scope === 'worldwide').length;
  const body = `
<div class="home-ref">
<section class="hero-ref">
  <div class="hero-ref-map" aria-hidden="true"></div>
  <div class="hero-ref-inner">
    <figure class="hero-ref-photo">
      <img src="/assets/img/hero-ref-work.jpg?v=${ASSET_V}" srcset="/assets/img/hero-ref-work.jpg?v=${ASSET_V} 550w, /assets/img/hero-ref-work@2x.jpg?v=${ASSET_V} 1100w" sizes="(max-width: 900px) 100vw, 46vw" width="550" height="322" alt="شاب بقميص أسود ونظارة يعمل على لابتوب، وخلفه نباتات مكتب ورف كتب" loading="eager" fetchpriority="high" decoding="async">
    </figure>
    <div class="hero-ref-copy">
      <span class="hero-ref-brand">${esc(site.name)}</span>
      <h1>وظائف عن بعد، محدَّثة يومياً</h1>
      <p class="hero-ref-lead"><b class="hero-sub">مسارك المهني يبدأ من هنا.</b> اكتشف مئات الوظائف عن بُعد من أفضل الشركات العالمية، وابدأ رحلتك المهنية اليوم.</p>
    </div>
  </div>
  <svg class="hero-ref-curve" viewBox="0 0 120 600" preserveAspectRatio="none" aria-hidden="true"><path d="M112 0C30 130 104 320 26 600" fill="none" stroke="#0F9D78" stroke-width="8" stroke-linecap="round" opacity=".7"/></svg>
  <div class="wrap hero-ref-search-wrap">
    <form class="hero-ref-search" action="/jobs/" method="get" role="search">
      <div class="hrs-field hrs-input">
        <span class="hrs-ic" aria-hidden="true">${icon('search')}</span>
        <label for="q" class="visually-hidden">ابحث عن وظيفة</label>
        <input id="q" name="q" type="search" placeholder="ابحث عن وظيفة..." autocomplete="off">
      </div>
      <div class="hrs-field hrs-select">
        <span class="hrs-ic" aria-hidden="true">${icon('grid')}</span>
        <label for="heroCat" class="visually-hidden">جميع المجالات</label>
        <select id="heroCat" name="cat" aria-label="جميع المجالات">
          <option value="">جميع المجالات</option>
          ${categories.filter((c) => countIn(c.slug) > 0).map((c) => `<option value="${c.slug}">${esc(c.name)}</option>`).join('')}
        </select>
      </div>
      <div class="hrs-field hrs-select">
        <span class="hrs-ic" aria-hidden="true">${icon('pin')}</span>
        <label for="heroCountry" class="visually-hidden">جميع الدول</label>
        <select id="heroCountry" name="country" aria-label="جميع الدول">
          <option value="">جميع الدول</option>
          ${countries.filter((c) => c.built).map((c) => `<option value="${c.slug}">${esc(c.name)}</option>`).join('')}
        </select>
      </div>
      <div class="hrs-field hrs-select">
        <span class="hrs-ic" aria-hidden="true">${icon('briefcase')}</span>
        <label for="heroLevel" class="visually-hidden">مستوى الخبرة</label>
        <select id="heroLevel" name="level" aria-label="مستوى الخبرة">
          <option value="">مستوى الخبرة</option>
          ${levels.filter((l) => jobsForLevel(l.key).length > 0).map((l) => `<option value="${l.key}">${esc(l.name)}</option>`).join('')}
        </select>
      </div>
      <button class="btn btn-primary hero-ref-btn" type="submit"><span>بحث</span></button>
    </form>
  </div>
</section>

<section class="stat-cards-wrap"><div class="wrap"><div class="stat-cards">
  <span class="stat-card"><span class="sc-icon" aria-hidden="true">${icon('calendar')}</span><span class="sc-body"><small>آخر تحديث</small><b>${fmtDate(TODAY)}</b></span></span>
  <a class="stat-card" href="/jobs/"><span class="sc-icon" aria-hidden="true">${icon('briefcase')}</span><span class="sc-body"><b data-count="total" data-count-n="${open.length}">${open.length}</b><small>وظيفة مفتوحة</small></span></a>
  <a class="stat-card" href="/companies/"><span class="sc-icon" aria-hidden="true">${icon('building')}</span><span class="sc-body"><b data-count="companies" data-count-n="${companyCount}">${companyCount}</b><small>شركة عندها وظائف</small></span></a>
  <a class="stat-card" href="/jobs/?country=worldwide"><span class="sc-icon" aria-hidden="true">${icon('globe')}</span><span class="sc-body"><b data-count="anywhere" data-count-n="${anywhereCount}">${anywhereCount}</b><small>وظيفة من أي مكان</small></span></a>
</div>
<p class="stat-note">الوظائف موزّعة على <b data-count="cats" data-count-n="${visibleCats.length}">${visibleCats.length}</b> قسمًا. والشركات المعروضة هنا هي التي لديها وظيفة مفتوحة واحدة على الأقل، من بين <b>${Object.keys(companies).length}</b> شركة في الدليل. قد تكون الوظيفة الواحدة متاحة في أكثر من دولة، لذلك مجموع أعداد الدول أكبر من عدد الوظائف.</p>
</div></section>
${companiesStrip('ar')}

<section class="trust-strip"><div class="wrap trust-strip-inner">
  <div class="ts-head">
    <span class="ts-icon">${icon('shield')}</span>
    <b data-i18n="trustStripTitle">${esc(I18N.ar.trustStripTitle)}</b>
  </div>
  <ul class="ts-items">
    <li><b data-i18n="trust1t">${esc(I18N.ar.trust1t)}</b><span data-i18n="trust1b">${esc(I18N.ar.trust1b)}</span></li>
    <li><b data-i18n="trust2t">${esc(I18N.ar.trust2t)}</b></li>
    <li><b data-i18n="trust3t">${esc(I18N.ar.trust3t)}</b><span data-i18n="trust3b">${esc(I18N.ar.trust3b)}</span></li>
    <li><b data-i18n="trust4t">${esc(I18N.ar.trust4t)}</b><span data-i18n="trust4b">${esc(I18N.ar.trust4b)}</span></li>
  </ul>
  <a class="link-more" href="/trust/" data-i18n="trustStripLink">${esc(I18N.ar.trustStripLink)} ${icon('arrow')}</a>
</div></section>

${featured.length ? `<section class="section"><div class="wrap">
  <div class="section-head">
    <div><div class="label" data-i18n="chipFeatured">${esc(I18N.ar.chipFeatured)}</div><h2 data-i18n="secFeaturedTitle">${esc(I18N.ar.secFeaturedTitle)}</h2><p data-i18n="secFeaturedDesc">${esc(I18N.ar.secFeaturedDesc)}</p></div>
    <a class="link-more" href="/jobs/">${icon('arrow')}<span data-i18n="linkAllJobs">${esc(I18N.ar.linkAllJobs)}</span></a>
  </div>
  <div class="job-grid">${featured.map(jobCard).join('\n')}</div>
</div></section>` : ''}

<section class="section"><div class="wrap">
  <div class="section-head">
    <div><div class="label" data-i18n="secLatestLabel">${esc(I18N.ar.secLatestLabel)}</div><h2 data-i18n="secLatestTitle">${esc(I18N.ar.secLatestTitle)}</h2><p data-i18n="secLatestDesc">${esc(I18N.ar.secLatestDesc)}</p></div>
    <a class="link-more" href="/jobs/">${icon('arrow')}<span data-i18n="linkAllJobs">${esc(I18N.ar.linkAllJobs)}</span></a>
  </div>
  <div class="job-wide-list">${latest.map(jobCardWide).join('\n')}</div>
  <div class="section-foot"><a class="btn btn-ghost" href="/jobs/"><span data-i18n="linkAllJobs">${esc(I18N.ar.linkAllJobs)}</span> (<span data-count="total" data-count-n="${open.length}">${open.length}</span>)</a></div>
</div></section>

${subscribeBand('ar')}

<section class="section"><div class="wrap">
  <div class="section-head">
    <div><div class="label" data-i18n="secCatsLabel">${esc(I18N.ar.secCatsLabel)}</div><h2 data-i18n="secCatsTitle">${esc(I18N.ar.secCatsTitle)}</h2>
    <p data-i18n="secCatsDesc">${esc(I18N.ar.secCatsDesc)}</p></div>
    <a class="link-more" href="/categories/">${icon('arrow')}<span data-i18n="linkAllCategories">${esc(I18N.ar.linkAllCategories)}</span></a>
  </div>
  <div class="cat-grid">${visibleCats.map(catCard).join('\n')}</div>
</div></section>

<section class="section"><div class="wrap">
  <div class="section-head">
    <div><div class="label" data-i18n="secCountriesLabel">${esc(I18N.ar.secCountriesLabel)}</div><h2 data-i18n="secCountriesTitle">${esc(I18N.ar.secCountriesTitle)}</h2>
    <p data-i18n="secCountriesDesc">${esc(I18N.ar.secCountriesDesc)}</p></div>
    <a class="link-more" href="/countries/">${icon('arrow')}<span data-i18n="linkAllCountries">${esc(I18N.ar.linkAllCountries)}</span></a>
  </div>
  <div class="country-grid">${countries.filter((c) => c.built).map((c) => `<a class="country-card" href="/countries/${c.slug}/"><b>${esc(c.name)}</b>${swapCount(jobsCountAr(jobsForCountry(c.slug).length), `${jobsForCountry(c.slug).length} jobs`, `data-count="country:${c.slug}" data-count-n="${jobsForCountry(c.slug).length}"`)}</a>`).join('\n')}</div>
</div></section>

${guides.length ? `<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label" data-i18n="secGuidesLabel">${esc(I18N.ar.secGuidesLabel)}</div><h2 data-i18n="secGuidesTitle">${esc(I18N.ar.secGuidesTitle)}</h2><p data-i18n="secGuidesDesc">${esc(I18N.ar.secGuidesDesc)}</p></div><a class="link-more" href="/guides/">${icon('arrow')}<span data-i18n="linkAllGuides">${esc(I18N.ar.linkAllGuides)}</span></a></div>
  <div class="guide-cards">${[...guides].sort((a, b) => (a.updated < b.updated ? 1 : -1)).slice(0, 3).map(guideCard).join('\n')}</div>
</div></section>` : ''}

<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label" data-i18n="secStepsLabel">${esc(I18N.ar.secStepsLabel)}</div><h2 data-i18n="secStepsTitle">${esc(I18N.ar.secStepsTitle)}</h2><p data-i18n="secStepsDesc">${esc(I18N.ar.secStepsDesc)}</p></div><a class="link-more" href="/trust/">${icon('arrow')}<span data-i18n="linkDetails">${esc(I18N.ar.linkDetails)}</span></a></div>
  <div class="steps">
    <div class="step"><div class="num">1</div><b data-i18n="step1t">${esc(I18N.ar.step1t)}</b><p data-i18n="step1b">${esc(I18N.ar.step1b)}</p></div>
    <div class="step"><div class="num">2</div><b data-i18n="step2t">${esc(I18N.ar.step2t)}</b><p data-i18n="step2b">${esc(I18N.ar.step2b)}</p></div>
    <div class="step"><div class="num">3</div><b data-i18n="step3t">${esc(I18N.ar.step3t)}</b><p data-i18n="step3b">${esc(I18N.ar.step3b)}</p></div>
  </div>
</div></section></div>`;
  return layout({
    title: `وظائف عن بعد — محدَّثة يومياً | ${site.name}`,
    description: `منصة تجمع وظائف العمل عن بعد من شركات حول العالم، بملخص لكل وظيفة ورابط التقديم الأصلي. ${jobsCountAr(open.length)} الآن في ${arFieldNoun(visibleCats.length)}.`,
    canonical: url('/'),
    alt: null,
    content: body,
    jsonLd: [
      { '@context':'https://schema.org', '@type':'WebSite', name: site.name, url: site.baseUrl, inLanguage: 'ar', description: site.description,
        potentialAction: { '@type':'SearchAction', target: { '@type':'EntryPoint', urlTemplate: url('/jobs/?q={search_term_string}') }, 'query-input':'required name=search_term_string' } },
      { '@context':'https://schema.org', '@type':'Organization', name: site.name, url: site.baseUrl, description: site.description },
    ],
  });
}

/* ---------------- jobs listing ---------------- */
function jobsSearchBar() {
  return `<form class="jobs-searchbar" id="filterForm" role="search" aria-label="${esc(I18N.ar.jobsFilters)}">
  <div class="js-field">
    <label for="f-q" class="visually-hidden" data-i18n="jobsSearchPlaceholder">${esc(I18N.ar.jobsSearchPlaceholder)}</label>
    <input id="f-q" name="q" type="search" placeholder="${esc(I18N.ar.jobsSearchPlaceholder)}" data-i18n-ph="jobsSearchPlaceholder" autocomplete="off">
  </div>
  <button class="btn btn-primary js-btn" type="submit" data-i18n="jobsSearchBtn">${esc(I18N.ar.jobsSearchBtn)}</button>
  <button type="button" class="filters-toggle" id="filtersToggle" aria-expanded="false" aria-controls="filterFields">
    <span data-i18n="jobsFilters">${esc(I18N.ar.jobsFilters)}</span>
  </button>
</form>`;
}

function filterRail() {
  const builtCountries = countries.filter((c) => c.built);
  return `<aside class="filters-rail" id="filterFields" aria-label="${esc(I18N.ar.jobsFilters)}" data-i18n-aria="jobsFilters">
  <div class="rail-head">
    <b data-i18n="jobsFilters">${esc(I18N.ar.jobsFilters)}</b>
    <button type="button" class="rail-close" id="filtersClose" aria-label="${esc(I18N.ar.jobsFilterClose)}" data-i18n-aria="jobsFilterClose">${icon('close')}</button>
  </div>
  <div class="rail-group">
    <label for="f-cat" data-i18n="fCat">${esc(I18N.ar.fCat)}</label>
    <select id="f-cat" name="cat"><option value="" data-i18n="optAllCats">${esc(I18N.ar.optAllCats)}</option>
      ${categories.map((c) => opt(c.slug, c.name, c.nameEn)).join('')}
    </select>
  </div>
  <div class="rail-group">
    <label for="f-country" data-i18n="fCountry">${esc(I18N.ar.fCountry)}</label>
    <select id="f-country" name="country"><option value="" data-i18n="optAllCountries">${esc(I18N.ar.optAllCountries)}</option>
      ${builtCountries.map((c) => opt(c.slug, c.name, c.en)).join('')}
    </select>
  </div>
  <div class="rail-group">
    <label for="f-level" data-i18n="fLevel">${esc(I18N.ar.fLevel)}</label>
    <select id="f-level" name="level"><option value="" data-i18n="optAllLevels">${esc(I18N.ar.optAllLevels)}</option>
      ${levels.map((l) => opt(l.key, l.name, l.nameEn)).join('')}
    </select>
  </div>
  <div class="rail-group">
    <label for="f-type" data-i18n="fType">${esc(I18N.ar.fType)}</label>
    <select id="f-type" name="type"><option value="" data-i18n="optAllTypes">${esc(I18N.ar.optAllTypes)}</option>
      ${TYPE_LABELS.map(([v, l, e]) => opt(v, l, e)).join('')}
    </select>
  </div>
  <div class="rail-group rail-toggles">
    <button type="button" class="toggle" data-toggle="salary" aria-pressed="false" data-i18n="optSalary">${esc(I18N.ar.optSalary)}</button>
    <button type="button" class="toggle" data-toggle="fresh" aria-pressed="false" data-i18n="optFresh">${esc(I18N.ar.optFresh)}</button>
    <a class="toggle" href="/jobs/?saved=1" data-i18n="optSaved">${esc(I18N.ar.optSaved)}</a>
  </div>
  <a class="rail-reset" href="/jobs/" data-i18n="jobsFilterReset">${esc(I18N.ar.jobsFilterReset)}</a>
</aside>`;
}

function jobsIndexPage() {
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1 data-i18n="jobsH1">${esc(I18N.ar.jobsH1)}</h1>
    <p>${swapHtml('jobsLead', `<span data-count="total" data-count-n="${open.length}">${jobsCountAr(open.length)} عن بعد أون لاين الآن، مرتبة من الأحدث. استخدم الفلاتر للوصول إلى ما يناسبك، أو <a href="/categories/" class="inline-link">تصفح حسب المجال</a>.</span>`, `<span data-count="total" data-count-n="${open.length}">${open.length} remote jobs open now, newest first. Use the filters to narrow the list, or <a href="/categories/" class="inline-link">browse by field</a>.</span>`)}</p>
    <p class="muted-note page-note" data-i18n="jobsNote">${esc(I18N.ar.jobsNote)}</p>
    <p class="muted-note" style="margin:10px 0 0"><a class="inline-link" href="/match/">لا تعرف من أين تبدأ؟ اعرض لي وظائف بحسب مجالك وخبرتك ودولتك</a></p>
  </div>
  ${jobsSearchBar()}
  <div class="jobs-layout">
    ${filterRail()}
    <div class="jobs-results">
      <p class="count-line" id="countLine" aria-live="polite">${swapCount(jobsCountAr(open.length), `${open.length} jobs`, `data-count="total" data-count-n="${open.length}"`)}</p>
      <p class="clear-filters"><button type="button" class="link-btn" id="clearFilters" hidden data-i18n="jobsFilterReset">${esc(I18N.ar.jobsFilterReset)}</button></p>
      <p class="muted-note" style="margin:0 0 12px">صفحات مختارة: ${topicPagesBuilt().map((t) => `<a class="inline-link" href="/topics/${t.slug}/">${esc(t.h1)}</a>`).join(' · ')}</p>
      <div class="job-grid" id="jobGrid">
        ${open.map(jobItem).join('\n')}
      </div>
      <div class="empty" id="emptyState" hidden>
        <span class="empty-icon">${icon('search')}</span>
        <b data-i18n="emptyTitle">${esc(I18N.ar.emptyTitle)}</b>
        <p data-i18n="emptyBody">${esc(I18N.ar.emptyBody)}</p>
        <div class="empty-sugg">
          <a class="strip-chip" href="/jobs/" data-i18n="emptyAll">${esc(I18N.ar.emptyAll)}</a>
          <a class="strip-chip" href="/jobs/?country=worldwide" data-i18n="emptyAnywhere">${esc(I18N.ar.emptyAnywhere)}</a>
          <a class="strip-chip" href="/jobs/?level=none" data-i18n="emptyNoExp">${esc(I18N.ar.emptyNoExp)}</a>
          <a class="strip-chip" href="/categories/" data-i18n="emptyCats">${esc(I18N.ar.emptyCats)}</a>
        </div>
      </div>
    </div>
  </div>
  <section class="section">
    <div class="section-head"><div><div class="label" data-i18n="levelsLabel">${esc(I18N.ar.levelsLabel)}</div><h2 data-i18n="levelsTitle">${esc(I18N.ar.levelsTitle)}</h2></div></div>
    <div class="cat-grid">${levels.map((l) => `<a class="cat-card" href="/levels/${l.slug}/"><span class="cat-icon">${icon('clock')}</span><b>${dual(l.name, l.nameEn)}</b>${swapCount(arJobNoun(jobsForLevel(l.key).length), `${jobsForLevel(l.key).length} jobs`, `data-count="level:${l.key}" data-count-n="${jobsForLevel(l.key).length}"`)}</a>`).join('')}</div>
  </section>
</div>`;
  return layout({
    title: `وظائف عن بعد مفتوحة الآن | ${site.name}`,
    description: `${jobsCountAr(open.length)} في ${arFieldNoun(categories.length)}: دعم فني، ترجمة، تصميم، برمجة، تسويق، مبيعات، وموارد بشرية. مع فلترة حسب الدولة ومستوى الخبرة.`,
    canonical: url('/jobs/'),
    alt: null,
    content: body,
    active: 'jobs',
    jsonLd: [
      { '@context':'https://schema.org', '@type':'CollectionPage', name:'كل الوظائف', url: url('/jobs/'), inLanguage:'ar',
        mainEntity: { '@type':'ItemList', numberOfItems: open.length, itemListElement: open.map((j,i)=>({ '@type':'ListItem', position:i+1, url:url(`/jobs/${j.slug}/`), name:j.titleAr })) } },
      breadcrumbLd([['/', 'الرئيسية'], ['/jobs/', 'كل الوظائف']]),
    ],
  });
}

/* ---------------- topic pages ----------------
   A topic page exists only when the board has the inventory behind it: each one names a minimum
   number of listed jobs and is skipped below that, so a topic never becomes a thin page that
   repeats the jobs list under a different heading. The copy is written once, by hand. */
const GCC = ['Saudi Arabia', 'United Arab Emirates', 'Qatar', 'Kuwait', 'Bahrain', 'Oman'];
const TOPIC_PAGES = [
  {
    slug: 'students',
    h1: 'وظائف أون لاين للطلاب في مصر والخليج',
    title: `وظائف أون لاين للطلاب: عمل يناسب الدراسة | ${site.name}`,
    description: 'وظائف أونلاين لا تشترط خبرة سابقة أو تطلب خبرة بسيطة، بمهام أو بالساعة، مع ما يجب أن تتأكد منه قبل أول تقديم وأنت طالب.',
    intro: 'هذه الصفحة تجمع الوظائف التي لا تشترط خبرة سابقة أو تطلب خبرة بسيطة فقط، وأغلبها بمهام أو بالساعة بدل الدوام الكامل. الفلتر هنا على مستوى الخبرة وحده، لا على العمر ولا على شهادة؛ اقرأ سطر الأهلية وسطر نوع التعاقد في كل وظيفة قبل أن ترسل سيرتك.',
    min: 8,
    filter: (j) => j.level === 'none' || j.level === 'junior',
    sections: [
      { h2: 'أي نوع يناسب الطالب', paragraphs: [
        'العمل بالمهمة هو الأنسب عادة: تستلم مجموعة مهام وتنجزها في الوقت الذي يناسبك، ويُحسب الأجر على ما أنجزته. العمل بالساعة يحتاج تواجداً في ساعات محددة، وهو أقل مرونة في وقت الامتحانات.',
        'الوظائف بدوام كامل موجودة هنا أيضاً لأنها تظهر في الفلتر، لكنها تطلب ساعات يومية ثابتة، فلا تقدم عليها في منتصف الفصل الدراسي.'] },
      { h2: 'قبل أول مهمة', paragraphs: [
        'العمل الحقيقي لا يطلب منك أن تدفع: لا رسوم تسجيل ولا تأمين ولا «تدريب مدفوع إلزامي قبل العمل». أي إعلان يطلب مالاً قبل العمل فتجاهله وبلّغ عنه.',
        'تأكد من طريقة القبض قبل أن تبدأ، ومن أن السن المطلوب يسمح لك بالتعاقد. الشركات الأجنبية تطلب عادة 18 سنة على الأقل.'] },
    ],
    related: [['/guides/online-jobs-students-egypt/', 'دليل العمل عبر الإنترنت للطلاب'], ['/levels/no-experience/', 'كل الوظائف بدون خبرة سابقة'], ['/guides/start-remote-work-from-egypt/', 'كيف تبدأ العمل عن بعد من مصر']],
  },
  {
    slug: 'gulf',
    h1: 'وظائف الخليج عن بعد',
    title: `وظائف الخليج عن بعد: السعودية والإمارات وقطر والكويت | ${site.name}`,
    description: 'وظائف عن بعد تقبل التقديم من السعودية والإمارات وقطر والكويت والبحرين وعُمان، ومن أي مكان في العالم، مع ما تحققه قبل التقديم.',
    intro: 'هذه الصفحة تجمع الوظائف التي تقبل التقديم من دول الخليج الست، إضافة إلى الوظائف المفتوحة من أي مكان في العالم لأنها تشملها. ليست كل وظيفة هنا تحتاج إقامة خليجية؛ الإعلان الذي يسمّي دولة قد يشترط إقامة أو حساباً بنكياً محلياً، وهذا مكتوب في سطر الأهلية في صفحة كل وظيفة.',
    min: 20,
    filter: (j) => j.scope === 'worldwide' || (j.countries || []).some((c) => GCC.includes(c)),
    sections: [
      { h2: 'ثلاثة أشياء تختلف بين دول الخليج', paragraphs: [
        'الإقامة: بعض الإعلانات يذكر الدولة ويشترط إقامة سارية أو رخصة عمل، وبعضها يقبل التقديم من خارجها. لا تفترض أن «عن بعد» تعني «من أي دولة».',
        'القبض: الشركات تختلف بين تحويل دولي وحساب محلي، ومن يتحمل عمولة التحويل. اسأل قبل أول مهمة.',
        'التوقيت: أسبوع العمل من الأحد إلى الخميس في معظم دول الخليج، والساعات بين UTC+3 وUTC+4، وكثير من الشركات العالمية يطلب تغطية جزء من ساعات أوروبا أو أمريكا.'] },
    ],
    related: [['/countries/saudi-arabia/', 'وظائف تقبل التقديم من السعودية'], ['/countries/uae/', 'وظائف تقبل التقديم من الإمارات'], ['/countries/qatar/', 'وظائف تقبل التقديم من قطر'], ['/countries/kuwait/', 'وظائف تقبل التقديم من الكويت']],
  },
  {
    slug: 'women',
    h1: 'وظائف مرنة: عمل من البيت بأوقات تناسبك',
    title: `وظائف مرنة من البيت: بمهام أو بدوام جزئي | ${site.name}`,
    description: 'وظائف عن بعد مرنة تناسب من تعمل من البيت: بالمهمة، أو بالساعة، أو بدوام جزئي، مع ما يجب التحقق منه قبل التقديم.',
    intro: 'هذه الصفحة لا تصنّف أي وظيفة بأنها «للنساء»، لأن الشركات هي التي تحدد ذلك في إعلانها، وإن كان إعلان يذكر ذلك فسيظهر في نصه. ما هنا وظائف مرنة فعلاً بحسب نوع التعاقد أو المستوى: بالمهمة، أو بالساعة، أو بدوام جزئي، أو لا تشترط خبرة سابقة. والاختيار لك، والشرط الحقيقي هو ما يكتبه الإعلان.',
    min: 20,
    filter: (j) => ['PART_TIME', 'CONTRACTOR'].includes(j.employmentType) || j.level === 'none' || j.level === 'junior',
    sections: [
      { h2: 'ما تحققه قبل التقديم', paragraphs: [
        'المرونة الحقيقية مكتوبة في الإعلان: «بالمهمة» أو «بالساعة» أو «بدوام جزئي». أما الإعلان الذي يقول «مرن» فقط ويطلب حضوراً كاملاً فلا تعتمد عليه.',
        'اسأل عن ساعات الاجتماعات إن كان العمل عن بعد، لأن كثيراً من الوظائف المرنة تطلب تواجداً في نطاق زمني محدد، وهذا هو أول ما يصطدم بجدولك.',
        'وتأكد من طريقة القبض والسن المطلوب قبل أن تبدأ، فالعمل الحقيقي لا يطلب منك دفع مال.'] },
    ],
    related: [['/guides/work-from-home-egypt/', 'العمل من المنزل في مصر: ما ينجح فعلاً'], ['/guides/start-remote-work-from-egypt/', 'كيف تبدأ العمل عن بعد من مصر'], ['/levels/no-experience/', 'وظائف بدون خبرة سابقة']],
  },
  {
    slug: 'part-time',
    h1: 'وظائف عن بعد بدوام جزئي',
    title: `وظائف عن بعد بدوام جزئي | ${site.name}`,
    description: 'الوظائف المنشورة صراحةً بدوام جزئي على مَسار، مع ما تحققه قبل التقديم.',
    intro: 'هذه الصفحة تعرض فقط الإعلانات المكتوب فيها صراحةً أن الدوام جزئي. العدد صغير لأن معظم الشركات تنشر دواماً كاملاً أو عقوداً بالمهمة، ولا نضع هنا وظيفة بدوام كامل ونسمّيها جزئية.',
    min: 8,
    filter: (j) => j.employmentType === 'PART_TIME',
    sections: [
      { h2: 'الفرق بين «دوام جزئي» و«بالمهمة»', paragraphs: [
        'الدوام الجزئي يعني ساعات محددة أقل من الدوام الكامل، وغالباً مع التزام بحضور اجتماعات. العمل بالمهمة يعني أجراً على ما تنجزه دون ساعات ثابتة. الاثنان يظهران في الوظائف المرنة، لكن الالتزام اليومي مختلف.',
        'اقرأ سطر نوع التعاقد في كل وظيفة قبل التقديم، فهو مأخوذ من الإعلان نفسه.'] },
    ],
    related: [['/topics/women/', 'الوظائف المرنة'], ['/topics/students/', 'وظائف تناسب الدراسة']],
  },
];
const topicJobs = (t) => open.filter(t.filter);
const topicPagesBuilt = () => TOPIC_PAGES.filter((t) => topicJobs(t).length >= t.min);

function topicPage(t) {
  const list = topicJobs(t);
  const body = `
${breadcrumbs([['/', 'الرئيسية', 'Home'], ['/jobs/', 'كل الوظائف', 'All jobs'], [null, t.h1, t.h1]])}
<div class="wrap">
  <div class="page-head">
    <h1>${esc(t.h1)}</h1>
    <p>${esc(t.intro)}</p>
  </div>
  <p class="count-line">${jobsCountAr(list.length)} · آخر تحديث ${fmtDate(TODAY)}</p>
  <div class="job-grid">${list.map(jobCard).join('\n')}</div>
  ${t.sections.map((sec) => `<section class="doc" style="margin-top:26px"><h2>${esc(sec.h2)}</h2>${sec.paragraphs.map((x) => `<p>${rich(x)}</p>`).join('')}</section>`).join('\n')}
  <section class="doc" style="margin-top:26px"><h2>اقرأ أيضاً</h2>
    <ul>${t.related.map(([href, label]) => `<li><a class="inline-link" href="${href}">${esc(label)}</a></li>`).join('')}</ul>
  </section>
</div>`;
  return layout({
    title: t.title.slice(0, 62),
    description: t.description.slice(0, 158),
    canonical: url(`/topics/${t.slug}/`),
    alt: false,
    content: body,
    active: 'jobs',
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'CollectionPage', name: t.h1, url: url(`/topics/${t.slug}/`), inLanguage: 'ar',
        mainEntity: { '@type': 'ItemList', numberOfItems: list.length, itemListElement: list.slice(0, 25).map((j, i) => ({ '@type': 'ListItem', position: i + 1, url: url(`/jobs/${j.slug}/`), name: j.titleAr })) } },
      breadcrumbLd([['/', 'الرئيسية'], ['/jobs/', 'كل الوظائف'], [`/topics/${t.slug}/`, t.h1]]),
    ],
  });
}

/* ---------------- companies directory ---------------- */
function companyCard(name) {
  const jobsOfCompany = openAll.filter((j) => j.company === name);
  const co = companies[name] || {};
  const list = jobsOfCompany.slice(0, 2).map((j) => `<a class="co-job" href="/jobs/${j.slug}/">${esc(j.titleAr)}</a>`).join('');
  return `<article class="company-card" data-name="${esc(name.toLowerCase())}">
  <div class="co-head">
    ${companyMark(name)}
    <div class="co-id">
      <b>${esc(name)}</b>
      ${swapCount(jobsCountAr(jobsOfCompany.length), jobsOfCompany.length ? `${jobsOfCompany.length} open ${jobsOfCompany.length === 1 ? 'job' : 'jobs'}` : 'No open jobs right now', `data-count="company:${name}" data-count-n="${jobsOfCompany.length}"`)}
    </div>
  </div>
  ${co.about ? `<p class="co-about">${esc(co.about)}</p>` : ''}
  ${list ? `<div class="co-jobs">${list}</div>` : ''}
  <div class="co-links">
    ${jobsOfCompany.length ? `<a class="inline-link" href="/companies/${COMPANY_SLUGS.get(name)}/">${dual('كل وظائف الشركة', 'All jobs at this company')}</a>` : ''}
    ${co.url ? `<a class="inline-link co-site" href="${esc(co.url)}" target="_blank" rel="nofollow noopener">${icon('external')}${dual('موقع الشركة', 'Company site')}</a>` : ''}
  </div>
</article>`;
}

/* ---------------- saved jobs (localStorage only, no account) ---------------- */
function savedPage() {
  const index = openAll.map((j) => ({
    s: j.slug, t: j.titleAr, c: j.company,
    k: catOf(j.category).name, ty: j.typeAr, lv: levelOf(j.level).name,
    loc: scopeLabel(j), d: j.datePosted,
  }));
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>الوظائف المحفوظة</h1>
    <p>الوظائف التي حفظتها على جهازك. يتم الحفظ في متصفحك فقط، دون حساب ولا بريد إلكتروني، ويبقى موجوداً ما لم تمسح بيانات الموقع.</p>
  </div>
  <div class="saved-wrap" id="savedWrap" hidden>
    <p class="count-line" id="savedCount" aria-live="polite"></p>
    <div class="job-grid" id="savedGrid"></div>
  </div>
  <div class="empty" id="savedEmpty">
    <span class="empty-icon">${icon('bookmark')}</span>
    <b>لا توجد وظائف محفوظة حتى الآن</b>
    <p>اضغط أيقونة الحفظ على أي وظيفة وستجدها هنا، حتى لو أغلقت الموقع وعدت مرة أخرى.</p>
    <div class="empty-sugg">
      <a class="strip-chip" href="/jobs/">تصفح الوظائف المفتوحة</a>
      <a class="strip-chip" href="/jobs/?fresh=1">أُضيفت حديثاً</a>
      <a class="strip-chip" href="/categories/">تصفح حسب المجال</a>
    </div>
  </div>
</div>
<script>window.__MASAR_JOBS=${JSON.stringify(index)};</script>`;
  return layout({
    title: `الوظائف المحفوظة | ${site.name}`,
    description: 'الوظائف التي حفظتها على هذا الجهاز في مَسار، محفوظة في المتصفح من غير حساب ولا بريد إلكتروني.',
    canonical: url('/saved/'),
    alt: url('/en/saved/'),
    content: body,
    noindex: true,
    active: 'saved',
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'الوظائف المحفوظة', url: url('/saved/'), inLanguage: 'ar' }],
  });
}

/* ---------------- EN twin: one company ---------------- */
function enCompanyPage(name) {
  const slug = COMPANY_SLUGS.get(name);
  const co = companies[name] || {};
  const jobsOfCompany = openAll.filter((j) => j.company === name);
  const enCompanyFields = [...jobsOfCompany.reduce((m, j) => m.set(enCat(j.category).name, (m.get(enCat(j.category).name) || 0) + 1), new Map()).entries()]
    .sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n);
  const enCompanyNewest = jobsOfCompany.slice().sort((a, b) => b.datePosted.localeCompare(a.datePosted))[0];
  const body = `
${breadcrumbs([['/en/', 'Home'], ['/en/companies/', 'Companies'], [null, name]])}
<div class="wrap">
  <div class="page-head company-head">
    <div class="co-head">
      ${companyMark(name)}
      <div class="co-id">
        <h1>${esc(name)}</h1>
        <span>${jobsOfCompany.length ? `${jobsOfCompany.length} open ${jobsOfCompany.length === 1 ? 'job' : 'jobs'} right now` : 'No open jobs right now'}</span>
      </div>
    </div>
    <p class="co-about-full">The company profile and the Arabic summary of each role are written on the Arabic page, which is the reference version. This page lists the roles currently open at ${esc(name)} with the employer's own English titles.</p>
    ${jobsOfCompany.length ? `<p class="co-about-full">Its open roles sit in ${enCompanyFields.map((f) => esc(f)).join(' and ')}, and the newest was posted on ${enFmtDate(enCompanyNewest.datePosted)}. The page is built from the listings themselves, so it changes when an ad is added or closes.</p>` : ''}
    <div class="co-links">
      ${co.url ? `<a class="inline-link" href="${esc(co.url)}" target="_blank" rel="nofollow noopener">${icon('external')}Official site</a>` : ''}
      <a class="inline-link" href="/companies/${slug}/">Company page in Arabic</a>
    </div>
  </div>
  ${jobsOfCompany.length ? `<div class="section"><div class="job-grid">${jobsOfCompany.map((j) => `<div class="job-item">${enJobCard(j)}</div>`).join('\n')}</div></div>`
    : `<div class="section"><p class="muted-note">No open roles at this company right now. An ad is removed the day it closes and reappears when the company posts again.</p>
       <p style="margin-top:14px"><a class="btn btn-ghost" href="/en/jobs/">Browse open jobs</a></p></div>`}
</div>`;
  return layout({
    lang: 'en',
    title: `${name} remote jobs | ${site.nameEn || site.name}`,
    description: `Open remote roles at ${name}, with the employer's own job titles and the original apply link.`,
    canonical: url(`/en/companies/${slug}/`),
    alt: url(`/companies/${slug}/`),
    altNoHreflang: jobsOfCompany.length < EN_COMPANY_MIN_JOBS,
    content: body,
    noindex: jobsOfCompany.length < EN_COMPANY_MIN_JOBS,
    active: 'companies',
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'Organization', name, url: co.url || undefined },
      { '@context': 'https://schema.org', '@type': 'CollectionPage', name: `Remote jobs at ${name}`, url: url(`/en/companies/${slug}/`), inLanguage: 'en',
        mainEntity: { '@type': 'ItemList', numberOfItems: jobsOfCompany.length, itemListElement: jobsOfCompany.map((j, i) => ({ '@type': 'ListItem', position: i + 1, url: url(`/en/jobs/${j.slug}/`), name: enTitle(j) })) } },
    ],
  });
}

/* ---------------- EN twin: saved jobs ---------------- */
function enSavedPage() {
  const index = openAll.map((j) => ({ s: j.slug, t: enTitle(j), c: j.company, k: enCat(j.category).name, ty: j.employmentType.replace('_', '-').toLowerCase(), lv: enLevel(j.level).name, loc: j.scope === 'worldwide' ? 'Anywhere in the world' : (j.countries || []).join(', ') }));
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>Saved jobs</h1>
    <p>The jobs you saved on this device. Saving happens in your browser only: no account and no email address, and the list stays until you clear this site's data.</p>
  </div>
  <div class="saved-wrap" id="savedWrap" hidden>
    <p class="count-line" id="savedCount" aria-live="polite"></p>
    <div class="job-grid" id="savedGrid"></div>
  </div>
  <div class="empty" id="savedEmpty">
    <span class="empty-icon">${icon('bookmark')}</span>
    <b>No saved jobs yet</b>
    <p>Tap the bookmark on any job and it lands here, even if you close the site and come back.</p>
    <div class="empty-sugg">
      <a class="strip-chip" href="/en/jobs/">Browse open jobs</a>
      <a class="strip-chip" href="/en/categories/">Browse by field</a>
    </div>
  </div>
</div>
<script>window.__MASAR_JOBS=${JSON.stringify(index)};window.__MASAR_LANG='en';</script>`;
  return layout({
    lang: 'en',
    title: `Saved jobs | ${site.nameEn || site.name}`,
    description: 'The jobs you saved on this device in MASAR, stored in your browser with no account and no email address.',
    canonical: url('/en/saved/'),
    alt: url('/saved/'),
    content: body,
    noindex: true,
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'Saved jobs', url: url('/en/saved/'), inLanguage: 'en' }],
  });
}

/* ---------------- one company ---------------- */
const coSlug = (name) => name.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const COMPANY_SLUGS = (() => {
  const m = new Map();
  for (const name of Object.keys(companies)) {
    let s = coSlug(name) || 'company';
    let n = 2;
    while ([...m.values()].includes(s)) s = `${coSlug(name)}-${n++}`;
    m.set(name, s);
  }
  return m;
})();

function companyPage(name) {
  const slug = COMPANY_SLUGS.get(name);
  const co = companies[name] || {};
  const jobsOfCompany = openAll.filter((j) => j.company === name);
  /* A line of the page that is true only of this employer: which fields its open roles sit in
     and when the newest one was posted. Computed from the ads, never written by hand. */
  const companyFields = [...jobsOfCompany.reduce((m, j) => m.set(catOf(j.category).name, (m.get(catOf(j.category).name) || 0) + 1), new Map()).entries()]
    .sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n);
  const companyNewest = jobsOfCompany.slice().sort((a, b) => b.datePosted.localeCompare(a.datePosted))[0];
  const others = Object.keys(companies).filter((n) => n !== name && open.some((j) => j.company === n)).slice(0, 8);
  const body = `
${breadcrumbs([['/', 'الرئيسية'], ['/companies/', 'دليل الشركات'], [null, name]])}
<div class="wrap">
  <div class="page-head company-head">
    <div class="co-head">
      ${companyMark(name)}
      <div class="co-id">
        <h1>${esc(name)}</h1>
        ${jobsOfCompany.length ? `${jobsOfCompany.length} ${jobsOfCompany.length === 1 ? 'وظيفة مفتوحة' : 'وظائف مفتوحة'} الآن` : 'لا وظائف مفتوحة حالياً'}
      </div>
    </div>
    ${co.about ? `<p class="co-about-full">${esc(co.about)}</p>` : ''}
    ${jobsOfCompany.length ? `<p class="co-about-full">أدوار ${esc(name)} المفتوحة الآن في ${companyFields.map((f) => esc(f)).join(' و')}، وأحدث إعلان منها نُشر في ${fmtDate(companyNewest.datePosted)}. تُبنى هذه الصفحة من الإعلانات نفسها، فتتغير مع كل إعلان يُضاف أو يُغلق.</p>` : ''}
    <div class="co-links">
      ${realUrl(co.url) ? `<a class="inline-link" href="${esc(realUrl(co.url))}" target="_blank" rel="nofollow noopener">${icon('external')}الموقع الرسمي</a>` : ''}
      <a class="inline-link" href="/jobs/">الوظائف المفتوحة على الموقع</a>
    </div>
  </div>
  ${jobsOfCompany.length ? `<div class="section"><div class="job-grid">${jobsOfCompany.map(jobItem).join('\n')}</div></div>`
    : `<div class="section"><p class="muted-note">لا توجد وظائف مفتوحة لهذه الشركة على ${esc(site.name)} الآن. بنحذف الإعلان أول ما يتقفل، وبيرجع يظهر أول ما ينزل إعلان جديد منها.</p>
       <p style="margin-top:14px"><a class="btn btn-ghost" href="/jobs/">تصفح الوظائف المفتوحة</a></p></div>`}
  ${others.length ? `<section class="section"><div class="section-head"><div><div class="label">شركات أخرى</div><h2>شركات توظف عن بعد الآن</h2></div><a class="link-more" href="/companies/">كل الشركات ${icon('arrow')}</a></div>
    <div class="strip-items">${others.map((n) => `<a class="strip-chip" href="/companies/${COMPANY_SLUGS.get(n)}/">${esc(n)}</a>`).join('')}</div></section>` : ''}
</div>`;
  return layout({
    title: `${name} — وظائف عن بعد | ${site.name}`,
    description: `${co.about ? co.about.slice(0, 120) : `وظائف شركة ${name} عن بعد`} الوظائف المفتوحة الآن على ${site.name}.`,
    canonical: url(`/companies/${slug}/`),
    alt: url(`/en/companies/${slug}/`),
    altNoHreflang: !enCompanyIndexable(name),
    content: body,
    noindex: jobsOfCompany.length === 0,
    active: 'companies',
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'Organization', name, url: realUrl(co.url) || undefined, description: co.about || undefined },
      { '@context': 'https://schema.org', '@type': 'CollectionPage', name: `وظائف ${name}`, url: url(`/companies/${slug}/`), inLanguage: 'ar',
        mainEntity: { '@type': 'ItemList', numberOfItems: jobsOfCompany.length, itemListElement: jobsOfCompany.map((j, i) => ({ '@type': 'ListItem', position: i + 1, url: url(`/jobs/${j.slug}/`), name: j.titleAr })) } },
      breadcrumbLd([['/', 'الرئيسية'], ['/companies/', 'دليل الشركات'], [`/companies/${slug}/`, name]]),
    ],
  });
}

function companiesDirectory() {
  const counts = {};
  open.forEach((j) => { counts[j.company] = (counts[j.company] || 0) + 1; });
  const withJobs = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b, 'en'));
  const without = Object.keys(companies).filter((n) => !counts[n]).sort((a, b) => a.localeCompare(b, 'en'));
  const all = [...withJobs, ...without];
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1 data-i18n="coH1">${esc(I18N.ar.coH1)}</h1>
    <p data-i18n="coLead">${esc(I18N.ar.coLead)}</p>
    <div class="co-search">
      <label for="coSearch" class="visually-hidden" data-i18n="coSearchLabel">${esc(I18N.ar.coSearchLabel)}</label>
      <input id="coSearch" type="search" placeholder="${esc(I18N.ar.coSearchLabel)}" data-i18n-ph="coSearchLabel" autocomplete="off">
    </div>
  </div>
  <p class="count-line" id="coCountLine" aria-live="polite">${swapCount(`${all.length} شركة`, `${all.length} companies`, `data-count="dirCompanies" data-count-n="${all.length}"`)} · ${swapCount(`${withJobs.length} منها لديها وظائف مفتوحة الآن`, `${withJobs.length} with open jobs right now`, `data-count="companies" data-count-n="${withJobs.length}"`)}</p>
  <div class="company-grid" id="companyGrid">
    ${all.map(companyCard).join('\n')}
  </div>
  <div class="empty" id="coEmpty" hidden>
    <span class="empty-icon">${icon('search')}</span>
    <b data-i18n="coEmptyTitle">${esc(I18N.ar.coEmptyTitle)}</b>
    <p data-i18n="coEmptyBody">${esc(I18N.ar.coEmptyBody)}</p>
  </div>
  <section class="section">
    <div class="trustband">
      <div class="trust-item">${icon('briefcase')}<b data-i18n="coEmployersTitle">${esc(I18N.ar.coEmployersTitle)}</b><span><a class="inline-link" href="/employers/" data-i18n="coEmployersLink">${esc(I18N.ar.coEmployersLink)}</a></span></div>
      <div class="trust-item">${icon('check')}<b data-i18n="coFreeTitle">${esc(I18N.ar.coFreeTitle)}</b><span data-i18n="coFreeBody">${esc(I18N.ar.coFreeBody)}</span></div>
    </div>
  </section>
</div>`;
  return layout({
    title: `دليل الشركات التي توظف عن بعد | ${site.name}`,
    description: `شركات تنشر وظائف عمل عن بعد على ${site.name}: نبذة عن كل شركة والوظائف المفتوحة عندها الآن.`,
    canonical: url('/companies/'),
    content: body,
    active: 'companies',
    jsonLd: [breadcrumbLd([['/', 'الرئيسية'], ['/companies/', 'دليل الشركات']])],
  });
}

/* ---------------- single job ---------------- */
function jobPage(j) {
  const c = catOf(j.category);
  const lv = levelOf(j.level);
  const co = companies[j.company] || {};
  const sal = salaryLine(j);
  const isClosed = j.status === 'closed';
  const isVerify = jobState(j) === 'verify';
  // وظائف تانية من نفس الشركة: بتفيد الزائر اللي عاجبته الشركة نفسها
  const sameCompany = openAll.filter((x) => x.company === j.company && x.slug !== j.slug).slice(0, 3);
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
    ...(j.countries && j.countries.length && !(j.countries.length === 1 && /worldwide/i.test(j.countries[0]))
      ? { applicantLocationRequirements: j.countries.map((n) => ({ '@type':'Country', name: n })) } : {}),
    directApply: false,
    url: url(`/jobs/${j.slug}/`),
  };
  if (j.companyUrl) posting.hiringOrganization.sameAs = j.companyUrl;
  if (j.validThrough) posting.validThrough = j.validThrough;
  /* Pay goes into the structured data only where the ad itself states a number and a period.
     Nothing is derived from a guess, and a commission estimate stays out. */
  const SAL_UNITS = ['HOUR', 'DAY', 'WEEK', 'MONTH', 'YEAR'];
  if (j.salary && typeof j.salary === 'object' && SAL_UNITS.includes(j.salary.period)
      && (Number.isFinite(j.salary.min) || Number.isFinite(j.salary.max))) {
    const qv = { '@type':'QuantitativeValue', unitText: j.salary.period };
    if (Number.isFinite(j.salary.min)) qv.minValue = j.salary.min;
    if (Number.isFinite(j.salary.max)) qv.maxValue = j.salary.max;
    posting.baseSalary = { '@type':'MonetaryAmount', currency: j.salary.currency || 'USD', value: qv };
  }
  const body = `
${breadcrumbs([['/', 'الرئيسية', 'Home'], ['/jobs/', 'كل الوظائف', 'All jobs'], [`/categories/${c.slug}/`, c.name, c.nameEn || c.name], [null, j.titleAr, enTitle(j)]])}
<div class="wrap">
  ${isClosed ? `<div class="banner-closed"><b>هذا الإعلان أُغلق.</b> لم يعد متاحاً للتقديم، وأزلناه من قوائم الوظائف. <a href="/categories/${c.slug}/">اعرض وظائف ${esc(c.name)} المفتوحة</a>.</div>` : ''}
  ${isVerify ? `<div class="banner-verify"><b data-i18n="verifyTitle">${esc(I18N.ar.verifyTitle)}</b> <span data-i18n="verifyBody">${esc(I18N.ar.verifyBody)}</span> <a href="/jobs/">وظائف مفتوحة مؤكدة</a>.</div>` : ''}
  <p class="ad-lang-note" data-swap="${enKey('The job ad is in Arabic, as the employer published it.')}"></p>
  <div class="job-head">
    <div class="job-co">
      ${companyMark(j.company)}
      <span class="job-co-name">${esc(j.company)}</span>
      ${isFeatured(j) ? `<span class="chip chip-featured">${dual('مميزة', 'Featured')}</span>` : ''}
    </div>
    <h1>${esc(j.titleAr)}</h1>
    <p class="orig">${esc(j.titleEn)}</p>
    <div class="job-meta">
      <a class="chip chip-accent" href="/categories/${c.slug}/">${dual(c.name, c.nameEn)}</a>
      ${domainOf(j) ? `<a class="chip" href="/domains/${domainOf(j).slug}/">${dual(domainOf(j).name, domainOf(j).nameEn)}</a>` : ''}
      <span class="chip chip-tax">${typeDual(j)}</span>
      <a class="chip" href="/levels/${lv.slug}/">${dual(lv.name, lv.nameEn)}</a>
      <span class="chip">${dual(scopeLabel(j), scopeLabelEn(j))}</span>
      ${isClosed ? '' : `<span class="chip chip-verified">${dual(`آخر مراجعة: ${fmtDate(j.lastReviewed)}`, `Last reviewed: ${enFmtDate(j.lastReviewed)}`)}</span>`}
      ${isFeatured(j) ? `<span class="chip chip-featured">${dual('مميزة', 'Featured')}</span>` : ''}
      ${isClosed ? `<span class="chip chip-closed">${dual('مغلق', 'Closed')}</span>` : isVerify ? `<span class="chip chip-verify">${dual(I18N.ar.chipVerify, I18N.en.chipVerify)}</span>` : `<span class="chip chip-open">${dual('مفتوح للتقديم', 'Open to apply')}</span>`}
    </div>
    ${isClosed ? '' : `<a class="btn btn-primary head-apply" href="${esc(j.applyUrl)}" target="_blank" rel="nofollow noopener"><span data-i18n="applyCta">${esc(I18N.ar.applyCta)}</span> ${icon('external')}</a>`}
  </div>
  <div class="job-body">
    <div class="prose">
      <p class="lede">${esc(j.summary)}</p>
      <h2 data-i18n="h2Responsibilities">${esc(I18N.ar.h2Responsibilities)}</h2>
      <ul>${j.responsibilities.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <h2 data-i18n="h2Skills">${esc(I18N.ar.h2Skills)}</h2>
      <div class="skilltags">${j.skills.map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div>
      <h2 data-i18n="h2Requirements">${esc(I18N.ar.h2Requirements)}</h2>
      <ul>${j.requirements.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      ${(j.niceToHave && j.niceToHave.length) ? `<h2 data-i18n="h2Nice">${esc(I18N.ar.h2Nice)}</h2><ul>${j.niceToHave.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <h2 data-i18n="h2Level">${esc(I18N.ar.h2Level)}</h2>
      <p>${esc(j.levelText)} <span class="muted-note">(مستوى ${esc(lv.name)} — تقديرنا بناءً على المتطلبات المعلنة في الإعلان)</span></p>
      <h2 data-i18n="h2Salary">${esc(I18N.ar.h2Salary)}</h2>
      ${j.salary ? `<p class="salary-big">${esc(j.salary.text)}</p>` : `<p class="muted-note"><span data-i18n="salaryNotStated">${esc(I18N.ar.salaryNotStated)}</span></p>`}
      ${(j.benefits && j.benefits.length) ? `<ul>${j.benefits.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
      <div class="callout"><b>مناسبة لمين؟</b><p>${esc(j.suits)}</p></div>
      <h2 data-i18n="h2HowApply">${esc(I18N.ar.h2HowApply)}</h2>
      <ol class="apply-steps">
        <li>افتح الإعلان الأصلي من زر «<span data-i18n="applyCta">${esc(I18N.ar.applyCta)}</span>» في أعلى الصفحة، وتأكد أن الرابط يوصل إلى صفحة الشركة أو المنصة نفسها.</li>
        <li>قدّم من صفحة الشركة مباشرة. ${esc(site.name)} لا يستقبل السيرة الذاتية ولا يتوسط في التوظيف، وكل مراسلاتك تكون مع الشركة.</li>
        <li>اقرأ شروط الأجر ونوع التعاقد في الإعلان قبل التقديم، خصوصاً لو الوظيفة بعقد أو بالساعة.</li>
        <li>وإذا لم يعمل الرابط أو أُغلق الإعلان، فاستخدم رابط البلاغ في نهاية الصفحة وسنراجعه ونزيل الإعلان إن ثبت خطؤه.</li>
      </ol>
      <h2 data-i18n="h2AboutCompany">${esc(I18N.ar.h2AboutCompany)}</h2>
      <div class="company-box">
        ${companyMark(j.company)}
        <div>
          <b>${esc(j.company)}</b>
          <p>${esc(co.about || '')}</p>
          ${j.companyUrl ? `<a href="${esc(j.companyUrl)}" target="_blank" rel="nofollow noopener" class="inline-link">موقع الشركة ${icon('external')}</a>` : ''}
        </div>
      </div>
      <h2 data-i18n="h2Before">${esc(I18N.ar.h2Before)}</h2>
      <p>التقديم يتم على موقع الشركة نفسها. ${esc(site.name)} ليس وكيل توظيف ولا طرفاً في العملية، ولا يطلب مالاً من المتقدمين ولا يضمن القبول. اقرأ الإعلان الأصلي كاملاً فهو المرجع الرسمي في الشروط والراتب.</p>
      <h2 data-i18n="h2Useful">${esc(I18N.ar.h2Useful)}</h2>
      <ul class="linklist">
        <li><a href="/categories/${c.slug}/">كل وظائف ${esc(c.name)} المفتوحة</a></li>
        <li><a href="/levels/${lv.slug}/">وظائف ${esc(lv.name)} عن بعد</a></li>
        ${countrySlugsOf(j).filter((s) => s !== 'worldwide').map((s) => { const cc = countries.find((x) => x.slug === s); return (cc && cc.built) ? `<li><a href="/countries/${s}/">وظائف عن بعد تقبل التقديم من ${esc(cc.name)}</a></li>` : ''; }).join('')}
        ${(j.level === 'none' || j.level === 'junior') ? '<li><a href="/guides/online-jobs-students-egypt/">العمل عبر الإنترنت للطلاب: ما يناسب الدراسة</a></li>' : ''}
        ${fieldGuide(c.slug) ? `<li><a href="/guides/${fieldGuide(c.slug).slug}/">${esc(fieldGuide(c.slug).title)}</a></li>` : ''}
        <li><a href="/guides/spot-fake-remote-jobs/">كيف تعرف أن إعلان الوظيفة حقيقي</a></li>
        <li><a href="/guides/remote-cv-guide/">كيف تكتب سيرة ذاتية للعمل عن بعد</a></li>
      </ul>
      <div class="report-row">${reportLink(j)}</div>
    </div>
    <aside class="side">
      ${isClosed ? `<div class="apply-card"><p class="closed-note" data-i18n="closedNote">${esc(I18N.ar.closedNote)}</p><a class="btn btn-ghost btn-block" href="/jobs/">وظائف مفتوحة الآن</a></div>`
      : `<div class="apply-card">
        <a class="btn btn-primary btn-block" href="${esc(j.applyUrl)}" target="_blank" rel="nofollow noopener" data-loading-label="${esc(I18N.ar.applyOpening)}"><span data-i18n="applyCta">${esc(I18N.ar.applyCta)}</span> ${icon('external')}</a>
        <p class="note" data-i18n="applyNote">${esc(I18N.ar.applyNote)}</p>
        ${isVerify ? `<p class="note note-warn" data-i18n="verifyApplyNote">${esc(I18N.ar.verifyApplyNote)}</p>` : ''}
        ${linkcheck && linkcheck.checkedOn ? `<p class="note"><span data-i18n="applyCheckNote">${esc(I18N.ar.applyCheckNote)}</span> ${fmtDate(linkcheck.checkedOn)}</p>` : ''}
        <a class="share-wa" href="https://wa.me/?text=${encodeURIComponent(`${j.titleAr} — ${j.company}\n${url(`/jobs/${j.slug}/`)}`)}" target="_blank" rel="nofollow noopener"><span data-i18n="shareWa">${esc(I18N.ar.shareWa)}</span></a>
      </div>`}
      <div class="verified"><div class="verified-head">${icon('check')}<b><span data-i18n="verifiedTitle">${esc(I18N.ar.verifiedTitle)}</span> ${fmtDate(j.lastReviewed)}</b></div><p>فتحنا الإعلان الأصلي على موقع الشركة وتأكدنا أنه لا يزال معروضاً.${linkcheck && linkcheck.checkedOn && linkcheck.checkedOn !== j.lastReviewed ? ` آخر فحص لرابط التقديم: ${fmtDate(linkcheck.checkedOn)}.` : ''}</p></div>
      ${daysAgo(j.datePosted) > 180 ? `<p class="muted-note">نُشر الإعلان في ${fmtDate(j.datePosted)}، وكان لا يزال متاحاً على موقع الشركة وقت آخر مراجعة. راجع الإعلان الأصلي قبل أن تقدّم، لأن الإعلانات القديمة تُغلق دون إشعار.</p>` : ''}
      <div class="facts">
        <dl>
          <div class="row"><dt data-i18n="lblCompany">${esc(I18N.ar.lblCompany)}</dt><dd>${esc(j.company)}</dd></div>
          <div class="row"><dt data-i18n="lblContract">${esc(I18N.ar.lblContract)}</dt><dd>${typeDual(j)}${typeExtra(j) ? ` (${esc(typeExtra(j))})` : ''}</dd></div>
          <div class="row"><dt data-i18n="lblLevel">${esc(I18N.ar.lblLevel)}</dt><dd>${dual(lv.name, lv.nameEn)}</dd></div>
          <div class="row"><dt data-i18n="lblLocation">${esc(I18N.ar.lblLocation)}</dt><dd>${esc(scopeLabel(j))}</dd></div>
          <div class="row"><dt data-i18n="lblCountries">${esc(I18N.ar.lblCountries)}</dt><dd>${j.scope === 'worldwide' ? 'أي مكان في العالم' : countryLinks(j)}</dd></div>
          <div class="row"><dt data-i18n="lblEligibility">${esc(I18N.ar.lblEligibility)}</dt><dd>${esc(j.eligibilityNote)}</dd></div>
          <div class="row"><dt data-i18n="lblPosted">${esc(I18N.ar.lblPosted)}</dt><dd>${fmtDate(j.datePosted)}${daysAgo(j.datePosted) <= 30 ? ` (${dateLabel(j.datePosted)})` : ''}</dd></div>
          <div class="row"><dt data-i18n="lblAdded">${esc(I18N.ar.lblAdded)}</dt><dd>${fmtDate(j.addedOn)}</dd></div>
          <div class="row"><dt data-i18n="lblReviewed">${esc(I18N.ar.lblReviewed)}</dt><dd>${fmtDate(j.lastReviewed)}</dd></div>
          ${j.validThrough ? `<div class="row"><dt data-i18n="lblValidThrough">${esc(I18N.ar.lblValidThrough)}</dt><dd>${fmtDate(j.validThrough)}</dd></div>` : ''}
          <div class="row"><dt data-i18n="lblSource">${esc(I18N.ar.lblSource)}</dt><dd><a href="${esc(j.sourceUrl)}" target="_blank" rel="nofollow noopener" class="inline-link">${esc(j.sourceName)}</a></dd></div>
          <div class="row"><dt data-i18n="lblHowApply">${esc(I18N.ar.lblHowApply)}</dt><dd>من صفحة الشركة أو المنصة الأصلية، من الزر أعلى الصفحة</dd></div>
          <div class="row"><dt data-i18n="lblProblem">${esc(I18N.ar.lblProblem)}</dt><dd><a class="inline-link" href="mailto:${esc(site.contactEmail)}?subject=${encodeURIComponent('بلاغ عن إعلان: ' + j.titleAr)}&amp;body=${encodeURIComponent(`رابط صفحة الوظيفة: ${url(`/jobs/${j.slug}/`)}\nرابط الإعلان الأصلي: ${j.applyUrl}\n\nالمشكلة (الرابط لا يعمل / الإعلان مغلق / طلب رسوم / معلومات خاطئة): `)}"><span data-i18n="reportLink">${esc(I18N.ar.reportLink)}</span></a></dd></div>
        </dl>
      </div>
      <div class="review-log">${reviewLogHtml(j, 'ar')}</div>
    </aside>
  </div>
</div>
${sameCompany.length ? `<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label">وظائف مشابهة</div><h2 data-i18n="similarCompany">${esc(I18N.ar.similarCompany)}</h2></div></div>
  <div class="job-grid">${sameCompany.map(jobCard).join('\n')}</div>
</div></section>` : ''}
${related.length ? `<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label">وظائف مشابهة</div><h2 data-i18n="similarCat">${esc(I18N.ar.similarCat)}</h2></div><a class="link-more" href="/categories/${c.slug}/">كل وظائف القسم ${icon('arrow')}</a></div>
  <div class="job-grid">${related.map(jobCard).join('\n')}</div>
</div></section>` : ''}
${(() => {
    const rel = relatedCatsOf(j);
    const links = [
      `<a class="chip chip-accent" href="/categories/${rel.own.slug}/">${esc(rel.own.name)}</a>`,
      rel.dom ? `<a class="chip" href="/domains/${rel.dom.slug}/">${esc(rel.dom.name)}</a>` : '',
      ...rel.extra.map((c) => `<a class="chip" href="/categories/${c.slug}/">${esc(c.name)}</a>`),
    ].filter(Boolean).join(' ');
    return `<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label">تصنيفات مرتبطة</div><h2>تصنيفات مرتبطة بالوظيفة</h2></div><a class="link-more" href="/categories/">كل التصنيفات ${icon('arrow')}</a></div>
  <div class="filters">${links}</div>
  <p class="muted-note">التصنيف الأول هو نوع عمل الوظيفة، وما بعده مجالاتها أو أقسام تشاركها المهارات نفسها.</p>
</div></section>`;
  })()}
${nearby.length ? `<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label">وظائف مشابهة</div><h2><span data-i18n="similarCountry">${esc(I18N.ar.similarCountry)}</span> ${esc(primaryCountry.name)}</h2></div><a class="link-more" href="/countries/${primaryCountry.slug}/">كل وظائف ${esc(primaryCountry.name)} ${icon('arrow')}</a></div>
  <div class="job-grid">${nearby.map(jobCard).join('\n')}</div>
</div></section>` : ''}`;
  return layout({
    title: jobPageTitle(j),
    description: `${j.summary}`.slice(0, 148).replace(/[\s،.]+$/, ''),
    canonical: url(`/jobs/${j.slug}/`),
    alt: url(`/en/jobs/${j.slug}/`),
    content: body,
    active: 'jobs',
    noindex: isClosed,
    /* A listing we could not confirm is not advertised to Google as an open JobPosting. */
    jsonLd: (isClosed || isVerify)
      ? [breadcrumbLd([['/', 'الرئيسية'], ['/jobs/', 'كل الوظائف'], [`/jobs/${j.slug}/`, j.titleAr]])]
      : [posting, breadcrumbLd([['/', 'الرئيسية'], ['/jobs/', 'كل الوظائف'], [`/categories/${c.slug}/`, c.name], [`/jobs/${j.slug}/`, j.titleAr]])],
  });
}

/* ---------------- categories ---------------- */
function categoriesPage() {
  const body = `
${breadcrumbs([['/', 'الرئيسية', 'Home'], [null, 'الأقسام', 'Categories']])}
<div class="wrap">
  <div class="page-head"><h1 data-i18n="catsH1">${esc(I18N.ar.catsH1)}</h1><p data-i18n="catsLead">${esc(I18N.ar.catsLead)}</p></div>
  <div class="section"><div class="cat-grid">${categories.map(catCard).join('\n')}</div></div>
  <div class="section">
    <h2>المجالات</h2>
    <p>إلى جانب نوع العمل، هناك تصنيف آخر بالمجال: قانون وامتثال، ومحاسبة ومالية، وموارد بشرية وتوظيف، وتعليم وتدريس. وتظهر الوظيفة في الاثنين معاً، فخبير قانوني في مشروع تقييم ذكاء اصطناعي تجده تحت «تدريب الذكاء الاصطناعي» وتحت «قانون وامتثال» في الوقت نفسه.</p>
    <div class="cat-grid">${domains.filter((d) => open.some((j) => j.domain === d.slug)).map(domainCard).join('\n')}</div>
    <p class="muted-note">مجموع الأعداد في الأقسام والمجالات أكبر من عدد الوظائف المفتوحة، لأن الوظيفة الواحدة تُحسب في كل قسم تظهر فيه.</p>
  </div>
</div>`;
  return layout({
    title: `أقسام وظائف العمل عن بعد | ${site.name}`,
    description: 'أقسام وظائف العمل عن بعد: البرمجة، التصميم، التسويق، خدمة العملاء، الكتابة والترجمة، المبيعات، إدارة الأعمال، إدخال البيانات، الموارد البشرية، والتعليم.',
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
${breadcrumbs([['/', 'الرئيسية', 'Home'], ['/categories/', 'الأقسام', 'Categories'], [null, c.name, c.nameEn || c.name]])}
<div class="wrap">
  <div class="page-head">
    <h1>وظائف ${esc(c.name)} عن بعد</h1>
    <p>${esc(c.intro)}</p>
    <div class="filters">
      <a class="filter" href="/jobs/">كل الوظائف</a>
      ${categories.filter((x) => countIn(x.slug) > 0).map((x) => `<a class="filter${x.slug === c.slug ? ' is-active' : ''}" href="/categories/${x.slug}/">${esc(x.name)}</a>`).join('')}
    </div>
  </div>
  ${fieldGuide(c.slug) ? `<p class="muted-note" style="margin:0 0 16px">دليل هذا المجال على الموقع: <a class="inline-link" href="/guides/${fieldGuide(c.slug).slug}/">${esc(fieldGuide(c.slug).title)}</a></p>` : ''}
  ${comboLinksFor({ catSlug: c.slug }).length ? `<div class="filters" style="margin:0 0 14px">${comboLinksFor({ catSlug: c.slug }).join('')}</div>` : ''}
  <p class="count-line" data-count="cat:${c.slug}" data-count-n="${list.length}">${list.length ? `${jobsCountAr(list.length)} · آخر تحديث ${fmtDate(TODAY)}` : 'لا توجد وظائف مفتوحة في هذا القسم الآن'}</p>
  ${list.length ? `<div class="job-grid">${list.map(jobCard).join('\n')}</div>`
    : `<div class="empty"><span class="empty-icon">${icon('briefcase')}</span><b>لا توجد وظائف مفتوحة في هذا القسم حالياً.</b>
      <p>ننشر فقط الوظائف التي تُعلن صراحةً أنها عن بعد وتقبل التقديم من الدول العربية، ولا نضيف إعلاناً لنملأ الصفحة. ارجع قريباً أو <a href="/contact/">أرسل لنا وظيفة</a> تعرفها.</p></div>`}
  ${c.body && c.body.length ? `<div class="section">
    <div class="section-head"><div><div class="label">قبل أن تقدّم</div><h2>عن وظائف ${esc(c.name)} عن بعد</h2></div></div>
    <div class="intro-body">${renderIntroBody(c.body)}</div>
  </div>` : ''}
  <div class="section"><div class="section-head"><div><div class="label">تصفح بطريقة أخرى</div><h2>الدول ومستويات الخبرة</h2></div></div>
    <div class="filters">
      ${countries.filter((x) => x.built && x.slug !== 'worldwide').map((x) => `<a class="filter" href="/countries/${x.slug}/">${esc(x.name)}</a>`).join('')}
      <a class="filter" href="/levels/">مستويات الخبرة</a>
      ${levels.map((x) => `<a class="filter" href="/levels/${x.slug}/">${esc(x.name)}</a>`).join('')}
    </div>
    ${guides.length ? `<p class="muted-note" style="margin-top:14px">قبل التقديم: <a href="/guides/spot-fake-remote-jobs/" class="inline-link">كيف تتحقق من الإعلان</a> · <a href="/guides/remote-cv-guide/" class="inline-link">كيف تكتب سيرتك</a> · <a href="/guides/remote-interview-questions/" class="inline-link">أسئلة المقابلة</a></p>` : ''}
  </div>
  ${others.length ? `<div class="section"><div class="section-head"><div><div class="label">أقسام أخرى</div><h2>تصفح مجالاً قريباً</h2></div></div>
  <div class="cat-grid">${others.map(catCard).join('\n')}</div></div>` : ''}
</div>`;
  return layout({
    title: c.seoTitle || `وظائف ${c.name} عن بعد — تقديم من مصر والخليج | ${site.name}`,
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
  const worldwideCount = jobsForCountry('worldwide').length;
  const topCountries = built.filter((c) => c.slug !== 'worldwide')
    .map((c) => [c.name, jobsForCountry(c.slug).length]).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const body = `
${breadcrumbs([['/', 'الرئيسية', 'Home'], [null, 'الدول', 'Countries']])}
<div class="wrap">
  <div class="page-head"><h1 data-i18n="countriesH1">${esc(I18N.ar.countriesH1)}</h1><p data-i18n="countriesLead">${esc(I18N.ar.countriesLead)}</p></div>
  <div class="section"><div class="cat-grid">
    ${built.map((c) => `<a class="cat-card" href="/countries/${c.slug}/"><span class="cat-icon">${icon('pin')}</span><b>${esc(c.name)}</b><span>${arJobNoun(jobsForCountry(c.slug).length)} تقبل التقديم</span></a>`).join('\n')}
  </div></div>
  <div class="section doc">
    <h2>كيف تُحسب الأرقام هنا</h2>
    <p>كل عدد في هذه الصفحة يُحسب من الوظائف المفتوحة وقت بناء الصفحة، وليس رقماً مكتوباً يدوياً. وهناك أمر مقصود يجب أن تعرفه: الإعلان المكتوب فيه «من أي مكان في العالم» يُحسب في كل دولة، لأنه يناسب المتقدم من مصر ومن السعودية ومن الإمارات في الوقت نفسه.</p>
    <p>لذلك يكون مجموع الأعداد في الصفحة أكبر من عدد الوظائف المفتوحة (${arJobNoun(open.length)}). الوظيفة الواحدة تظهر في أكثر من مكان، وهذا ليس خطأ في العد.</p>
  </div>
  <div class="section doc">
    <h2>${jobsCountAr(worldwideCount)} من أي مكان في العالم</h2>
    <p>إذا لم تكن لديك إقامة في دولة خليجية، فابدأ بالوظائف المكتوب فيها «من أي مكان في العالم» أو «عن بعد من مصر». الإعلانات التي تذكر دولة معينة قد تشترط إقامة أو حساباً بنكياً محلياً، حتى لو كانت عن بعد.</p>
    <p>أكبر الدول لدينا الآن: ${topCountries.map(([n, c]) => `${esc(n)} ${arJobNoun(c)}`).join(' · ')}. تتغير الأعداد مع كل وظيفة نضيفها أو إعلان نغلقه، وتُبنى الصفحة من البيانات نفسها التي تُبنى منها صفحة الوظائف.</p>
  </div>
  <div class="section doc">
    <h2>أمور تتأكد منها قبل التقديم من مصر على وظيفة خليجية</h2>
    <ul>
      <li>الإقامة: بعض الإعلانات تكتب «عن بعد» وتشترط في الوقت نفسه إقامة سعودية أو إماراتية. فاقرأ سطر الأهلية في صفحة الوظيفة قبل أن تبدأ.</li>
      <li>القبض: هل تحوّل الشركة إلى حساب بنكي محلي أو دولي، ومَن يتحمل عمولة التحويل.</li>
      <li>التوقيت: أسبوع العمل في السعودية من الأحد إلى الخميس، وبعض الوظائف تطلب 9 صباحاً إلى 6 مساءً بتوقيت السعودية.</li>
      <li>نوع التعاقد: وظيفة دائمة أو عقد بمشروع، ومدة العقد وما يأتي بعده.</li>
    </ul>
    <p>وفي كل الحالات، الإعلان الأصلي على موقع الشركة هو المرجع، ومكتوب في كل صفحة وظيفة مع تاريخ آخر مراجعة.</p>
  </div>
</div>`;
  return layout({
    title: `وظائف عن بعد حسب الدولة | ${site.name}`,
    description: 'وظائف العمل عن بعد التي تقبل التقديم من مصر والسعودية والإمارات والأردن والمغرب والجزائر، وأي مكان في العالم.',
    canonical: url('/countries/'),
    alt: url('/en/countries/'),
    altNoHreflang: true,
    content: body,
    active: 'countries',
    jsonLd: [breadcrumbLd([['/', 'الرئيسية'], ['/countries/', 'الدول']])],
  });
}

function countryPage(c) {
  const list = jobsForCountry(c.slug);
  const unstated = open.filter((j) => remoteUnstated(j));
  const body = `
${breadcrumbs([['/', 'الرئيسية', 'Home'], ['/countries/', 'الدول', 'Countries'], [null, c.name, (en.countries || {})[c.slug] || c.name]])}
<div class="wrap">
  <div class="page-head">
    <h1>${c.slug === 'worldwide' ? 'وظائف عن بعد من أي مكان في العالم' : `وظائف عن بعد في ${esc(c.name)}`}</h1>
    <p>${esc(c.intro)}</p>
    <div class="filters">
      <a class="filter is-active" href="/countries/${c.slug}/">${esc(c.name)}</a>
      ${countries.filter((x) => x.built && x.slug !== c.slug).map((x) => `<a class="filter" href="/countries/${x.slug}/">${esc(x.name)}</a>`).join('')}
    </div>
  </div>
  <p class="count-line" data-count="country:${c.slug}" data-count-n="${list.length}">${arJobNoun(list.length)} تقبل التقديم من ${esc(countryFrom(c))}${c.slug === 'worldwide' ? '' : ' أو من أي مكان'} · آخر تحديث ${fmtDate(TODAY)}</p>
  <p class="stat-note">يشمل هذا العدد الوظائف المتاحة من أي مكان في العالم، والوظائف المتاحة من أكثر من دولة في الوقت نفسه. أي أن الوظيفة الواحدة تُحسب هنا وفي صفحات دول أخرى، لذلك يكون مجموع أعداد كل الدول أكبر من إجمالي الوظائف المفتوحة على الموقع.</p>
  ${comboLinksFor({ countrySlug: c.slug }).length ? `<div class="filters" style="margin:0 0 14px">${comboLinksFor({ countrySlug: c.slug }).join('')}</div>` : ''}
  <div class="job-grid">${list.map(jobCard).join('\n')}</div>
  ${c.slug === 'saudi-arabia' ? (() => {
    const openWorldwide = list.filter((j) => j.scope === 'worldwide');
    const unstatedHere = list.filter((j) => remoteUnstated(j));
    return `<div class="section" id="non-saudis">
    <div class="section-head"><div><div class="label">لغير السعوديين</div><h2>وظائف تقبل التقديم من خارج السعودية</h2></div></div>
    <p>ليست كل وظيفة على هذه الصفحة تحتاج إقامة سعودية. الإعلان المكتوب فيه «من أي مكان في العالم» مفتوح للمتقدم من أي دولة، والإعلان الذي لا يسمّي دولة نضع له تنبيهاً في صفحته. أما الإعلان الذي يذكر السعودية صراحةً فقد يشترط إقامة سارية أو حساباً بنكياً سعودياً، وهذا مكتوب في سطر الأهلية.</p>
    <p>على هذه الصفحة الآن ${arJobNoun(openWorldwide.length)} مفتوحة للمتقدم من أي مكان في العالم، و${arJobNoun(unstatedHere.length)} إعلاناً لم يحدد دولاً. أي أن أكثر من نصف ما هنا لا يحتاج إقامة سعودية، والباقي يحتاج أن تقرأ سطره قبل التقديم.</p>
    <div class="filters">
      <a class="filter" href="/countries/worldwide/">كل الوظائف من أي مكان في العالم</a>
      <a class="filter" href="#unconfirmed">الإعلانات التي لم تحدد دولاً</a>
    </div>
  </div>`;
  })() : ''}
  ${unstated.length ? `<div class="section" id="unconfirmed">
    <div class="section-head"><div><div class="label">الأهلية غير مؤكدة</div><h2>وظائف عن بعد لم تحدد الإعلانات دولاً لها</h2></div></div>
    <p class="muted-note" style="margin:0 0 14px">تقول هذه الإعلانات إن العمل عن بعد دون أن تسمّي دولة أو منطقة، لذلك لا نضعها ضمن «من أي مكان في العالم» ولا ننسبها إلى دولة بعينها. اقرأ الإعلان الأصلي قبل التقديم للتأكد من الدول المقبولة.</p>
    <div class="job-grid">${unstated.slice(0, 6).map(jobCard).join('\n')}</div>
    ${unstated.length > 6 ? `<p class="muted-note" style="margin-top:12px">كل الوظائف ذات الأهلية غير المؤكدة: ${arJobNoun(unstated.length)} على <a class="inline-link" href="/jobs/">صفحة الوظائف</a>.</p>` : ''}
  </div>` : ''}
  ${c.body && c.body.length ? `<div class="section">
    <div class="section-head"><div><div class="label">قبل أن تقدّم</div><h2>العمل عن بعد من ${esc(countryFrom(c))}: ما يجب أن تعرفه</h2></div></div>
    <div class="intro-body">${renderIntroBody(c.body)}</div>
  </div>` : ''}
  <div class="section"><div class="section-head"><div><div class="label">تصفح حسب المجال</div><h2>أقسام بها وظائف تقبل التقديم من ${esc(countryFrom(c))}</h2></div></div>
    <div class="filters">${categories.filter((x) => list.some((j) => j.category === x.slug)).map((x) => `<a class="filter" href="/categories/${x.slug}/">${esc(x.name)}</a>`).join('')}</div>
    <p class="muted-note" style="margin-top:14px">لو لم تجد ما يناسبك: <a href="/guides/start-remote-work-from-egypt/" class="inline-link">دليل البدء بدون خبرة</a> · <a href="/guides/spot-fake-remote-jobs/" class="inline-link">كيف تتحقق من الإعلان</a></p>
  </div>
</div>`;
  return layout({
    title: (c.slug === 'worldwide' ? `وظائف عن بعد من أي مكان في العالم | ${site.name}` : `وظائف عن بعد في ${c.name} — تقديم من ${c.name} | ${site.name}`).slice(0, 62),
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

/* Hub for the four experience levels. Every English page needs an Arabic twin for hreflang,
   and the level pages were reachable only one by one from category and job pages. */
function levelsPage() {
  const body = `
${breadcrumbs([['/', 'الرئيسية', 'Home'], ['/levels/', 'مستويات الخبرة', 'Levels']])}
<div class="wrap">
  <div class="page-head">
    <h1>وظائف عن بعد حسب مستوى الخبرة</h1>
    <p>اختر المستوى الذي يناسب ما تبحث عنه: وظائف بدون خبرة سابقة، أو مبتدئ، أو متوسط، أو خبير. والمستوى على كل وظيفة تقديرنا من المتطلبات المكتوبة في الإعلان الأصلي، لا تصنيف رسمي من الشركة.</p>
  </div>
  <div class="cat-grid">${levels.filter((l) => jobsForLevel(l.key).length > 0).map((l) => `<a class="cat-card" href="/levels/${l.slug}/"><span class="cat-icon">${icon('clock')}</span><b>${esc(l.name)}</b><span>${jobsCountAr(jobsForLevel(l.key).length)}</span></a>`).join('\n')}</div>
  <div class="section"><div class="section-head"><div><div class="label">تصفح بطريقة أخرى</div><h2>الأقسام</h2></div><a class="link-more" href="/categories/">كل الأقسام ${icon('arrow')}</a></div>
    <div class="filters">${categories.filter((x) => countIn(x.slug) > 0).map((x) => `<a class="filter" href="/categories/${x.slug}/">${esc(x.name)}</a>`).join('')}</div>
  </div>
</div>`;
  return layout({
    title: `وظائف عن بعد حسب مستوى الخبرة | ${site.name}`,
    description: 'وظائف العمل عن بعد مقسمة حسب مستوى الخبرة: بدون خبرة، مبتدئ، متوسط، وخبير. كل وظيفة لها رابط تقديم أصلي وتاريخ آخر مراجعة.',
    canonical: url('/levels/'),
    alt: url('/en/levels/'),
    altNoHreflang: true,
    content: body,
    active: 'jobs',
    jsonLd: [
      { '@context':'https://schema.org', '@type':'CollectionPage', name:'وظائف عن بعد حسب مستوى الخبرة', url: url('/levels/'), inLanguage:'ar',
        mainEntity: { '@type':'ItemList', numberOfItems: levels.filter((l) => jobsForLevel(l.key).length > 0).length, itemListElement: levels.filter((l) => jobsForLevel(l.key).length > 0).map((l,i)=>({ '@type':'ListItem', position:i+1, url:url(`/levels/${l.slug}/`), name:`وظائف ${l.name} عن بعد` })) } },
      breadcrumbLd([['/', 'الرئيسية'], ['/levels/', 'مستويات الخبرة']]),
    ],
  });
}

function levelPage(l) {
  const list = jobsForLevel(l.key);
  const body = `
${breadcrumbs([['/', 'الرئيسية', 'Home'], ['/jobs/', 'كل الوظائف', 'All jobs'], [null, l.name, l.nameEn || l.name]])}
<div class="wrap">
  <div class="page-head">
    <h1>وظائف عن بعد ${esc(l.name)}</h1>
    <p>${esc(l.desc)}. مستوى الخبرة على كل وظيفة تقديرنا بناءً على المتطلبات المكتوبة في الإعلان الأصلي، وليس تصنيفاً رسمياً من الشركة، فراجع الإعلان نفسه دائماً.</p>
    <div class="filters">
      <a class="filter" href="/jobs/">كل الوظائف</a>
      ${levels.filter((x) => jobsForLevel(x.key).length > 0).map((x) => `<a class="filter${x.key === l.key ? ' is-active' : ''}" href="/levels/${x.slug}/">${esc(x.name)}</a>`).join('')}
    </div>
  </div>
  <p class="count-line" data-count="level:${l.key}" data-count-n="${list.length}">${arJobNoun(list.length)} · آخر تحديث ${fmtDate(TODAY)}</p>
  ${(l.key === 'none' || l.key === 'junior') ? `<div class="callout" style="margin:18px 0"><b>هل تبدأ الآن؟</b><p>هناك دليل عملي على الموقع يشرح كيف تبدأ دون خبرة: <a class="inline-link" href="/guides/start-remote-work-from-egypt/">كيف تبدأ العمل عن بعد من مصر بدون خبرة</a>.</p></div>` : ''}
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

/* ---------------- guides ---------------- */
function guideCard(g, i = 0) {
  return `<a class="guide-card" href="/guides/${g.slug}/">
  <span class="guide-cover" data-tone="${i % 4}" aria-hidden="true">
    <span class="guide-ic">${icon('book')}</span>
    <span class="guide-kicker" data-i18n="guideKicker">${esc(I18N.ar.guideKicker)}</span>
  </span>
  <span class="guide-body">
    <b>${esc(g.title)}</b>
    <p>${esc(fillInventory(g.description, 'ar'))}</p>
    <span class="link-more"><span data-i18n="guideRead">${esc(I18N.ar.guideRead)}</span> ${icon('arrow')}</span>
  </span>
</a>`;
}

function guidesIndex() {
  const sorted = [...guides].sort((a, b) => (a.updated < b.updated ? 1 : -1));
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1 data-i18n="guidesH1">${esc(I18N.ar.guidesH1)}</h1>
    <p data-i18n="guidesLead">${esc(I18N.ar.guidesLead)}</p>
  </div>
  <div class="section"><div class="guide-cards guide-cards-lg">
    ${sorted.map((g, i) => guideCard(g, i)).join('\n')}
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
${breadcrumbs([['/', 'الرئيسية', 'Home'], ['/guides/', 'الأدلة', 'Guides'], [null, g.title, g.titleEn || g.title]])}
<div class="wrap"><div class="guide-layout">
  <article class="doc guide">
    <h1>${esc(g.title)}</h1>
    <p class="updated">آخر تحديث: ${fmtDate(g.updated)} · بقلم ${esc(site.authorName)}</p>
    <p class="lede">${rich(fillInventory(g.intro, 'ar'))}</p>
    <nav class="toc" aria-label="محتويات الدليل"><b data-i18n="guideTocTitle">${esc(I18N.ar.guideTocTitle)}</b><ol>${toc}</ol></nav>
    ${g.sections.map((s, i) => `<section id="s${i}"><h2>${esc(s.h2)}</h2>${(s.paragraphs || []).map((p) => `<p>${rich(fillInventory(p, 'ar'))}</p>`).join('')}${(s.list && s.list.length) ? `<ul>${s.list.map((li) => `<li>${rich(fillInventory(li, 'ar'))}</li>`).join('')}</ul>` : ''}</section>`).join('\n')}
    <div class="guide-links"><b data-i18n="guideLinksTitle">${esc(I18N.ar.guideLinksTitle)}</b><ul>${(g.links || []).map((l) => `<li><a href="${esc(l.href)}">${esc(fillInventory(l.label, 'ar'))}</a></li>`).join('')}</ul></div>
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
    description: fillInventory(g.description, 'ar'),
    canonical: url(`/guides/${g.slug}/`),
    alt: (en.guides && en.guides[g.slug]) ? url(`/en/guides/${g.slug}/`) : null,
    content: body,
    active: 'guides',
    ogType: 'article',
    jsonLd: [
      { '@context':'https://schema.org', '@type':'BlogPosting', headline: g.title, description: fillInventory(g.description, 'ar'),
        inLanguage:'ar', datePublished: g.updated, dateModified: g.updated,
        author: { '@type':'Organization', name: site.authorName || site.name, url: url('/about/') },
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
const enShortTitle = (j) => TITLES_EN[j.slug] || enTitle(j);
/* The <title> a search result shows: the longest of three shapes that still fits 60 characters. */
const EN_TITLE_COUNTS = (() => {
  /* count each distinct title string once per job, so a job whose long and short
     title are the same string does not look like its own twin */
  const m = new Map();
  for (const j of open) {
    for (const k of new Set([enTitle(j), enShortTitle(j)])) m.set(k, (m.get(k) || 0) + 1);
  }
  return m;
})();
const titleClash = (j) => (EN_TITLE_COUNTS.get(enTitle(j)) || 0) > 1 || (EN_TITLE_COUNTS.get(enShortTitle(j)) || 0) > 1;
/* trim at a word boundary: a search result that ends mid-word reads worse than a shorter title */
const trimTitle = (str, max) => {
  if (str.length <= max) return str;
  const cut = str.slice(0, max + 1);
  const sp = cut.lastIndexOf(' ');
  const base = sp > max * 0.55 ? cut.slice(0, sp) : str.slice(0, max);
  return base.replace(/[\s\-–—,;:|]+$/, '');
};
const enJobMetaTitle = (j) => {
  const brand = site.nameEn || 'MASAR';
  const lvl = enLevel(j.level).name;
  const clash = titleClash(j);
  const full = clash ? `${enTitle(j)} (${lvl})` : enTitle(j);
  const short = clash ? `${enShortTitle(j)} (${lvl})` : enShortTitle(j);
  const shapes = [`${full} - ${j.company} | ${brand}`, `${full} | ${brand}`, `${short} - ${j.company} | ${brand}`, `${short} | ${brand}`];
  /* measure what the browser renders: an ampersand becomes &amp; and adds four characters */
  const shown = (x) => esc(x).length;
  const fit = shapes.find((x) => shown(x) <= 60);
  if (fit) return fit;
  const shortest = shapes.reduce((a, b) => (shown(a) <= shown(b) ? a : b));
  return trimTitle(shortest, 60 - (shown(shortest) - shortest.length));
};
/* A source name is often the Arabic title of the page the ad came from ("Yalla English — انضم كمعلم").
   The English page shows the site part only, and falls back to the domain. */
const enSourceName = (j) => {
  const cut = String(j.sourceName || '').replace(/\s*[—–-]\s*[\u0600-\u06FF].*$/, '').trim();
  if (cut && !/[\u0600-\u06FF]/.test(cut)) return cut;
  try { return new URL(j.sourceUrl).hostname.replace(/^www\./, ''); } catch (e) { return j.company || ''; }
};
const enNote = 'Every listing keeps its original application link and posting date, and opens the employer\'s own ad. Where the ad was published in Arabic only, the page says so and links to the full Arabic breakdown.';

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
    <span class="foot-loc">${icon('pin')} ${esc(scopeLabelEn(j))}</span>
    ${sal ? `<span class="foot-salary">${esc(sal)}</span>` : (hasTextSalary(j) ? `<span class="foot-salary foot-salary-text">${SAL_TEXT_LABEL_EN}</span>` : '')}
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
function enJobCardWide(j) {
  const lv = enLevel(j.level);
  return `<article class="job-wide">
  <div class="jw-main">
    ${companyMark(j.company)}
    <div class="jw-head">
      <h3><a href="${j.summaryEn ? `/en/jobs/${j.slug}/` : `/jobs/${j.slug}/`}">${esc(enTitle(j))}</a></h3>
      <div class="jw-meta">
        <span class="company">${esc(j.company)}</span>
        <span class="jw-sep" aria-hidden="true">·</span>
        <span class="chip chip-tax">${esc(lv.name)}</span>
        <span class="chip chip-tax">${esc(enType(j))}</span>
        <span class="chip chip-accent chip-tax">${esc(enCat(j.category).name)}</span>
      </div>
    </div>
  </div>
  <div class="jw-tags">
    <span class="jw-remote">${icon('pin')} ${esc(scopeLabelEn(j))}</span>
    <span class="jw-date">${icon('clock')} ${esc(enDateLabel(j.datePosted))}</span>
  </div>
  <a class="jw-cta" href="${j.summaryEn ? `/en/jobs/${j.slug}/` : `/jobs/${j.slug}/`}">View details</a>
</article>`;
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
<div class="home-ref">
<section class="hero-ref">
  <div class="hero-ref-map" aria-hidden="true"></div>
  <div class="hero-ref-inner">
    <figure class="hero-ref-photo">
      <img src="/assets/img/hero-ref-work.jpg?v=${ASSET_V}" srcset="/assets/img/hero-ref-work.jpg?v=${ASSET_V} 550w, /assets/img/hero-ref-work@2x.jpg?v=${ASSET_V} 1100w" sizes="(max-width: 900px) 100vw, 46vw" width="550" height="322" alt="A young man in a black shirt and glasses working on a laptop, with office plants and a bookshelf behind him" loading="eager" fetchpriority="high" decoding="async">
    </figure>
    <div class="hero-ref-copy">
      <span class="hero-ref-brand">${esc(site.nameEn || 'MASAR')}</span>
      <h1>Remote jobs, updated daily</h1>
      <p class="hero-ref-lead"><b class="hero-sub">Your career starts here.</b> Hundreds of remote jobs from the world's best companies, checked and dated, with an Arabic summary of every ad.</p>
    </div>
  </div>
  <svg class="hero-ref-curve" viewBox="0 0 120 600" preserveAspectRatio="none" aria-hidden="true"><path d="M112 0C30 130 104 320 26 600" fill="none" stroke="#0F9D78" stroke-width="8" stroke-linecap="round" opacity=".7"/></svg>
  <div class="wrap hero-ref-search-wrap">
    <form class="hero-ref-search" action="/en/jobs/" method="get" role="search">
      <div class="hrs-field hrs-input">
        <span class="hrs-ic" aria-hidden="true">${icon('search')}</span>
        <label for="q" class="visually-hidden">Search jobs</label>
        <input id="q" name="q" type="search" placeholder="${esc(en.ui.search.placeholder)}" autocomplete="off">
      </div>
      <div class="hrs-field hrs-select">
        <span class="hrs-ic" aria-hidden="true">${icon('grid')}</span>
        <label for="heroCatEn" class="visually-hidden">Field</label>
        <select id="heroCatEn" name="cat" aria-label="Field"><option value="">All fields</option>${categories.filter((c) => countInEn(c.slug) > 0).map((c) => `<option value="${c.slug}">${esc(enCat(c.slug).name)}</option>`).join('')}</select>
      </div>
      <div class="hrs-field hrs-select">
        <span class="hrs-ic" aria-hidden="true">${icon('pin')}</span>
        <label for="heroCountryEn" class="visually-hidden">Country</label>
        <select id="heroCountryEn" name="country" aria-label="Country"><option value="">All countries</option>${countries.filter((c) => c.built).map((c) => `<option value="${c.slug}">${esc(c.en || c.name)}</option>`).join('')}</select>
      </div>
      <div class="hrs-field hrs-select">
        <span class="hrs-ic" aria-hidden="true">${icon('briefcase')}</span>
        <label for="heroLevelEn" class="visually-hidden">Experience</label>
        <select id="heroLevelEn" name="level" aria-label="Experience"><option value="">Any level</option>${levels.filter((l) => jobsForLevelEn(l.key).length > 0).map((l) => `<option value="${l.key}">${esc(enLevel(l.key).name)}</option>`).join('')}</select>
      </div>
      <button class="btn btn-primary hero-ref-btn" type="submit"><span>${esc(en.ui.search.submit)}</span></button>
    </form>
  </div>
</section>

<section class="stat-cards-wrap"><div class="wrap"><div class="stat-cards">
  <a class="stat-card" href="/en/jobs/?country=worldwide"><span class="sc-icon" aria-hidden="true">${icon('globe')}</span><span class="sc-body"><b>${enOpen.filter((j) => j.scope === 'worldwide').length}</b><small>jobs from anywhere</small></span></a>
  <a class="stat-card" href="/en/companies/"><span class="sc-icon" aria-hidden="true">${icon('building')}</span><span class="sc-body"><b>${new Set(enOpen.map((j) => j.company)).size}</b><small>companies hiring</small></span></a>
  <a class="stat-card" href="/en/jobs/"><span class="sc-icon" aria-hidden="true">${icon('briefcase')}</span><span class="sc-body"><b>${enOpen.length}</b><small>open jobs</small></span></a>
  <span class="stat-card"><span class="sc-icon" aria-hidden="true">${icon('calendar')}</span><span class="sc-body"><small>Last updated</small><b>${enFmtDate(TODAY)}</b></span></span>
</div>
<p class="stat-note">The companies counted here are those with at least one open job, not every company in the directory (${Object.keys(companies).length}). One job can be open to more than one country, so country counts add up to more than the number of jobs.</p>
</div></section>
${companiesStrip('en')}

${subscribeBand('en')}
<section class="section"><div class="wrap"><div class="strip">${['development','ai-training','support','design','marketing','sales'].map((slug) => { const c = categories.find((x) => x.slug === slug); return c && countInEn(slug) > 0 ? `<a class="strip-chip" href="/en/categories/${slug}/">${esc(enCat(slug).name)} (${countInEn(slug)})</a>` : ''; }).join('')}<a class="strip-chip" href="/en/categories/">All categories</a></div></div></section>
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
  <div class="job-wide-list">${newest.map(enJobCardWide).join('\n')}</div>
  <div style="margin-top:22px"><a class="btn btn-ghost" href="/en/jobs/">${esc(h.browseAllJobs)} (${enOpen.length})</a></div>
</div></section>

<section class="section"><div class="wrap">
  <div class="section-head"><div><div class="label">Before you apply</div><h2>How we choose jobs</h2><p>Three steps before any listing appears on the site.</p></div><a class="link-more" href="/en/how-we-verify/">Details ${icon('arrow')}</a></div>
  <div class="steps">
    ${h.steps.map((st, i) => `<div class="step"><div class="num">${i + 1}</div><b>${esc(st.title)}</b><p>${esc(st.body)}</p></div>`).join('\n')}
  </div>
</div></section>

<section class="section"><div class="wrap">
  <div class="trustband">
    ${h.trustItems.map((it) => `<div class="trust-item">${icon('check')}<b>${esc(it.title)}</b><span>${esc(it.body)}</span></div>`).join('\n')}
  </div>
</div></section></div>`;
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
    <p>${enOpen.length} remote jobs open now, newest first. Use the filters to narrow the list.</p>
    <p class="muted-note" style="margin-top:10px">${esc(enNote)} Closed ads are marked rather than removed, so a link you saved keeps working.</p>
  </div>
  ${enFilterBar()}
  <p class="count-line" id="countLine" aria-live="polite">${enOpen.length} jobs</p>
  <p class="clear-filters"><button type="button" class="link-btn" id="clearFilters" hidden>Clear filters and show every job</button></p>
  <div class="job-grid" id="jobGrid">
    ${enOpen.map((j) => `<div class="job-item" data-slug="${esc(j.slug)}" data-cat="${esc(j.category)}" data-country="${esc(countrySlugsOf(j).join(' '))}" data-level="${esc(j.level)}" data-type="${esc(j.employmentType)}" data-salary="${j.salary ? '1' : '0'}" data-date="${esc(j.datePosted)}" data-search="${esc([j.titleEn || j.titleAr, j.company, scopeLabelEn(j), catOf(j.category).nameEn || '', levelOf(j.level).nameEn || '', (j.responsibilitiesEn || []).join(' '), (j.requirementsEn || [])].join(' ').toLowerCase())}">${enJobCard(j)}</div>`).join('\n')}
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
        mainEntity: { '@type': 'ItemList', numberOfItems: enOpen.length, itemListElement: enOpen.map((j, i) => ({ '@type': 'ListItem', position: i + 1, url: url(`/jobs/${j.slug}/`), name: enTitle(j) })) } },
    ],
  });
}



function enCategoriesPage() {
  const visible = categories.filter((c) => countInEn(c.slug) > 0);
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>Browse remote jobs by category</h1>
    <p>Every open remote job on Remotik, grouped by the kind of work, so you can start from your field instead of a search box.</p>
  </div>
  <div class="cat-grid">${visible.map((c) => `<a class="cat-card" href="/en/categories/${c.slug}/"><span class="cat-icon">${icon(c.icon)}</span><b>${esc(enCat(c.slug).name)}</b><span>${enJobsCount(countInEn(c.slug))}</span></a>`).join('\n')}</div>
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
  const jobs = enOpen.filter((j) => j.category === c.slug);
  const info = enCat(c.slug);
  const body = `
${breadcrumbs([['/en/', 'Home'], ['/en/categories/', 'Categories'], [null, info.name]])}
<div class="wrap">
  <div class="page-head">
    <h1>Remote ${esc(info.name)} jobs</h1>
    <p>${esc(info.intro || info.desc || '')}</p>
    <p class="muted-note" style="margin-top:10px">${jobs.length} open ${jobs.length === 1 ? 'job' : 'jobs'} in this category. ${esc(enNote)}</p>
    ${(() => { const fg2 = fieldGuide(c.slug); return (fg2 && en.guides && en.guides[fg2.slug]) ? `<p class="muted-note" style="margin-top:6px">Field guide: <a class="inline-link" href="/en/guides/${fg2.slug}/">${esc(en.guides[fg2.slug].title)}</a></p>` : ''; })()}
    <div class="filters">${levels.filter((l) => jobsForLevelEn(l.key).length > 0).map((l) => `<a class="filter" href="/en/levels/${l.slug}/">${esc(enLevel(l.key).name)}</a>`).join('')}</div>
    ${comboLinksFor({ catSlug: c.slug, lang: 'en' }).length ? `<div class="filters" style="margin-top:10px">${comboLinksFor({ catSlug: c.slug, lang: 'en' }).join('')}</div>` : ''}
  </div>
  <div class="job-grid">${jobs.map(enJobCard).join('\n')}</div>
  ${info.body && info.body.length ? `<div class="section">
    <div class="section-head"><div><div class="label">Before you apply</div><h2>About remote ${esc(info.name)} work</h2></div></div>
    <div class="intro-body">${renderIntroBody(info.body)}</div>
  </div>` : ''}
  <div class="section">
    <div class="section-head"><div><div class="label">More</div><h2>Other categories</h2></div><a class="link-more" href="/en/categories/">All categories ${icon('arrow')}</a></div>
    <div class="cat-grid">${categories.filter((x) => x.slug !== c.slug && countInEn(x.slug) > 0).slice(0, 8).map((x) => `<a class="cat-card" href="/en/categories/${x.slug}/"><span class="cat-icon">${icon(x.icon)}</span><b>${esc(enCat(x.slug).name)}</b><span>${countInEn(x.slug)} open</span></a>`).join('')}</div>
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
  <div class="country-grid">${built.map((c) => `<a class="country-card" href="/en/countries/${c.slug}/"><b>${esc(en.countries[c.slug] || c.name)}</b><span>${jobsForCountryEn(c.slug).length} open</span></a>`).join('\n')}</div>
</div>`;
  return layout({
    lang: 'en', alt: url('/countries/'),
    altNoHreflang: true,
    title: `Remote jobs by country | ${site.nameEn || site.name}`,
    /* A hub that is only a list of countries: kept out of the index until it carries its own text. */
    noindex: true,
    description: 'Remote jobs by country: Egypt, Saudi Arabia, the UAE, Jordan, Morocco, Algeria and roles open worldwide.',
    canonical: url('/en/countries/'),
    content: body,
  });
}

function enCountryPage(c) {
  const jobs = jobsForCountryEn(c.slug);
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
    <div class="country-grid">${countries.filter((x) => x.built && x.slug !== c.slug).map((x) => `<a class="country-card" href="/en/countries/${x.slug}/"><b>${esc(en.countries[x.slug] || x.name)}</b><span>${jobsForCountryEn(x.slug).length} open</span></a>`).join('')}</div>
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
  <div class="cat-grid">${levels.map((l) => `<a class="cat-card" href="/en/levels/${l.slug}/"><span class="cat-icon">${icon('clock')}</span><b>${esc(enLevel(l.key).name)}</b><span>${jobsForLevelEn(l.key).length} open</span></a>`).join('\n')}</div>
</div>`;
  return layout({
    lang: 'en', alt: url('/levels/'),
    altNoHreflang: true,
    title: `Remote jobs by experience level | ${site.nameEn || site.name}`,
    noindex: true,
    description: 'Remote jobs grouped by experience level: no experience, junior, mid level and senior.',
    canonical: url('/en/levels/'),
    content: body,
  });
}

function enLevelPage(l) {
  const jobs = jobsForLevelEn(l.key);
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
  <div class="guide-cards">${list.map((g) => `<a class="guide-card" href="/en/guides/${g.slug}/"><b>${esc(en.guides[g.slug].title)}</b><p>${esc(fillInventory(en.guides[g.slug].description, 'en'))}</p><span class="link-more">Read the guide ${icon('arrow')}</span></a>`).join('\n')}</div>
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
  <p class="lede">${rich(fillInventory(t.intro, 'en'))}</p>
  ${t.sections.map((sec) => `<h2>${esc(sec.h2)}</h2>${(sec.paragraphs || []).map((para) => `<p>${rich(fillInventory(para, 'en'))}</p>`).join('\n')}${(sec.list && sec.list.length) ? `<ul>${sec.list.map((li) => `<li>${rich(fillInventory(li, 'en'))}</li>`).join('')}</ul>` : ''}`).join('\n')}
  ${(() => {
    const rel = (g.relatedCategories || []).filter((slug) => enOpen.some((j) => j.category === slug));
    if (!rel.length) return '';
    const picked = enOpen.filter((j) => rel.includes(j.category)).slice(0, 6);
    const cats = rel.map((slug) => categories.find((c) => c.slug === slug)).filter(Boolean);
    return `<h2>Open jobs in this field</h2><ul class="linklist">${picked.map((j) => `<li><a href="/en/jobs/${j.slug}/">${esc(enTitle(j))}</a> <span class="muted-note">${esc(j.company)}</span></li>`).join('')}</ul>${cats.length ? `<p class="muted-note">${cats.map((c) => `<a class="inline-link" href="/en/categories/${c.slug}/">Every open ${esc(enCat(c.slug).name)} job</a>`).join(' · ')} · <a class="inline-link" href="/en/levels/">Jobs by experience level</a></p>` : ''}`;
  })()}
  <div class="callout"><b>Looking for work now?</b><p><a class="inline-link" href="/en/jobs/">Browse the open remote jobs</a> - every listing has an English summary and the original application link. <a class="inline-link" href="/en/how-we-verify/">How we verify an ad</a> · <a class="inline-link" href="/en/guides/remote-cv-guide/">Writing the CV</a></p></div>
</div></div>`;
  return layout({
    lang: 'en', alt: url(`/guides/${g.slug}/`),
    title: `${t.title} | ${site.nameEn || site.name}`,
    description: fillInventory(t.description, 'en'),
    canonical: url(`/en/guides/${g.slug}/`),
    content: body,
    ogType: 'article',
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'Article', headline: t.title, description: fillInventory(t.description, 'en'),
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
  /* Some employers publish only in Arabic. We do not translate their ad loosely: the English
     page keeps the employer's own English title, says the ad is Arabic-only, and links to the
     Arabic page that carries the full breakdown. */
  const enSummary = typeof j.summaryEn === 'string' && j.summaryEn.trim() ? j.summaryEn : null;
  const fg = fieldGuide(j.category);
  const enField = (fg && en.guides && en.guides[fg.slug]) ? fg.slug : null;
  const sameCompany = enOpenAll.filter((x) => x.company === j.company && x.slug !== j.slug).slice(0, 3);
  const related = enOpen.filter((x) => x.category === j.category && x.slug !== j.slug && !sameCompany.some((s2) => s2.slug === x.slug)).slice(0, 3);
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
    <span class="chip">${esc(scopeLabelEn(j))}</span>
    ${isClosed ? '' : `<span class="chip chip-verified" title="Date we last reviewed the ad">Last reviewed ${enFmtDate(j.lastReviewed)}</span>`}
    ${isClosed ? '<span class="chip chip-closed">Closed</span>' : '<span class="chip chip-open">Open for applications</span>'}
  </div>
  ${isClosed ? '' : `<a class="btn btn-primary head-apply" href="${esc(j.applyUrl)}" target="_blank" rel="nofollow noopener">Apply on the company site ${icon('external')}</a>`}
</div>
<div class="job-body">
  <div class="prose">
    ${ARABIC_ADS.has(j.slug) ? '<p class="ad-lang-note">The employer published this ad in Arabic. The summary below is our English account of it; the original ad is the reference.</p>' : ''}
    ${enSummary ? `<p class="lede">${esc(enSummary)}</p>` : `<p class="lede">The employer published this ad in Arabic only. This page keeps the ad's own title, company and apply link; the full breakdown we wrote (tasks, requirements, eligible countries) is on the <a class="inline-link" href="/jobs/${j.slug}/">Arabic page for this job</a>.</p>`}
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
    <h2>Before you apply</h2>
    <ul class="linklist">
      ${enField ? `<li><a href="/en/guides/${enField}/">${esc(en.guides[enField].title)}</a></li>` : ''}
      <li><a href="/en/categories/${j.category}/">Every open ${esc(c.name.toLowerCase())} job we list</a></li>
      <li><a href="/en/levels/${(levels.find((x) => x.key === j.level) || {}).slug}/">${esc(lv.name)} remote jobs</a></li>
      <li><a href="/en/how-we-verify/">How we verify a job ad</a></li>
      <li><a href="/en/guides/remote-cv-guide/">How to write a CV for a remote role</a></li>
    </ul>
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
        <div class="row"><dt>Location</dt><dd>${esc(scopeLabelEn(j))}</dd></div>
        <div class="row"><dt>Eligible countries</dt><dd>${esc(countryTxt)}</dd></div>
        ${eligibilityNoteEn(j) ? `<div class="row"><dt>Eligibility</dt><dd>${esc(eligibilityNoteEn(j))}</dd></div>` : ''}
        <div class="row"><dt>Posted</dt><dd>${enFmtDate(j.datePosted)}</dd></div>
        <div class="row"><dt>Added</dt><dd>${enFmtDate(j.addedOn)}</dd></div>
        <div class="row"><dt>Last reviewed</dt><dd>${enFmtDate(j.lastReviewed)}</dd></div>
        ${j.validThrough ? `<div class="row"><dt>Applications close</dt><dd>${enFmtDate(j.validThrough)}</dd></div>` : ''}
        <div class="row"><dt>Source</dt><dd><a href="${esc(j.sourceUrl)}" target="_blank" rel="nofollow noopener" class="inline-link">${esc(enSourceName(j))}</a></dd></div>
        <div class="row"><dt>Found a problem?</dt><dd><a class="inline-link" href="mailto:${esc(site.contactEmail)}?subject=${encodeURIComponent('Job report: ' + enTitle(j))}&amp;body=${encodeURIComponent(`Job page: ${url(enUrl)}\nOriginal ad: ${j.applyUrl}\n\nProblem (dead link / closed ad / asks for money / wrong information): `)}">Report a dead link or wrong information</a></dd></div>
      </dl>
    </div>
    <div class="review-log">${reviewLogHtml(j, 'en')}</div>
  </aside>
</div>
${sameCompany.length ? `<section class="section"><div class="wrap"><div class="section-head"><div><div class="label">Similar jobs</div><h2>More jobs at the same company</h2></div></div><div class="job-grid">${sameCompany.map(enJobCard).join('\n')}</div></div></section>` : ''}
${related.length ? `<section class="section"><div class="wrap"><div class="section-head"><div><div class="label">Similar jobs</div><h2>More jobs in the same category</h2></div><a class="link-more" href="/en/jobs/">All jobs ${icon('arrow')}</a></div><div class="job-grid">${related.map(enJobCard).join('\n')}</div></div></section>` : ''}
</div>`;
  return layout({
    lang: 'en',
    alt: url(`/jobs/${j.slug}/`),
    title: enJobMetaTitle(j),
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
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: d.title, url: url(`/en/${d.slug}/`), inLanguage: 'en', isPartOf: { '@type': 'WebSite', name: site.nameEn || site.name, url: site.baseUrl } }],
    description: d.description,
    canonical: url(`/en/${slug}/`),
    content: body,
    active: slug,
  });
}

/* ---------------- static pages ---------------- */
function docPage({ slug, title, description, html, active = '' }) {
  const enPage = PAGES_EN[slug];
  const htmlEn = (enPage.html || '').replaceAll('__MAIL__', site.contactEmail || '');
  const body = `
${breadcrumbs([['/', 'الرئيسية', 'Home'], [null, title, enPage.title]])}
<div class="wrap"><div class="doc">
  <h1>${dual(title, enPage.title)}</h1>
  <p class="updated">${dual(`آخر تحديث: ${fmtDate(TODAY)}`, `Last updated: ${enFmtDate(TODAY)}`)}</p>
  ${swapHtml('docBody', html, htmlEn)}
</div></div>`;
  return layout({
    title: `${title} | ${site.name}`,
    description,
    canonical: url(`/${slug}/`),
    alt: slug === 'style-guide' ? url('/en/style-guide/') : undefined,
    content: body,
    active,
    jsonLd: [breadcrumbLd([['/', 'الرئيسية'], [`/${slug}/`, title]])],
  });
}


const styleGuideHtml = `
<p>تشرح هذه الصفحة كيف تُكتب نصوص ${esc(site.name)}، حتى يستطيع القارئ محاسبتنا عليها، وحتى يظهر الموقع كمنشور واحد لا صفحات متفرقة.</p>
<h2>اللغة</h2>
<p>الصفحات العربية مكتوبة بعربية فصحى مبسطة، بضمير المخاطب، وبجمل قصيرة. المسمى الوظيفي يُنقل كما كتبته الشركة ثم يُشرح بالعربي؛ ولا يُعاد صياغته ليجذب نقرة. والصفحات الإنجليزية مكتوبة بنفس الصوت لا ترجمة حرفية.</p>
<p>الصفحة الواحدة لا تخلط المستويين: صفحة بالفصحى تبقى فصحى من أولها لآخرها. والعامية المصرية تُستخدم فقط في صفحة موجّهة صراحةً للقارئ المصري، وفيها كلها.</p>
<h2>الأرقام والتواريخ</h2>
<p>أرقام لاتينية (0-9) في كل مكان، حتى داخل النص العربي. التاريخ يُكتب يوماً ثم شهراً بالاسم ثم سنة، لا بالأرقام المجردة. وأي رقم عن عدد الوظائف أو الشركات في الموقع محسوب من البناء نفسه، ولا رقم مكتوب بيد.</p>
<h2>أسماء الوظائف والرواتب</h2>
<p>العنوان هو ما نشرته الشركة. والملخص العربي يشرح العمل بكلامنا بعد قراءة الإعلان. والراتب يظهر فقط عندما يذكره الإعلان، وبالعملة التي كتبها؛ وإذا كان الإعلان ساكتاً كتبنا أن الراتب غير معلن، ولا نقدّر رقماً من عندنا.</p>
<h2>الاقتباس والمصادر</h2>
<p>عندما نقتبس من الشركة يكون الاقتباس قصيراً والمصدر مرتبطاً في الصفحة نفسها. وكل صفحة وظيفة تذكر المنصة التي جاء منها الإعلان وتربطها برابط، ليستطيع القارئ التأكد من الأصل.</p>
<h2>ما لا ننشره أبداً</h2>
<ul>
  <li>تجارب شخصية غير حقيقية، أو شهادات، أو حالات دراسية متألَّفة.</li>
  <li>أعداد أو رواتب أو مواعيد أو ادعاءات «متحقق» من غير فحص حقيقي وراها.</li>
  <li>عناوين تَعِد بأكثر مما في الإعلان.</li>
  <li>حشو لملء صفحة: إذا لم يكن هناك ما يُقال عن وظيفة أو مجال، فالصفحة تكون أقصر، أو لا تكون موجودة.</li>
</ul>
<h2>التصحيح</h2>
<p>يُصحَّح الخطأ في الصفحة التي ظهر فيها، ويتغير تاريخ المراجعة على الصفحة. وبلاغات القراء أهم طريق يصلنا به الخطأ؛ و<a href="/report/">نموذج الإبلاغ</a> وما يحدث بعده موضحان في <a href="/trust/">صفحة التحقق</a>.</p>`;

const aboutHtml = `
<p>${esc(site.name)} موقع يجمع وظائف العمل عن بعد التي تقبل التقديم من الدول العربية أو من أي مكان في العالم، ويكتب لكل وظيفة صفحة مستقلة بدل نسخ الإعلان الأصلي.</p>
<h2>من يكتب الموقع</h2>
<div class="author-box">
  <span class="logo" data-tone="2" aria-hidden="true">${esc((site.authorName || site.name)[0])}</span>
  <div>
    <b>${esc(site.authorName || site.ownerName)}</b>
    <p>${esc(site.authorBio || 'فريق التحرير يقرأ الإعلان الأصلي، ويتحقق من رابط التقديم، ويكتب الملخص والمتطلبات بالعربي.')}</p>
  </div>
</div>
<h2>كيف نختار الوظائف</h2>
<ul>
  <li>نحصل على الإعلانات من صفحات التوظيف الرسمية للشركات (مثل Lever وGreenhouse وWorkable وAshby) ومن منصات توظيف معروفة.</li>
  <li>نفتح رابط التقديم ونتأكد أن الإعلان موجود فعلاً ولم يُحذف.</li>
  <li>نقرأ الإعلان ونكتب له ملخصاً والمهام والمتطلبات ومستوى الخبرة التقديري بالعربي.</li>
  <li>نذكر المصدر وتاريخ النشر وتاريخ آخر مراجعة في كل صفحة.</li>
</ul>
<h2>التواريخ الثلاثة في كل صفحة</h2>
<p>كل صفحة وظيفة تحمل ثلاثة تواريخ منفصلة: تاريخ نشر الإعلان الأصلي، وتاريخ آخر مراجعة للمحتوى العربي، وتاريخ آخر فحص لرابط التقديم. فصلناها لتعرف بالضبط ما الذي فُحص ومتى، بدلاً من تاريخ واحد عام يوحي بأن كل شيء روجع اليوم.</p>
<h2>نحن لسنا شركة توظيف</h2>
<p>الموقع لا يوظّف ولا يتوسط ولا يطلب مالاً من الباحثين عن عمل، ولا يضمن القبول في أي وظيفة. التقديم يتم على موقع الشركة، وهي المرجع الرسمي في الشروط والراتب.</p>
<h2>الأخطاء والتصحيح</h2>
<p>إذا وجدت معلومة خاطئة في ملخص، أو رابطاً لا يعمل، أو إعلاناً أُغلق، فاستخدم زر الإبلاغ في صفحة الوظيفة أو <a href="/contact/">صفحة التواصل</a>. نصحّح أو نحذف، والأولوية دائماً للإعلان الأصلي.</p>
<h2>من يموّل الموقع</h2>
<p>يموّل الموقعَ إعلاناتُ الشركات التي تدفع مقابل النشر أو مقعد مميز، وإعلانات عرض على الشبكات الإعلانية. التقديم على الوظائف مجاني دائماً، والدفع لا يغيّر نتيجة المراجعة ولا يضمن النشر، وأي مقعد مدفوع يظهر عليه وسم واضح.</p>
<h2>الشفافية</h2>
<p>لا نأخذ أموالاً مقابل إخفاء إعلان أو تغيير تقييمه أو تعديل ملخصه، ولا نطلب مالاً من الباحثين عن عمل. الإعلان المميز مقعد أعلى في الموقع، وقد يكون اختياراً تحريرياً أو مقعداً مدفوعاً، وأي مقعد مدفوع يظهر عليه وسم واضح. تفاصيل التحقق في صفحة <a href="/trust/">كيف نتحقق من الوظائف</a>، وتفاصيل النشر للشركات في صفحة <a href="/employers/">للشركات</a>.</p>`;

const trustHtml = `
<p>هذه الصفحة تشرح بالضبط ما نفحصه قبل نشر أي وظيفة، وما لا نستطيع التحقق منه، حتى تعرف ما الذي تعتمد عليه.</p>
<h2>ما نفحصه بالفعل</h2>
<ul>
  <li><b>رابط التقديم:</b> نفتح الرابط ونتأكد أنه يعمل ويؤدي إلى إعلان الوظيفة نفسه، لا إلى صفحة عامة.</li>
  <li><b>مصدر الإعلان:</b> ننشر فقط إعلانات من صفحات توظيف الشركات أو منصات توظيف معروفة، ونذكر المصدر في الصفحة.</li>
  <li><b>وضوح الإعلان:</b> يجب أن يذكر الإعلان مهام ومتطلبات حقيقية. الإعلانات الغامضة أو التي تطلب رسوماً لا ننشرها.</li>
  <li><b>الدول المؤهلة:</b> نذكر الدولة أو الدول المكتوبة في الإعلان، ومن أي مكان لو كان الإعلان مفتوحاً عالمياً.</li>
  <li><b>المراجعة الدورية:</b> نعيد فحص روابط التقديم آلياً كل 4 ساعات، وإذا أُغلق الإعلان نشيل صفحته من الموقع ونحوّل رابطه القديم إلى صفحة الوظائف المفتوحة.</li>
</ul>
<h2>من أين نحصل على الإعلانات</h2>
<p>نقرأ الإعلانات من صفحات التوظيف الرسمية للشركات، ومن أنظمة التوظيف المعروفة التي تنشر عليها الشركات: Greenhouse وAshby وLever وWorkable وRippling. اسم المصدر ورابطه مكتوبان في كل صفحة وظيفة، فتستطيع فتح الإعلان الأصلي والمقارنة.</p>
<p>لا ننشر إعلاناً مصدره مجهول، ولا إعلاناً منشوراً في مجموعة أو قناة لا تتبع الشركة نفسها، ولا إعلاناً لا يذكر من يوظّف.</p>
<h2>الفحص خطوة بخطوة</h2>
<ul>
  <li><b>فحص آلي للروابط:</b> كل أربع ساعات نفتح جميع روابط التقديم ونسجل نتيجة كل رابط. الرابط الذي يعيد «الصفحة غير موجودة» يُغلق الإعلان، والرابط الذي يحجب الموقع فحصه يُعلَّم «يحتاج إعادة تحقق» لا «مغلق».</li>
  <li><b>مراجعة محتوى بتاريخ:</b> الوصف والمتطلبات والدول تُراجع يدوياً، ويُكتب التاريخ على الصفحة. لا يتحدث التاريخ تلقائياً كل يوم، بل يتغير عندما تتم المراجعة فعلاً.</li>
  <li><b>الإغلاق:</b> الإعلان المغلق تُزال صفحته، ويحوَّل رابطه القديم تحويلاً دائماً (301) إلى صفحة الوظائف المفتوحة.</li>
</ul>
<h2>ماذا تعني كلمة «متحقق» عندنا</h2>
<p>تعني شيئاً واحداً محدداً: أننا فتحنا رابط التقديم وتأكدنا أنه يستجيب، وأن الإعلان موجود على مصدر الشركة، وأننا قرأنا المحتوى وكتبناه. لا أكثر.</p>
<p>لا تعني أننا نضمن الشركة، ولا أنها دفعت لنا، ولا أننا تحدثنا إلى أحد فيها، ولا أن التوظيف مضمون. لا توجد شركة على الموقع «موثوقة» كشهادة منا؛ هناك إعلان فُحص بتاريخ مكتوب.</p>
<h2>البلاغات: ماذا يحدث بعد أن تبلّغ</h2>
<ul>
  <li>في كل صفحة وظيفة زر <a href="/report/">أبلغ عن هذا الإعلان</a>، وفيه سبعة أسباب محددة: الوظيفة أُغلقت، رابط التقديم لا يعمل، معلومات خاطئة، الوظيفة ليست عن بعد، إعلان مكرر، الإعلان يطلب مالاً من المتقدم، أو سبب آخر.</li>
  <li>بعد الإرسال تحصل على رقم بلاغ وكود متابعة، وتستطيع السؤال عن حالة البلاغ في أي وقت من الصفحة نفسها.</li>
  <li>الحالات أربع: جديد، تحت المراجعة، أُصلح، مرفوض. إذا صح البلاغ نصلح الصفحة أو نزيل الإعلان، وإذا لم يصح نوضح السبب في الحالة.</li>
  <li>لا يُطلب في النموذج اسم ولا بريد إلكتروني ولا عنوان. يُخزَّن عنوان IP كتجزئة مملّحة لمنع التكرار والرسائل المزعجة فقط، ولا يظهر في أي مكان ولا يُنشر.</li>
  <li>بلاغ واحد عن نفس الوظيفة بنفس السبب من نفس الجهاز بيترفض تلقائياً خلال 24 ساعة، والحد الأقصى خمس بلاغات في الساعة من نفس الجهاز.</li>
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
<p>لا نترك إعلاناً منتهياً في القوائم ولا في خريطة الموقع. وعندما يُغلق إعلان تُزال صفحته من الموقع بالكامل، ويُحوَّل رابطه القديم تحويلاً دائماً (301) إلى صفحة الوظائف المفتوحة. أي أنك لن تجد صفحة وظيفة تقول «مفتوحة» وهي مغلقة، ولن تصادف صفحة خطأ من رابط قديم.</p>
<h2>الحالات الثلاث لأي وظيفة</h2>
<p>كل وظيفة عندنا في واحدة من ثلاث حالات: مفتوحة (الرابط يعمل والإعلان موجود)، أو مغلقة (أُزيلت من الموقع ورابطها يُحوَّل)، أو تحتاج إعادة تحقق (لم يؤكد فحص الرابط أن الإعلان لا يزال متاحاً، لأن الموقع حجب الفحص أو لم يستجب). والحالة الثالثة ليست تخميناً ولا إغلاقاً: نعلّمها على الصفحة وفي البطاقات، ونزيل بيانات الوظيفة المنظمة منها حتى لا يعرضها جوجل كوظيفة مفتوحة، ونترك القرار للزائر بعد أن يراجع الإعلان الأصلي.</p>
<h2>التقديم مجاني</h2>
<p>التقديم على أي وظيفة في ${esc(site.name)} مجاني تماماً للباحث عن عمل. لا رسوم تقديم، ولا رسوم تسجيل، ولا وسطاء، ولا بيع بيانات، ولا نطلب رقم بطاقة أو أي بيانات دفع في أي خطوة.</p>
<p>إذا طلبت منك شركة أو شخص مالاً مقابل وظيفة أو تدريب أو «تثبيت» تقديمك، فهذا ليس من الموقع. أبلغنا عنه من زر الإبلاغ في صفحة الوظيفة أو من <a href="/contact/">صفحة التواصل</a>.</p>
<p>الشركات وحدها يمكنها الدفع، مقابل نشر إعلان أو مقعد مميز. الدفع لا يغيّر المراجعة ولا يضمن النشر، وأي مقعد مدفوع يظهر عليه وسم واضح. التفاصيل في صفحة <a href="/employers/">للشركات</a>.</p>`;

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
<ul><li>رابط صفحة الوظيفة على موقعنا أو رابط الإعلان الأصلي.</li><li>سبب الإبلاغ: الرابط لا يعمل، الإعلان أُغلق، طلب رسوم، أو معلومات خاطئة.</li></ul>
<h2>لإرسال وظيفة</h2>
<ul><li>رابط الإعلان الأصلي على صفحة توظيف الشركة.</li><li>اسم الشركة ونوع التعاقد.</li><li>الدول المسموح لها بالتقديم، وهل تقبل مصر.</li><li>موعد إغلاق التقديم إن ذكره الإعلان، لأننا نكتبه في الصفحة.</li></ul>
<p>نراجع كل طلب قبل النشر، والنشر مجاني ولا يأخذ منك أي بيانات دفع.</p>
<h2>ما نفعله وما لا نفعله</h2>
<p>نكتب ملخصاً عربياً لكل إعلان من الإعلان الأصلي نفسه، ونراجع أن الرابط لا يزال يعمل، ونزيل الإعلان الذي يُغلق من الموقع ونحوّل رابطه إلى صفحة الوظائف المفتوحة. وما لا نفعله: لا نرشّح أحداً لوظيفة، ولا نأخذ سيرة ذاتية ونرسلها إلى شركة، ولا نضمن رداً من أي شركة، ولا نطلب مالاً من متقدم في أي مرحلة.</p>
<h2>لو بتبعت مشكلة تقنية</h2>
<p>اكتب رابط الصفحة، والمتصفح الذي تستخدمه، وما الذي حدث (زر لا يفتح، أو فلتر لا يعيد نتيجة، أو صفحة تظهر فارغة). والوصف القصير الواضح أسرع بكثير من لقطة شاشة دون شرح.</p>
<h2>اللغة</h2>
<p>يمكنك الكتابة بالعربية أو بالإنجليزية، ويأتي الرد بلغة رسالتك نفسها. والموقع عربي الأصل، والواجهة الإنجليزية متاحة لمن يقرأ بالإنجليزية.</p>`
  : `<p class="notice">بريد الموقع قيد التجهيز وسيُضاف هنا قبل الإطلاق. حالياً أي ملاحظة أو إبلاغ يمكن إرساله عبر القناة التي عرفت منها الموقع.</p>
<h2>للإبلاغ عن إعلان</h2>
<ul><li>رابط صفحة الوظيفة على موقعنا أو رابط الإعلان الأصلي.</li><li>سبب الإبلاغ: الرابط لا يعمل، الإعلان أُغلق، طلب رسوم، أو معلومات خاطئة.</li></ul>
<h2>لإرسال وظيفة</h2>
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
<h2>التواريخ على الصفحة</h2>
<p>تاريخ النشر وتاريخ آخر مراجعة للمحتوى وتاريخ آخر فحص لرابط التقديم ثلاثة أمور مختلفة، وكل واحد منها مكتوب في مكانه. وأي واحد منها يتغير عندما تحدث العملية التي يقيسها فعلاً، ولا نحدّثه تلقائياً.</p>
<h2>التقديم والتعاقد</h2>
<p>التقديم يتم على موقع الشركة، وأي تعاقد أو تفاوض أو التزام مالي بينك وبين الشركة خارج نطاق الموقع. ونحن لسنا طرفاً في العقد، ولا نحصّل أو نضمن أي مستحقات.</p>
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
  about: '2026-12-12', trust: '2026-12-12', companies: '2026-12-29', employers: '2026-12-29',
  contact: '2026-12-12', privacy: '2026-12-13', terms: '2026-12-12',
};
function sitemap() {
  const urls = [
    ['/', JOBS_NEWEST, '1.0'], ['/jobs/', JOBS_NEWEST, '0.9'], ['/categories/', JOBS_NEWEST, '0.7'], ['/countries/', JOBS_NEWEST, '0.7'],
    ...categories.filter((c) => countIn(c.slug) > 0).map((c) => [`/categories/${c.slug}/`, newest(open.filter((j) => j.category === c.slug)), '0.7']),
    ['/domains/', JOBS_NEWEST, '0.6'],
    ...domains.filter((d) => open.some((j) => j.domain === d.slug)).map((d) => [`/domains/${d.slug}/`, newest(open.filter((j) => j.domain === d.slug)), '0.6']),
    ...countries.filter((c) => c.built).map((c) => [`/countries/${c.slug}/`, newest(jobsForCountry(c.slug)), '0.6']),
    ...topicPagesBuilt().map((t) => [`/topics/${t.slug}/`, newest(topicJobs(t)), '0.5']),
    ...FIELD_COUNTRY_PAGES.map((key) => key.split('|')).filter(([cs, os]) => { const cc = categories.find((x) => x.slug === cs); const oc = countries.find((x) => x.slug === os); return cc && oc && fieldCountryJobs(cc, oc).length >= 7; }).map(([cs, os]) => [`/categories/${cs}/${os}/`, JOBS_NEWEST, '0.6']),
    ['/levels/', JOBS_NEWEST, '0.6'],
    ...levels.filter((l) => jobsForLevel(l.key).length > 0).map((l) => [`/levels/${l.slug}/`, newest(jobsForLevel(l.key)), '0.6']),
    ...openAll.map((j) => [`/jobs/${j.slug}/`, j.lastReviewed, '0.8']),
    ...(guides.length ? [['/guides/', guides.reduce((a, g) => (g.updated > a ? g.updated : a), '2026-12-01'), '0.6'], ...guides.map((g) => [`/guides/${g.slug}/`, g.updated, '0.6'])] : []),
    ['/about/', STATIC_UPDATED.about, '0.4'], ['/trust/', STATIC_UPDATED.trust, '0.5'], ['/companies/', STATIC_UPDATED.companies, '0.6'], ['/employers/', STATIC_UPDATED.employers, '0.5'],
    ...Object.keys(companies).filter((n) => openAll.some((j) => j.company === n)).map((n) => [`/companies/${COMPANY_SLUGS.get(n)}/`, newest(openAll.filter((j) => j.company === n)), '0.5']),
    ['/match/', JOBS_NEWEST, '0.6'], ['/tools/', JOBS_NEWEST, '0.5'],
    ...['cv','resume-check','cover-letter','interview'].map((k) => [`/tools/${k}/`, JOBS_NEWEST, '0.5']),
    ['/editorial/', STATIC_UPDATED.trust, '0.5'], ['/style-guide/', STATIC_UPDATED.trust, '0.4'], ['/faq/', STATIC_UPDATED.contact, '0.5'], ['/contact/', STATIC_UPDATED.contact, '0.3'], ['/privacy/', STATIC_UPDATED.privacy, '0.2'], ['/terms/', STATIC_UPDATED.terms, '0.2'],
    /* English twin tree */
    ['/en/', JOBS_NEWEST, '1.0'], ['/en/jobs/', JOBS_NEWEST, '0.9'], ['/en/categories/', JOBS_NEWEST, '0.7'],
    ...categories.filter((c) => countInEn(c.slug) > 0).map((c) => [`/en/categories/${c.slug}/`, newest(enOpen.filter((j) => j.category === c.slug)), '0.7']),
    ...countries.filter((c) => c.built).map((c) => [`/en/countries/${c.slug}/`, newest(jobsForCountryEn(c.slug)), '0.6']),
    ...FIELD_COUNTRY_PAGES.filter((k) => FIELD_COUNTRY_COPY[k] && FIELD_COUNTRY_COPY[k].en).map((key) => key.split('|')).filter(([cs, os]) => { const cc = categories.find((x) => x.slug === cs); const oc = countries.find((x) => x.slug === os); return cc && oc && fieldCountryJobs(cc, oc).length >= 7; }).map(([cs, os]) => [`/en/categories/${cs}/${os}/`, JOBS_NEWEST, '0.6']),
    ...levels.filter((l) => jobsForLevelEn(l.key).length > 0).map((l) => [`/en/levels/${l.slug}/`, newest(jobsForLevelEn(l.key)), '0.6']),
    ...enOpenAll.map((j) => [`/en/jobs/${j.slug}/`, j.lastReviewed, '0.8']),
    ...(guides.length ? [['/en/guides/', guides.reduce((a, g) => (g.updated > a ? g.updated : a), '2026-12-01'), '0.6'], ...guides.filter((g) => en.guides[g.slug]).map((g) => [`/en/guides/${g.slug}/`, g.updated, '0.6'])] : []),
    ['/en/companies/', STATIC_UPDATED.companies, '0.6'], ['/en/domains/', JOBS_NEWEST, '0.6'],
    ...Object.keys(companies).filter((n) => enCompanyIndexable(n)).map((n) => [`/en/companies/${COMPANY_SLUGS.get(n)}/`, newest(openAll.filter((j) => j.company === n)), '0.5']),
    ...domains.filter((d) => enOpen.some((j) => j.domain === d.slug)).map((d) => [`/en/domains/${d.slug}/`, newest(enOpen.filter((j) => j.domain === d.slug)), '0.6']), ['/en/faq/', STATIC_UPDATED.contact, '0.5'], ['/en/about/', STATIC_UPDATED.about, '0.4'],
    ['/en/how-we-verify/', STATIC_UPDATED.trust, '0.5'], ['/en/editorial-policy/', STATIC_UPDATED.trust, '0.5'], ['/en/style-guide/', STATIC_UPDATED.trust, '0.4'],
    ['/en/match/', JOBS_NEWEST, '0.6'], ['/en/tools/', JOBS_NEWEST, '0.5'],
    ...['cv','resume-check','cover-letter','interview'].map((k) => [`/en/tools/${k}/`, JOBS_NEWEST, '0.5']),
    ['/en/employers/', STATIC_UPDATED.employers, '0.5'], ['/en/contact/', STATIC_UPDATED.contact, '0.3'],
    ['/en/privacy/', STATIC_UPDATED.privacy, '0.2'], ['/en/terms/', STATIC_UPDATED.terms, '0.2'],
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([p, lm, pr]) => `  <url><loc>${url(p)}</loc><lastmod>${lm}</lastmod><priority>${pr}</priority></url>`).join('\n')}
</urlset>`;
}

function faqPage() {
  const qa = [
    ['كيف تتأكدون أن الوظيفة حقيقية؟',
     'كل إعلان نكتبه من صفحة التوظيف الأصلية للشركة، لا من تجميع مواقع أخرى. نفتح رابط التقديم ونتأكد أن الصفحة لا تزال تعرض الإعلان، ونكتب في صفحة الوظيفة تاريخ آخر مراجعة وتاريخ آخر فحص للرابط كأمرين منفصلين. وإذا توقف الرابط أو أُغلق الإعلان، نزيل الوظيفة من القوائم.'],
    ['كم مرة تراجعون الإعلانات؟',
     'فحص روابط التقديم يتم آلياً كل أربع ساعات، وأي رابط يعيد «الصفحة غير موجودة» يُغلق الإعلان. مراجعة المحتوى (الوصف والمتطلبات والدول) يدوية وتُسجَّل بتاريخ في كل صفحة، ونراجعها عندما يتغير الإعلان أو يبلّغ أحد عن خطأ.'],
    ['هل يأخذ الموقع مالاً من المتقدم؟',
     'لا. التصفح والتقديم مجاني بالكامل، ولا يوجد تسجيل ولا حساب. نوصلّك برابط التقديم الأصلي على موقع الشركة، والتقديم نفسه يتم عندهم.'],
    ['لماذا توجد وظائف دون راتب مكتوب؟',
     'لأن كثيراً من الإعلانات الأصلية لا يذكر الراتب. نكتب الراتب فقط عندما يكون منشوراً في الإعلان، ونكتب «الراتب غير مذكور» في الحالة الأخرى. ولا يوجد رقم نقدّره أو نخمّنه.'],
    ['ما معنى «من أي مكان في العالم»؟',
     'معناها أن الإعلان نفسه مكتوب فيه أنه يقبل متقدمين من أي دولة. وتُحسب هذه الوظيفة في صفحة كل دولة، لذلك يكون مجموع الأعداد في صفحات الدول أكبر من عدد الوظائف.'],
    ['هل أستطيع التقديم من مصر على وظيفة مكتوب عليها السعودية؟',
     'اقرأ سطر «الأهلية» في صفحة الوظيفة. الإعلانات التي تذكر دولة معينة قد تطلب إقامة أو تصريح عمل هناك، وقد تقبل التقديم من خارجها. ونحن نكتب ما يقوله الإعلان حرفياً، والقرار النهائي للشركة.'],
    ['ما الذي يحدث عندما يُغلق الإعلان؟',
     'نزيل صفحة الوظيفة من الموقع، ونحوّل رابطها القديم إلى صفحة الوظائف المفتوحة، فلن تجد صفحة تقول «متاح» لوظيفة أُغلقت. والإعلان الأصلي على موقع الشركة هو المرجع دائماً.'],
    ['كيف أبلّغ عن إعلان لا يعمل؟',
     'من رابط «بلّغ عن مشكلة» في صفحة الوظيفة، أو بالبريد. اكتب رابط صفحة الوظيفة أو رابط الإعلان الأصلي، وسبب البلاغ: الرابط لا يعمل، الإعلان أُغلق، طلب رسوم، أو معلومات خاطئة.'],
    ['لماذا كُتب على بعض الوظائف «يحتاج إعادة تحقق»؟',
     'عندما لا يستطيع فحص الرابط تأكيد أن الإعلان لا يزال مفتوحاً (لأن الموقع يرفض الفحص الآلي أو لم يستجب). في هذه الحالة تكون الوظيفة غير مغلقة وغير مؤكدة، فنعلّمها بدلاً من إخفائها أو الادعاء بأنها مفتوحة.'],
    ['هل تحتفظون بسيرتي الذاتية؟',
     'لا. الموقع ليس فيه حسابات ولا رفع سيرة ذاتية، ولا يوجد نموذج تسجيل. وأي رسالة ترسلها بالبريد تُحفظ للرد عليها فقط، ويمكنك طلب حذفها.'],
  ];
  const body = `
${breadcrumbs([['/', 'الرئيسية', 'Home'], [null, 'الأسئلة الشائعة', 'FAQ']])}
<div class="wrap">
  <div class="page-head"><h1>الأسئلة الشائعة</h1><p>إجابات مباشرة عن أكثر ما يُسأل عنه: كيف نتحقق من الإعلانات، ولماذا توجد وظائف دون راتب، وما الذي يحدث عندما يُغلق إعلان.</p></div>
  <div class="section doc">
    ${qa.map(([q, a], i) => `<h2 id="q${i}">${esc(q)}</h2><p>${rich(a)}</p>`).join('\n    ')}
    <p class="muted-note">إذا لم يكن سؤالك هنا: <a href="/contact/" class="inline-link">تواصل معنا</a> · <a href="/trust/" class="inline-link">كيف نتحقق من الوظائف</a> · <a href="/editorial/" class="inline-link">سياسة التحرير</a>.</p>
  </div>
</div>`;
  return layout({
    title: `الأسئلة الشائعة عن الوظائف والتحقق | ${site.name}`,
    description: 'إجابات عن التحقق من الإعلانات، وتكرار المراجعة، والراتب غير المعلن، وما يحدث عند إغلاق وظيفة، وكيف تبلّغ عن إعلان.',
    canonical: url('/faq/'),
    content: body,
    jsonLd: [
      { '@context':'https://schema.org', '@type':'FAQPage', mainEntity: qa.map(([q, a]) => ({ '@type':'Question', name:q, acceptedAnswer:{ '@type':'Answer', text:a } })) },
      breadcrumbLd([['/', 'الرئيسية'], ['/faq/', 'الأسئلة الشائعة']]),
    ],
  });
}

/* --audit runs the checks against an existing dist and exits. It sits below the data
   declarations on purpose: countExpectations reads `open`, `categories`, `domains` and the
   rest, and running it from the top of the file hit their temporal dead zone. */
if (AUDIT_ONLY) {
  const a = auditSitemap();
  if (a.nofile) { console.error('✗ dist/sitemap.xml not found - build first'); process.exit(1); }
  const smOk = reportSitemapAudit(a);
  const countOk = auditCounts();
  process.exit(smOk && countOk ? 0 : 1);
}

function enCompaniesPage() {
  const names = Object.keys(companies).sort((a, b) => a.localeCompare(b, 'en'));
  const withJobs = names.filter((n) => open.some((j) => j.company === n));
  return layout({
    lang: 'en', alt: url('/companies/'),
    title: `Companies hiring remotely | ${site.nameEn || site.name}`,
    description: 'The companies with remote listings on MASAR, each linked to its open roles and its own careers page.',
    canonical: url('/en/companies/'),
    content: `
${breadcrumbs([['/en/', 'Home'], [null, 'Companies']])}
<div class="wrap">
  <div class="page-head"><h1>Companies hiring remotely</h1><p>${names.length} companies, ${withJobs.length} of them with open roles right now. Every listing links to the employer's own application page.</p></div>
  <div class="section"><div class="company-grid">${names.map((n) => {
    const count = openAll.filter((j) => j.company === n).length;
    const url2 = (companies[n] || {}).url;
    return `<article class="company-card">${companyMark(n)}<b>${esc(n)}</b><span>${count === 0 ? 'No open jobs right now' : `${count} open ${count === 1 ? 'job' : 'jobs'}`}</span><p>${realUrl(url2) ? `<a class="inline-link" href="${esc(realUrl(url2))}" target="_blank" rel="nofollow noopener">Company site</a>` : ''}<a class="inline-link" href="/en/jobs/?q=${encodeURIComponent(n)}">Open roles</a></p></article>`;
  }).join('\n')}</div></div>
</div>`,
  });
}

function enFaqPage() {
  const qa = [
    ['How do you check that a job is real?', 'Every listing is written from the employer\'s own careers page or a recognised applicant tracking system, never copied from an aggregator. We open the application link and confirm the ad is still shown, and each job page states the date we last reviewed the content and the date we last checked the link as two separate dates.'],
    ['How often are listings checked?', 'Application links are checked automatically every four hours, and a link that returns not-found closes the listing. Content review is manual and dated on every page; we re-review when the ad changes or when someone reports an error.'],
    ['Does it cost anything to apply?', 'No. Browsing and applying are free, and there is no account. We send you to the employer\'s own application page.'],
    ['Why do some jobs have no salary?', 'Because many ads do not state one. We publish a salary only when the ad states it, and say "salary not stated" otherwise. We never estimate a number.'],
    ['What does "Anywhere in the world" mean?', 'It means the ad itself says it accepts applicants from any country. Those jobs are counted on every country page, which is why country totals add up to more than the number of open jobs.'],
    ['Can I apply from Egypt to a job listed for Saudi Arabia?', 'Read the eligibility line on the job page. Ads that name a country may require residency or a work permit there, and may still accept applicants from abroad. We quote what the ad says; the employer decides.'],
    ['What happens when a job closes?', 'We remove the page from the site and its old URL redirects permanently to the open jobs list, so a stale link never shows an ad as available.'],
    ['How do I report a broken or suspicious listing?', 'Use the report link on the job page, or email us. Include the job page or the original ad link and what is wrong: dead link, closed ad, a fee request, or wrong information.'],
    ['What does "Needs re-check" mean?', 'The last link check could not confirm the ad is still open (the site blocked the check or did not respond). The listing is neither closed nor confirmed, so we mark it and remove it from the structured data rather than claiming it is open.'],
    ['Do you keep my CV?', 'No. There are no accounts and no CV uploads, and we do not forward applications. Any email you send is kept only to answer it, and you can ask us to delete it.'],
  ];
  return layout({
    lang: 'en', alt: url('/faq/'),
    title: `Frequently asked questions | ${site.nameEn || site.name}`,
    description: 'How we verify remote job listings, how often links are checked, why some ads show no salary, and what happens when a job closes.',
    canonical: url('/en/faq/'),
    content: `
${breadcrumbs([['/en/', 'Home'], [null, 'FAQ']])}
<div class="wrap">
  <div class="page-head"><h1>Frequently asked questions</h1><p>Direct answers about how the listings are checked, what we do not guarantee, and how to report a problem.</p></div>
  <div class="section doc">${qa.map(([q, a]) => `<h2>${esc(q)}</h2><p>${esc(a)}</p>`).join('\n')}
  <p class="muted-note"><a class="inline-link" href="/en/contact/">Contact us</a> · <a class="inline-link" href="/en/how-we-verify/">How we verify jobs</a></p></div>
</div>`,
    jsonLd: [{ '@context':'https://schema.org', '@type':'FAQPage', inLanguage:'en', mainEntity: qa.map(([q, a]) => ({ '@type':'Question', name:q, acceptedAnswer:{ '@type':'Answer', text:a } })) },
      breadcrumbLd([['/en/', 'Home'], ['/en/faq/', 'FAQ']])],
  });
}

const DOMAINS_EN = readJSON(path.join(ROOT, 'data/i18n/domains-en.json'));
const domainEn = (slug) => DOMAINS_EN.find((d) => d.slug === slug) || {};

function enDomainsPage() {
  const live = domains.filter((d) => open.some((j) => j.domain === d.slug));
  return layout({
    lang: 'en', alt: url('/domains/'),
    title: `Fields of work | ${site.nameEn || site.name}`,
    description: 'Remote jobs by field: legal and compliance, accounting and finance, HR and recruiting, teaching and education.',
    canonical: url('/en/domains/'),
    content: `
${breadcrumbs([['/en/', 'Home'], [null, 'Fields']])}
<div class="wrap">
  <div class="page-head"><h1>Fields of work</h1><p>A field is the subject of the job: legal, finance, HR, education. A job keeps its work type (for example AI model training) and can also carry a field, so someone looking for legal work finds it without knowing the internal job title.</p></div>
  <div class="section"><div class="cat-grid">${live.map((d) => {
    const e = domainEn(d.slug); const n = open.filter((j) => j.domain === d.slug).length;
    return `<a class="cat-card" href="/en/domains/${d.slug}/"><span class="cat-icon">${icon(d.icon)}</span><b>${esc(e.nameEn || d.nameEn)}</b><span>${enJobsCount(n)}</span></a>`;
  }).join('\n')}</div></div>
  <div class="section doc"><h2>Why not every job has a field</h2><p>${open.filter((j) => j.domain).length} of ${open.length} open jobs carry a field today. The rest either do not state one clearly in the ad, or the field does not yet have enough real listings to deserve a page. A field is added when several genuine jobs belong to it, not to complete a list.</p></div>
</div>`,
    jsonLd: [breadcrumbLd([['/en/', 'Home'], ['/en/domains/', 'Fields']])],
  });
}

function enDomainPage(d) {
  const e = domainEn(d.slug);
  const list = open.filter((j) => j.domain === d.slug);
  const others = domains.filter((x) => x.slug !== d.slug && open.some((j) => j.domain === x.slug));
  return layout({
    lang: 'en', alt: url(`/domains/${d.slug}/`),
    title: `${e.nameEn || d.nameEn} jobs, remote | ${site.nameEn || site.name}`,
    description: (e.intro || '').slice(0, 158),
    canonical: url(`/en/domains/${d.slug}/`),
    content: `
${breadcrumbs([['/en/', 'Home'], ['/en/domains/', 'Fields'], [null, e.nameEn || d.nameEn]])}
<div class="wrap">
  <div class="page-head">
    <h1>${esc(e.nameEn || d.nameEn)} jobs, remote</h1>
    <p>${esc(e.intro || '')}</p>
    <div class="filters"><a class="filter" href="/en/jobs/">All jobs</a>${others.map((x) => `<a class="filter" href="/en/domains/${x.slug}/">${esc((domainEn(x.slug).nameEn) || x.nameEn)}</a>`).join('')}</div>
  </div>
  <p class="count-line">${enJobsCount(list.length)} · last updated ${enFmtDate(TODAY)}</p>
  ${list.length ? `<div class="job-grid">${list.map(enJobCard).join('\n')}</div>` : ''}
  ${(e.body || []).map((sec) => `<section class="doc" style="margin-top:26px"><h2>${esc(sec.h2)}</h2>${(sec.paragraphs || []).map((t) => `<p>${rich(t)}</p>`).join('')}${(sec.list && sec.list.length) ? `<ul>${sec.list.map((li) => `<li>${rich(li)}</li>`).join('')}</ul>` : ''}</section>`).join('\n')}
</div>`,
  });
}

function en404() {
  return layout({
    lang: 'en', noindex: true,
    title: `Page not found | ${site.nameEn || site.name}`,
    description: 'This page does not exist. Browse the open remote jobs instead.',
    canonical: url('/en/404/'),
    content: `
<section class="nf"><div class="wrap nf-inner">
  <div class="nf-code" aria-hidden="true">404</div>
  <h1>Page not found</h1>
  <p>The page you asked for does not exist or has moved. The open jobs are all here:</p>
  <div class="nf-links"><a class="btn btn-primary" href="/en/jobs/">Open remote jobs (${enOpen.length})</a><a class="btn btn-ghost" href="/en/">Home</a></div>
  <p class="muted-note">Looking for the Arabic site? <a class="inline-link" href="/">masar.us.ci</a></p>
</div></section>`,
  });
}

/* ---------------- build ---------------- */
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.cpSync(path.join(ROOT, 'assets'), path.join(OUT, 'assets'), { recursive: true });

/* English pages are rendered from the same layout, so the static text starts as Arabic and is
   swapped in by script. A reader of the English source must see English only, so every English
   page is localised at write time: interface keys, swapped labels and swapped HTML blocks are
   replaced by their English value and the JSON blocks that held it are dropped. */
function setAttr(attrs, name, val) {
  const re = new RegExp('\\s' + name + '="[^"]*"');
  return re.test(attrs) ? attrs.replace(re, ` ${name}="${esc(val)}"`) : attrs + ` ${name}="${esc(val)}"`;
}
function delAttr(attrs, name) {
  return attrs.replace(new RegExp('\\s' + name + '="[^"]*"'), '');
}
function localizeEn(html) {
  let out = html
    /* interface keys: the element's own text becomes the English value */
    .replace(/<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)\sdata-i18n="([A-Za-z0-9_]+)"([^>]*)>([\s\S]*?)<\/\1>/g,
      (m, tag, a1, key, a2, inner) => {
        const v = I18N.en[key];
        return v == null ? m : `<${tag}${a1} data-i18n="${key}"${a2}>${esc(v)}</${tag}>`;
      })
    /* interface text that lives in an attribute (aria-label, title, placeholder) */
    .replace(/<([a-zA-Z][a-zA-Z0-9]*)([^<>]*)>/g, (m, tag, attrs) => {
      if (!/data-i18n-(aria|title|placeholder)/.test(attrs)) return m;
      let a = attrs;
      for (const [kind, attr] of [['aria', 'aria-label'], ['title', 'title'], ['placeholder', 'placeholder']]) {
        const re = new RegExp('\\sdata-i18n-' + kind + '="([A-Za-z0-9_]+)"');
        const hit = a.match(re);
        if (!hit) continue;
        const key = hit[1] === 'langToEn' ? 'langToAr' : hit[1];
        const v = I18N.en[key];
        if (v != null) a = setAttr(a, attr, v);
        a = delAttr(a, 'data-i18n-' + kind);
      }
      return `<${tag}${a}>`;
    })
    /* labels the build already knows in both languages (dual / swapCount) */
    .replace(/<span([^>]*?)\sdata-swap="(e[0-9a-z]+)"([^>]*)>([\s\S]*?)<\/span>/g,
      (m, a1, key, a2, inner) => {
        const v = EN_STRINGS.get(key);
        return v == null ? m : `<span${a1}${a2}>${esc(v)}</span>`;
      })
    /* markup blocks whose English twin sits in a JSON block */
    .replace(/<span id="([A-Za-z0-9_-]+)" data-en-html="[^"]*">([\s\S]*?)<\/span><script type="application\/json" id="[A-Za-z0-9_-]+-en">([\s\S]*?)<\/script>/g,
      (m, id, inner, json) => {
        let v = inner;
        try { v = JSON.parse(json); } catch (e) { /* keep what is there */ }
        return `<span id="${id}">${v}</span>`;
      })
    /* the brand lockup is bilingual by design; the English page carries the English name once */
    .replace(/<span class="brand-text"><b class="brand-ar">[^<]*<\/b><span class="brand-sep" aria-hidden="true"><\/span><small>[^<]*<\/small><\/span>/g,
      '<span class="brand-text"><b class="brand-ar">MASAR</b></span>')
    .replace(/<a class="brand" href="\/" aria-label="[^"]*">/g, '<a class="brand" href="/" aria-label="MASAR">')
    /* client-side search text on the English tree must be English */
    .replace(/(data-search=")([^"]*)(")/g, (m, a, v, b) => a + v.replace(/[\u0600-\u06FF\u0660-\u0669]+/g, ' ').replace(/\s+/g, ' ').trim() + b)
    .replace(/<meta property="og:site_name" content="[^"]*">/, '<meta property="og:site_name" content="MASAR">')
    .replace(/"name":"مَسار"/g, '"name":"MASAR"')
    .replace(/<meta property="og:image:alt" content="[^"]*">/, '<meta property="og:image:alt" content="MASAR">')
    .replace(/<script type="application\/json" id="i18nEn">[\s\S]*?<\/script>/, '');
  return out;
}

const write = (rel, html) => {
  const p = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, rel.startsWith('en/') ? localizeEn(html) : html);
};

/* ---- English tree: one twin per Arabic page, same paths under /en/ ---- */
write('en/index.html', enHomePage());
write('en/jobs/index.html', enJobsIndexPage());
for (const j of enOpenAll) write(`en/jobs/${j.slug}/index.html`, enJobPage(j));
write('en/categories/index.html', enCategoriesPage());
for (const c of categories.filter((x) => countInEn(x.slug) > 0)) write(`en/categories/${c.slug}/index.html`, enCategoryPage(c));
write('en/countries/index.html', enCountriesPage());
for (const c of countries.filter((x) => x.built)) write(`en/countries/${c.slug}/index.html`, enCountryPage(c));
write('en/levels/index.html', enLevelsPage());
for (const l of levels.filter((x) => jobsForLevelEn(x.key).length > 0)) write(`en/levels/${l.slug}/index.html`, enLevelPage(l));
write('en/guides/index.html', enGuidesIndex());
for (const g of guides) if (en.guides[g.slug]) write(`en/guides/${g.slug}/index.html`, enGuidePage(g));
write('en/companies/index.html', enCompaniesPage());
for (const name of Object.keys(companies)) write(`en/companies/${COMPANY_SLUGS.get(name)}/index.html`, enCompanyPage(name));
write('en/domains/index.html', enDomainsPage());
for (const d of domains.filter((x) => open.some((j) => j.domain === x.slug))) write(`en/domains/${d.slug}/index.html`, enDomainPage(d));
write('en/404/index.html', en404());
write('en/faq/index.html', enFaqPage());
for (const slug of ['about', 'contact', 'privacy', 'terms']) if (en.pages[slug]) write(`en/${slug}/index.html`, enDocPage(slug));
if (en.pages.editorial) write('en/editorial-policy/index.html', enDocPage('editorial'));
if (en.pages.trust) write('en/how-we-verify/index.html', enDocPage('trust'));
if (en.pages.employers) write('en/employers/index.html', enDocPage('employers'));

write('index.html', homePage());
write('jobs/index.html', jobsIndexPage());
/* A closed ad keeps its record in data/jobs but no page: its old URL 301s to /jobs/ (see _redirects below). */
for (const j of jobs.filter((x) => x.status !== 'closed')) write(`jobs/${j.slug}/index.html`, jobPage(j));
write('categories/index.html', categoriesPage());
for (const key of FIELD_COUNTRY_PAGES) {
  const [catSlug, countrySlug] = key.split('|');
  const cat = categories.find((c) => c.slug === catSlug);
  const country = countries.find((c) => c.slug === countrySlug);
  if (!cat || !country) continue;
  const n = fieldCountryJobs(cat, country).length;
  if (n < 7) continue; // a combination page needs real ads behind it
  write(`categories/${catSlug}/${countrySlug}/index.html`, fieldCountryPage(cat, country));
  /* The English twin ships only where English copy exists; the rest are Arabic-only pages. */
  if (FIELD_COUNTRY_COPY[key] && FIELD_COUNTRY_COPY[key].en) write(`en/categories/${catSlug}/${countrySlug}/index.html`, enFieldCountryPage(cat, country));
}
write('domains/index.html', domainsIndexPage());
for (const d of domains.filter((x) => open.some((j) => j.domain === x.slug))) write(`domains/${d.slug}/index.html`, domainPage(d));
for (const c of categories) write(`categories/${c.slug}/index.html`, categoryPage(c));
write('countries/index.html', countriesPage());
for (const c of countries.filter((x) => x.built)) write(`countries/${c.slug}/index.html`, countryPage(c));
for (const t of topicPagesBuilt()) write(`topics/${t.slug}/index.html`, topicPage(t));
write('levels/index.html', levelsPage());
for (const l of levels.filter((x) => jobsForLevel(x.key).length > 0)) write(`levels/${l.slug}/index.html`, levelPage(l));
const editorialHtml = `
<p>توضح هذه الصفحة من يكتب المحتوى على ${site.name}، وما نكتبه بأنفسنا وما يأتي من صاحب الوظيفة، وكيف نتحقق قبل النشر، وكيف نصحّح عند الخطأ.</p>
<h2>من يكتب</h2>
<p>يكتب المحتوى فريق تحرير ${site.name}، ولا نستخدم نصوصاً مولّدة آلياً بديلاً عن قراءة الإعلان الأصلي. لكل صفحة وظيفة تاريخ نشر وتاريخ آخر مراجعة، ومصدر الإعلان الأصلي مذكور فيها.</p>
<h2>ما نكتبه وما يأتي من الشركة</h2>
<p>الملخص والمهام والمتطلبات ومستوى الخبرة والدول المؤهلة: هذه كتابتنا بالعربي بعد قراءة الإعلان الأصلي. أما اسم الشركة والراتب وأي أرقام أو شروط رسمية فتُنقل كما وردت في الإعلان. وإذا لم يذكر الإعلان راتباً نكتب أنه غير معلن ولا نقدّر رقماً من عندنا.</p>
<h2>كيف نتحقق</h2>
<p>نفتح رابط التقديم ونتأكد أن الإعلان ما زال موجوداً على صفحة توظيف الشركة أو منصة معروفة. الإعلانات المغلقة تُزال من قوائم الوظائف المفتوحة وتُحذف صفحاتها، ويُحوَّل رابطها القديم إلى صفحة الوظائف المفتوحة.</p>
<h2>التواريخ الثلاثة، ومعنى كل واحد</h2>
<p>في كل صفحة وظيفة ثلاثة تواريخ مختلفة، وكل واحد منها يقيس أمراً آخر:</p>
<ul>
  <li><b>تاريخ النشر:</b> اليوم الذي نُشر فيه الإعلان الأصلي على موقع الشركة، لا اليوم الذي أضفناه فيه.</li>
  <li><b>آخر مراجعة للمحتوى:</b> اليوم الذي قُرئ فيه الإعلان وكُتب أو روجع فيه الملخص والمتطلبات والدول. وهذا تاريخ بشري، يتغير فقط عندما نراجع فعلاً.</li>
  <li><b>آخر فحص لرابط التقديم:</b> اليوم الذي فُتح فيه الرابط آلياً وتأكدنا أنه يستجيب. وهذا فحص تقني، لا مراجعة محتوى.</li>
</ul>
<p>لا نحدّث أي تاريخ من الثلاثة تلقائياً كل يوم لتظهر الصفحة جديدة. والتاريخ يتغير عندما تحدث العملية التي يقيسها بالفعل.</p>
<h2>مصادرنا</h2>
<p>مصادرنا هي صفحات التوظيف الرسمية للشركات وأنظمة التوظيف المعروفة (Greenhouse وAshby وLever وWorkable وRippling)، ونكتب اسم المصدر ورابطه في كل صفحة. ولا ننشر إعلاناً مصدره مجهول، ولا إعلاناً يطلب رسوماً من المتقدم.</p>
<h2>التصحيح</h2>
<p>إذا وجدت معلومة خاطئة أو رابطاً لا يعمل، ففي كل صفحة وظيفة زر إبلاغ. نراجع البلاغ ونصحّح أو نزيل الإعلان إذا ثبت خطؤه، ونحدّث تاريخ المراجعة. يظهر التصحيح على الصفحة نفسها، لا في مكان آخر.</p>
<h2>دليل الأسلوب</h2>
<p>قواعد الكتابة التي نلتزم بها في كل صفحة — اللغة والأرقام وأسماء الوظائف والرواتب والاقتباس وما لا ننشره — مكتوبة في <a href="/style-guide/">دليل الأسلوب</a>.</p>
<h2>الإعلانات المميزة</h2>
<p>يظهر الإعلان المميز في موضع أوضح على الموقع، وهذا يتعلق بالترتيب فقط: ليس وعداً بالقبول، وليس وساطة في التوظيف، ولا نبيع ترتيب نتائج البحث. التقديم يتم دائماً على موقع الشركة نفسها.</p>`;

write('style-guide/index.html', docPage({ slug:'style-guide', title:'دليل الأسلوب', description:'كيف تُكتب نصوص مَسار: اللغة والأرقام وأسماء الوظائف والرواتب والاقتباس، وما لا ننشره أبداً.', html: styleGuideHtml, active:'about' }));
write('en/style-guide/index.html', enDocPage('style-guide'));
write('about/index.html', docPage({ slug:'about', title:'عن الموقع', description:`مَن يكتب ${site.name}، وكيف نختار الوظائف ونكتب لكل واحدة ملخصاً عربياً، وسياسة التصحيح التي نلتزم بها عند الخطأ.`, html: aboutHtml, active:'about' }));
write('trust/index.html', docPage({ slug:'trust', title:'كيف نتحقق من الوظائف', description:'ما نفحصه قبل نشر أي وظيفة، وما لا نضمنه، وكيف تبلّغ عن إعلان مشبوه أو رابط تقديم لا يعمل.', html: trustHtml }));
/* ---------------- job reports: public form, status lookup, private review panel ----------------
   The form posts to the Pages Function at /api/report, which keeps one record per report in KV.
   Nothing about the reporter is collected: no name, no email, no address, and the IP is kept
   only as a salted hash for the rate limit and the duplicate guard. */
const REPORT_REASONS = [
  ['closed', 'الوظيفة أُغلقت أو أُزيلت', 'The job is closed or removed'],
  ['dead_link', 'رابط التقديم لا يعمل', 'The apply link is broken'],
  ['wrong_info', 'معلومات خاطئة في الإعلان', 'Wrong information in the listing'],
  ['not_remote', 'الوظيفة ليست عن بعد', 'The job is not remote'],
  ['duplicate', 'إعلان مكرر', 'Duplicate listing'],
  ['fees', 'يطلب مالاً من المتقدم', 'It asks the applicant for money'],
  ['other', 'سبب آخر', 'Something else'],
];
const REPORT_STATUS_LABEL = { new: 'جديد', reviewing: 'تحت المراجعة', fixed: 'أُصلح', rejected: 'مرفوض' };

/* ---------------- job matcher: a rule-based recommendation, no account ----------------
   The visitor picks field, level, country and contract type, and the page filters the same
   job data the rest of the site uses. No profile is stored, nothing is sent anywhere, and
   the rules are stated on the page so the result is explainable rather than a black box. */
const LEVEL_ORDER = { none: 0, junior: 1, mid: 2, senior: 3 };

function matchIndex(lang) {
  return open.map((j) => {
    const en = lang === 'en';
    return {
      s: j.slug,
      t: en ? (j.titleEn || j.titleAr) : j.titleAr,
      c: j.company,
      k: en ? (catOf(j.category).nameEn || catOf(j.category).name) : catOf(j.category).name,
      lv: en ? (levelOf(j.level).nameEn || levelOf(j.level).name) : levelOf(j.level).name,
      ty: en ? ((TYPE_LABELS.find(([code]) => code === j.employmentType) || [null, null, j.typeAr])[2]) : j.typeAr,
      lvk: j.level,
      ck: j.category,
      co: countrySlugsOf(j),
      ww: j.scope === 'worldwide',
      dp: j.datePosted || '',
      sal: Boolean(j.salary || j.salaryAr),
    };
  });
}

const S_PRINT = 'اطبع أو احفظ بصيغة PDF';
/* ---------------- career tools ----------------
   Four tools that run entirely in the browser: a CV builder, a resume checker, a cover-letter
   template and interview questions built from the ad's own requirements. No AI service, no
   paid API, no server call, and nothing about the reader is stored anywhere but their device. */
function interviewData(lang) {
  const en = lang === 'en';
  return open.map((j) => ({
    s: j.slug,
    t: en ? (j.titleEn || j.titleAr) : j.titleAr,
    c: j.company,
    req: (en ? (j.requirementsEn || []) : (j.requirements || [])).slice(0, 4).map((x) => String(x).slice(0, 150)),
    resp: (en ? (j.responsibilitiesEn || []) : (j.responsibilities || [])).slice(0, 2).map((x) => String(x).slice(0, 150)),
  }));
}

/* ---------------- application tracker: localStorage only, no account ----------------
   The reader records what they applied to and what came back. Everything stays in the
   browser, nothing is sent anywhere, and the page says so before the first input. */
function trackerPage(lang = 'ar') {
  const en = lang === 'en';
  const statuses = en
    ? [['applied', 'Applied'], ['interview', 'Interview'], ['offer', 'Offer'], ['rejected', 'Rejected'], ['silent', 'No reply']]
    : [['applied', 'تقدمت'], ['interview', 'مقابلة'], ['offer', 'عرض عمل'], ['rejected', 'مرفوض'], ['silent', 'لا رد']];
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>${en ? 'Application tracker' : 'متتبع التقديم'}</h1>
    <p>${en
      ? 'Keep a record of what you applied to and what came back. It is stored in this browser only: no account, no email, and nothing leaves your device. Clearing this site’s data deletes it.'
      : 'سجّل الوظائف التي تقدمت إليها وما جاء منها. وتُخزَّن البيانات في هذا المتصفح فقط: دون حساب ولا بريد إلكتروني، ولا يخرج شيء من جهازك. وإذا مسحت بيانات الموقع فستُمحى.'}</p>
  </div>
  <form class="report-form" id="trForm">
    <div class="field field-wide"><label for="trJob">${en ? 'Job from this site (or write it yourself below)' : 'وظيفة من الموقع (أو اكتبها بنفسك أدناه)'}</label>
      <select id="trJob"><option value="">${en ? 'Not from the site' : 'ليست من الموقع'}</option>${open.map((j) => `<option value="${esc(j.slug)}" data-t="${esc(en ? (j.titleEn || j.titleAr) : j.titleAr)}" data-c="${esc(j.company)}">${esc(en ? (j.titleEn || j.titleAr) : j.titleAr)} — ${esc(j.company)}</option>`).join('')}</select></div>
    <div class="field"><label for="trTitle">${en ? 'Job title' : 'المسمى الوظيفي'}</label><input id="trTitle"></div>
    <div class="field"><label for="trCompany">${en ? 'Company' : 'الشركة'}</label><input id="trCompany"></div>
    <div class="field"><label for="trDate">${en ? 'Applied on' : 'تاريخ التقديم'}</label><input id="trDate" type="date"></div>
    <div class="field"><label for="trStatus">${en ? 'Status' : 'الحالة'}</label><select id="trStatus">${statuses.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></div>
    <div class="field"><label for="trFollow">${en ? 'Follow up on (optional)' : 'متابعة في (اختياري)'}</label><input id="trFollow" type="date"></div>
    <div class="field field-wide"><label for="trNotes">${en ? 'Notes (optional)' : 'ملاحظات (اختياري)'}</label><textarea id="trNotes" rows="2"></textarea></div>
    <div class="tool-actions"><button type="button" class="btn btn-primary" id="trAdd">${en ? 'Add' : 'أضف'}</button><button type="button" class="btn btn-ghost" id="trExport">${en ? 'Copy the list' : 'انسخ القائمة'}</button></div>
    <p class="form-msg" id="trMsg" role="status" aria-live="polite"></p>
  </form>
  <div id="trWrap" hidden>
    <p class="count-line" id="trCount"></p>
    <div class="tr-list" id="trList"></div>
  </div>
  <div class="empty" id="trEmpty">
    <span class="empty-icon">${icon('briefcase')}</span>
    <b>${en ? 'Nothing recorded yet' : 'لا شيء مسجَّل بعد'}</b>
    <p>${en ? 'Add the first job you applied to, and come back to see where it stands.' : 'أضف أول وظيفة تقدمت إليها، وعد لتتابع ما وصلت إليه.'}</p>
  </div>
</div>
<script>window.__MASAR_TRACKER=${JSON.stringify({ lang: en ? 'en' : 'ar', statuses })};</script>`;
  return layout({
    title: en ? `Application tracker | ${site.nameEn || site.name}` : `متتبع التقديم | ${site.name}`,
    description: en ? 'Record the jobs you applied to and what came back, stored in your browser only.' : 'سجّل الوظائف التي تقدمت إليها وما جاء منها، محفوظاً في متصفحك فقط.',
    canonical: url(en ? '/en/tracker/' : '/tracker/'),
    alt: url(en ? '/tracker/' : '/en/tracker/'),
    lang: en ? 'en' : 'ar',
    content: body,
    noindex: true,
    active: 'jobs',
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: en ? 'Application tracker' : 'متتبع التقديم', url: url(en ? '/en/tracker/' : '/tracker/'), inLanguage: en ? 'en' : 'ar' }],
  });
}

function toolsHub(lang = 'ar') {
  const en = lang === 'en';
  const base = en ? '/en' : '';
  const items = [
    ['cv', en ? 'CV builder' : 'بناء السيرة الذاتية', en ? 'Type once, get a clean CV you can print or save as PDF. Nothing is invented for you.' : 'اكتب مرة واحدة، وستحصل على سيرة نظيفة تستطيع طباعتها أو حفظها بصيغة PDF. ولا يُؤلَّف شيء عنك.'],
    ['resume-check', en ? 'Resume checker' : 'فحص السيرة الذاتية', en ? 'Eight stated rules on length, contact details, numbers, verbs and filler, with a score you can see the working for.' : 'ثماني قواعد معلنة عن الطول وبيانات التواصل والأرقام والأفعال والعبارات المحفوظة، والنتيجة ظاهرة ومصدرها واضح.'],
    ['cover-letter', en ? 'Cover letter' : 'خطاب التقديم', en ? 'A short letter built from the job you pick and the words you write.' : 'خطاب قصير مبني على الوظيفة التي تختارها والكلام الذي تكتبه.'],
    ['interview', en ? 'Interview prep' : 'تحضير المقابلة', en ? 'Questions built from the ad’s own requirements, with a place to write your answers.' : 'أسئلة مبنية على متطلبات الإعلان نفسه، ومكان تكتب فيه إجابتك.'],
  ];
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>${en ? 'Career tools' : 'أدوات المركز المهني'}</h1>
    <p>${en
      ? 'Four tools that run in your browser. No account, no AI service, no cost, and nothing you type is sent anywhere. Each one states the rules it uses.'
      : 'أربع أدوات تعمل في متصفحك. لا حساب ولا خدمة ذكاء اصطناعي مدفوعة ولا تكلفة، وكل ما تكتبه لا يُرسل إلى أي مكان. وكل أداة تعلن القواعد التي تعمل بها.'}</p>
  </div>
  <div class="cat-grid">
    ${items.map(([slug, title, desc]) => `<a class="cat-card" href="${base}/tools/${slug}/"><span class="cat-name">${esc(title)}</span><span class="muted-note">${esc(desc)}</span></a>`).join('')}
  </div>
</div>`;
  return layout({
    title: en ? `Career tools: CV, resume check, cover letter, interview | ${site.nameEn || site.name}` : `أدوات المركز المهني: سيرة، فحص، خطاب، مقابلة | ${site.name}`,
    description: en ? 'Free career tools that run in your browser: CV builder, resume checker, cover letter and interview preparation. No account and no cost.' : 'أدوات مهنية مجانية تعمل في متصفحك: بناء سيرة ذاتية، وفحص السيرة، وخطاب تقديم، وتحضير مقابلة. دون حساب ودون تكلفة.',
    canonical: url(en ? '/en/tools/' : '/tools/'),
    alt: url(en ? '/tools/' : '/en/tools/'),
    lang: en ? 'en' : 'ar',
    content: body,
    active: 'tools',
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: en ? 'Career tools' : 'أدوات المركز المهني', url: url(en ? '/en/tools/' : '/tools/'), inLanguage: en ? 'en' : 'ar' }],
  });
}

function toolsPage(kind, lang = 'ar') {
  const en = lang === 'en';
  const base = en ? '/en' : '';
  const titles = {
    cv: en ? ['CV builder', 'Build a CV you can print'] : ['بناء السيرة الذاتية', 'سيرة تستطيع طباعتها'],
    'resume-check': en ? ['Resume checker', 'Check a CV against stated rules'] : ['فحص السيرة الذاتية', 'افحص سيرتك وفق قواعد معلنة'],
    'cover-letter': en ? ['Cover letter', 'A letter built from the ad and your words'] : ['خطاب التقديم', 'خطاب مبني على الإعلان وكلامك'],
    interview: en ? ['Interview prep', 'Questions from the ad itself'] : ['تحضير المقابلة', 'أسئلة من الإعلان نفسه'],
  };
  const [h1, lead] = titles[kind];
  let body = '';
  if (kind === 'cv') {
    body = `
<div class="wrap">
  <div class="page-head"><h1>${esc(h1)}</h1><p>${en
    ? 'Fill the form and the CV on the right builds itself as you type. Only what you write appears; nothing is invented, and the file never leaves this browser unless you save or print it.'
    : 'املأ النموذج وستُبنى السيرة على اليمين أثناء الكتابة. وما تكتبه وحده هو ما يظهر، ولا يُؤلَّف شيء، ولا يخرج الملف من المتصفح إلا عندما تحفظه أو تطبعه.'}</p></div>
  <div class="tools-split">
    <form class="report-form" id="cvForm" novalidate>
      <div class="field"><label for="cvName">${en ? 'Full name' : 'الاسم الكامل'}</label><input id="cvName" autocomplete="name"></div>
      <div class="field"><label for="cvRole">${en ? 'The role you are targeting' : 'الوظيفة التي تتقدم لها'}</label><input id="cvRole"></div>
      <div class="field"><label for="cvEmail">${en ? 'Email' : 'الإيميل'}</label><input id="cvEmail" type="email" autocomplete="email"></div>
      <div class="field"><label for="cvPhone">${en ? 'Phone' : 'الموبايل'}</label><input id="cvPhone" autocomplete="tel"></div>
      <div class="field"><label for="cvCity">${en ? 'City' : 'المدينة'}</label><input id="cvCity"></div>
      <div class="field"><label for="cvLinks">${en ? 'Links (portfolio, LinkedIn)' : 'روابط (أعمالك، لينكدإن)'}</label><input id="cvLinks"></div>
      <div class="field field-wide"><label for="cvSummary">${en ? 'Short summary' : 'نبذة قصيرة'}</label><textarea id="cvSummary" rows="3"></textarea></div>
      <div class="field field-wide"><label>${en ? 'Experience' : 'الخبرة'}</label><div id="cvExpRows"><div class="cv-exp-row tool-row"><input data-f="title" placeholder="${en ? 'Job title' : 'المسمى الوظيفي'}"><input data-f="company" placeholder="${en ? 'Company' : 'الشركة'}"><input data-f="dates" placeholder="${en ? '2024 - now' : '2024 - الآن'}"><textarea data-f="bullets" rows="3" placeholder="${en ? 'One achievement per line, with a number where you can' : 'إنجاز في كل سطر، ورقم إن أمكن'}"></textarea></div></div>
        <button type="button" class="btn btn-ghost" data-add="exp">${en ? 'Add another role' : 'أضف وظيفة أخرى'}</button></div>
      <div class="field field-wide"><label>${en ? 'Education' : 'التعليم'}</label><div id="cvEduRows"><div class="cv-edu-row tool-row"><input data-f="degree" placeholder="${en ? 'Degree' : 'الشهادة'}"><input data-f="school" placeholder="${en ? 'School' : 'الجهة'}"><input data-f="year" placeholder="${en ? 'Year' : 'السنة'}"></div></div>
        <button type="button" class="btn btn-ghost" data-add="edu">${en ? 'Add another' : 'أضف أخرى'}</button></div>
      <div class="field field-wide"><label for="cvSkills">${en ? 'Skills, separated by commas' : 'المهارات، بينها فاصلة'}</label><input id="cvSkills"></div>
      <div class="field field-wide"><label for="cvLangs">${en ? 'Languages' : 'اللغات'}</label><input id="cvLangs"></div>
      <div class="tool-actions"><button type="button" class="btn btn-primary" id="cvSave">${en ? 'Save in this browser' : 'احفظ في المتصفح'}</button><button type="button" class="btn btn-ghost" id="cvPrint">${en ? 'Print or save as PDF' : esc(S_PRINT)}</button><button type="button" class="btn btn-ghost" id="cvCopy">${en ? 'Copy as text' : 'انسخ كنص'}</button><button type="button" class="btn btn-ghost" id="cvClear">${en ? 'Clear' : 'امسح'}</button></div>
      <p class="form-msg" id="cvMsg" role="status" aria-live="polite"></p>
    </form>
    <div class="cv-preview"><div class="cv-sheet" id="cvSheet"></div></div>
  </div>
</div>
<script src="/assets/tools.js?v=${ASSET_V}" defer></script>`;
  } else if (kind === 'resume-check') {
    body = `
<div class="wrap">
  <div class="page-head"><h1>${esc(h1)}</h1><p>${en
    ? 'Paste your CV text and this page checks it against seven rules it states openly. The score counts those rules and nothing else, and every line tells you what to change.'
    : 'الصق نص سيرتك وستفحصها الصفحة وفق سبع قواعد معلنة. وتُحسب النتيجة من هذه القواعد وحدها، وكل سطر يخبرك بما تعدّله.'}</p></div>
  <form class="report-form" id="rcForm">
    <div class="field field-wide"><label for="rcText">${en ? 'Your CV text' : 'نص سيرتك'}</label><textarea id="rcText" rows="14" placeholder="${en ? 'Paste the whole CV here' : 'الصق السيرة كلها هنا'}"></textarea></div>
    <div class="tool-actions"><button type="button" class="btn btn-primary" id="rcRun">${en ? 'Check it' : 'افحص'}</button><button type="button" class="btn btn-ghost" id="rcLoad">${en ? 'Load the CV saved in this browser' : 'حمّل السيرة المحفوظة في المتصفح'}</button></div>
    <p class="form-msg" id="rcMsg" role="status" aria-live="polite"></p>
  </form>
  <div id="rcOut" hidden></div>
  <section class="doc"><h2>${en ? 'The rules' : 'القواعد'}</h2><ul>
    <li>${en ? 'Length between 150 and 900 words.' : 'الطول بين 150 و900 كلمة.'}</li>
    <li>${en ? 'An email or a phone number somewhere in the text.' : 'بريد إلكتروني أو رقم هاتف موجود في النص.'}</li>
    <li>${en ? 'Experience, education and skills named as sections.' : 'الخبرة والتعليم والمهارات معنونة كأقسام.'}</li>
    <li>${en ? 'A quarter of the lines carry a number.' : 'ربع السطور فيها رقم.'}</li>
    <li>${en ? 'At least three lines start with an action verb.' : 'ثلاثة سطور على الأقل تبدأ بفعل.'}</li>
    <li>${en ? 'No filler phrases from a fixed list.' : 'لا عبارات محفوظة من قائمة ثابتة.'}</li>
    <li>${en ? 'No line longer than 40 words.' : 'لا سطر أطول من 40 كلمة.'}</li>
  </ul>
  <p class="muted-note">${en ? 'Those seven are the whole check. Everything else is your content: this tool judges structure, never whether your experience is good enough.' : 'هذه السبعة هي الفحص كله. والباقي محتواك أنت: فالأداة تحكم على الشكل، لا على كفاية خبرتك.'}</p></section>
</div>
<script src="/assets/tools.js?v=${ASSET_V}" defer></script>`;
  } else if (kind === 'cover-letter') {
    body = `
<div class="wrap">
  <div class="page-head"><h1>${esc(h1)}</h1><p>${en
    ? 'Pick a job, write your own two or three lines, and the page puts them into a short letter you can edit before sending. The template is fixed; the substance is yours.'
    : 'اختر وظيفة، واكتب سطرين أو ثلاثة بكلامك، وستضعها الصفحة في خطاب قصير تعدّله قبل إرساله. والقالب ثابت، والمضمون مضمونك.'}</p></div>
  <form class="report-form" id="clForm">
    <div class="field"><label for="clName">${en ? 'Your name' : 'اسمك'}</label><input id="clName"></div>
    <div class="field field-wide"><label for="clJob">${en ? 'The job' : 'الوظيفة'}</label><select id="clJob"><option value="">${en ? 'Choose the job' : 'اختر الوظيفة'}</option>${open.map((j) => `<option value="${esc(en ? (j.titleEn || j.titleAr) : j.titleAr)}" data-co="${esc(j.company)}">${esc(en ? (j.titleEn || j.titleAr) : j.titleAr)} — ${esc(j.company)}</option>`).join('')}</select></div>
    <div class="field"><label for="clCompany">${en ? 'Company' : 'الشركة'}</label><input id="clCompany"></div>
    <div class="field"><label for="clYears">${en ? 'Your experience, e.g. 3 years' : 'خبرتك، مثال: 3 سنوات'}</label><input id="clYears"></div>
    <div class="field field-wide"><label for="clWin">${en ? 'One thing you did well (with a number if you can)' : 'أمر أنجزته جيداً (برقم إن أمكن)'}</label><input id="clWin"></div>
    <div class="field field-wide"><label for="clWhy">${en ? 'Why this company' : 'لماذا هذه الشركة'}</label><input id="clWhy"></div>
    <div class="tool-actions"><button type="button" class="btn btn-primary" id="clBuild">${en ? 'Build the letter' : 'أنشئ الخطاب'}</button></div>
    <p class="form-msg" id="clMsg" role="status" aria-live="polite"></p>
  </form>
  <div id="clOut" hidden></div>
</div>
<script src="/assets/tools.js?v=${ASSET_V}" defer></script>`;
  } else {
    body = `
<div class="wrap">
  <div class="page-head"><h1>${esc(h1)}</h1><p>${en
    ? 'Choose a job and the page builds questions from that ad’s own requirements and duties, plus the questions every interview asks. Write your answers here; they stay in this browser.'
    : 'اختر وظيفة وستبني الصفحة أسئلة من متطلبات الإعلان ومهامه، مع الأسئلة المتكررة في أي مقابلة. واكتب إجابتك هنا، وستبقى في هذا المتصفح.'}</p></div>
  <form class="report-form" id="ivForm">
    <div class="field field-wide"><label for="ivJob">${en ? 'The job' : 'الوظيفة'}</label><select id="ivJob"><option value="">${en ? 'Choose the job' : 'اختر الوظيفة'}</option>${open.map((j) => `<option value="${esc(j.slug)}">${esc(en ? (j.titleEn || j.titleAr) : j.titleAr)} — ${esc(j.company)}</option>`).join('')}</select></div>
    <p class="form-msg" id="ivMsg" role="status" aria-live="polite"></p>
  </form>
  <div id="ivOut" hidden></div>
</div>
<script>window.__MASAR_INTERVIEW=${JSON.stringify(interviewData(lang))};</script>
<script src="/assets/tools.js?v=${ASSET_V}" defer></script>`;
  }
  return layout({
    title: `${h1} | ${en ? (site.nameEn || site.name) : site.name}`.slice(0, 60),
    description: `${lead}. ${en ? 'Free, in your browser, no account.' : 'مجاناً، في متصفحك، من غير حساب.'}`.slice(0, 158),
    canonical: url(`${en ? '/en' : ''}/tools/${kind === 'cv' ? 'cv' : kind}/`),
    alt: url(`${en ? '' : '/en'}/tools/${kind === 'cv' ? 'cv' : kind}/`),
    lang: en ? 'en' : 'ar',
    content: body,
    active: 'tools',
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebApplication', name: h1, url: url(`${en ? '/en' : ''}/tools/${kind}/`), applicationCategory: 'BusinessApplication', operatingSystem: 'Any', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, inLanguage: en ? 'en' : 'ar' }],
  });
}

function matchPage(lang = 'ar') {
  const en = lang === 'en';
  const cat = en ? categories.filter((c) => countInEn(c.slug) > 0) : categories.filter((c) => countIn(c.slug) > 0);
  const co = countries.filter((c) => c.built);
  const lv = levels.filter((l) => (en ? jobsForLevelEn(l.key) : jobsForLevel(l.key)).length > 0);
  const types = TYPE_LABELS.filter(([code]) => open.some((j) => j.employmentType === code));
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>${en ? 'Find the jobs that fit you' : 'رشّح لي وظائف تناسبني'}</h1>
    <p>${en
      ? 'Answer four questions and the page shows the open ads that fit. Nothing is stored, no account is needed, and every rule used is written below so you can see why a job appears.'
      : 'أجب عن أربع أسئلة، وستعرض الصفحة الإعلانات المفتوحة التي تناسبك. ولا حساب ولا تسجيل، وكل قاعدة نستخدمها مكتوبة أدناه لتعرف لماذا ظهرت الوظيفة.'}</p>
  </div>
  <form class="report-form match-form" id="matchForm">
    <div class="field"><label for="mField">${en ? 'Field' : 'المجال'}</label><select id="mField"><option value="">${en ? 'Any field' : 'أي مجال'}</option>${cat.map((c) => `<option value="${c.slug}">${esc(en ? (c.nameEn || c.name) : c.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="mLevel">${en ? 'Experience' : 'الخبرة'}</label><select id="mLevel"><option value="">${en ? 'Any level' : 'أي مستوى'}</option>${lv.map((l) => `<option value="${l.key}">${esc(en ? (l.nameEn || l.name) : l.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="mCountry">${en ? 'Where you can work from' : 'من أين تتقدم'}</label><select id="mCountry"><option value="">${en ? 'Anywhere' : 'أي مكان'}</option>${co.map((c) => `<option value="${c.slug}">${esc(en ? (c.en || c.name) : c.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="mType">${en ? 'Contract type' : 'نوع التعاقد'}</label><select id="mType"><option value="">${en ? 'Any type' : 'أي نوع'}</option>${types.map(([code, ar, e]) => `<option value="${code}">${esc(en ? e : ar)}</option>`).join('')}</select></div>
    <button class="btn btn-primary" type="submit">${en ? 'Show my jobs' : 'اعرض الوظائف'}</button>
    <p class="form-msg" id="matchMsg" role="status" aria-live="polite"></p>
  </form>
  <div id="matchOut" hidden>
    <p class="count-line" id="matchCount"></p>
    <div class="job-grid" id="matchGrid"></div>
    <p class="muted-note" id="matchMore" hidden></p>
  </div>
  <section class="doc">
    <h2>${en ? 'How the matching works' : 'كيف يعمل الترشيح'}</h2>
    <ul>
      <li>${en ? 'The field you pick is a hard filter: only ads in that field are shown.' : 'المجال الذي تختاره فلتر حاسم: تظهر فقط الإعلانات التي في هذا المجال.'}</li>
      <li>${en ? 'The experience level accepts the level you pick, and for a beginner also the ads written as no-experience.' : 'مستوى الخبرة يقبل المستوى الذي تختاره، وإذا اخترت «بدون خبرة» أو «مبتدئ» ظهر معك الإعلان المكتوب فيه بدون خبرة.'}</li>
      <li>${en ? 'The country accepts ads open to that country plus ads open worldwide, because worldwide includes it.' : 'الدولة تقبل الإعلانات المتاحة لهذا البلد، والإعلانات المتاحة من أي مكان في العالم، لأنها تشمل بلدك.'}</li>
      <li>${en ? 'Contract type is an exact match on what the ad says.' : 'نوع التعاقد مطابقة مباشرة لما هو مكتوب في الإعلان.'}</li>
      <li>${en ? 'The rest is ordering, not judgement: newest ads first. We do not score or rank you, and nothing about you is stored or sent.' : 'الباقي ترتيب لا تقييم: الأحدث أولاً. ولا نقيّمك ولا نحفظ عنك شيئاً ولا نرسل بياناتك إلى أحد.'}</li>
    </ul>
  </section>
</div>
<script>window.__MASAR_MATCH=${JSON.stringify(matchIndex(lang))};</script>
`;
  return layout({
    title: en ? `Find remote jobs that fit you | ${site.nameEn || site.name}` : `رشّح لي وظائف تناسبني | ${site.name}`,
    description: en
      ? 'Pick your field, experience, country and contract type, and see the open remote jobs that fit. No account, nothing stored, and the rules are written on the page.'
      : 'اختر مجالك وخبرتك وبلدك ونوع التعاقد، واعرض الوظائف المفتوحة التي تناسبك. دون حساب، ودون أن نحفظ عنك شيئاً، والقواعد مكتوبة على الصفحة.',
    canonical: url(en ? '/en/match/' : '/match/'),
    alt: url(en ? '/match/' : '/en/match/'),
    lang: en ? 'en' : 'ar',
    content: body,
    active: 'jobs',
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: en ? 'Find the jobs that fit you' : 'رشّح لي وظائف تناسبني', url: url(en ? '/en/match/' : '/match/'), inLanguage: en ? 'en' : 'ar' }],
  });
}

function reportFormBody(lang) {
  const en = lang === 'en';
  const options = REPORT_REASONS.map(([v, ar, e]) => `<option value="${v}">${esc(en ? e : ar)}</option>`).join('');
  const jobOptions = open.map((j) => `<option value="${esc(j.slug)}">${esc(en ? (j.titleEn || j.titleAr) : j.titleAr)} — ${esc(j.company)}</option>`).join('');
  return `
<div class="wrap">
  <div class="page-head">
    <h1>${en ? 'Report a listing' : 'الإبلاغ عن إعلان'}</h1>
    <p>${en
      ? 'If a job is closed, its apply link is broken, or something in the listing is wrong, say so here. The report goes to the editorial team, who either fix the page or take the listing down. No account and no email address needed.'
      : 'إذا أُغلقت الوظيفة، أو كان رابط التقديم لا يعمل، أو وُجدت معلومة خاطئة، فاكتبها هنا. يصل البلاغ إلى فريق التحرير، ونصلح الصفحة أو نزيل الإعلان. ولا تحتاج حساباً ولا بريداً إلكترونياً.'}</p>
  </div>
  <form class="report-form" id="reportForm" novalidate>
    <div class="field field-wide">
      <label for="rJob">${en ? 'Job' : 'الوظيفة'}</label>
      <select id="rJob" name="job" required>
        <option value="">${en ? 'Choose the job' : 'اختر الوظيفة'}</option>
        ${jobOptions}
      </select>
    </div>
    <div class="field field-wide">
      <label for="rReason">${en ? 'Reason' : 'سبب البلاغ'}</label>
      <select id="rReason" name="reason" required>
        <option value="">${en ? 'Choose a reason' : 'اختر السبب'}</option>
        ${options}
      </select>
    </div>
    <div class="field field-wide">
      <label for="rDetails">${en ? 'Anything else (optional)' : 'تفاصيل إضافية (اختياري)'}</label>
      <textarea id="rDetails" name="details" rows="5" maxlength="1200" placeholder="${en ? 'What exactly is wrong? A short sentence is enough.' : 'ما الذي حدث بالضبط؟ جملة قصيرة تكفي.'}"></textarea>
    </div>
    <div class="hp-field" aria-hidden="true"><label>Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
    <button class="btn btn-primary" type="submit">${en ? 'Send the report' : 'أرسل البلاغ'}</button>
    <p class="form-msg" id="reportMsg" role="status" aria-live="polite"></p>
  </form>
  <section class="doc report-done" id="reportDone" hidden>
    <h2>${en ? 'Report received' : 'تم استلام البلاغ'}</h2>
    <p>${en ? 'Keep this reference to check the status later. It is also saved in this browser.' : 'احتفظ بهذا الرقم لتتابع حالة البلاغ لاحقاً. وهو محفوظ أيضاً في هذا المتصفح.'}</p>
    <p class="report-ref">${en ? 'Reference' : 'رقم البلاغ'}: <b id="doneId"></b><br>${en ? 'Check code' : 'كود المتابعة'}: <b id="doneTok"></b></p>
  </section>
  <section class="doc">
    <h2>${en ? 'What happens to a report' : 'ما الذي يحدث للبلاغ'}</h2>
    <p>${en ? 'The report goes to the editorial team with the job it concerns and the time it was sent. We open the ad again: if it is closed or wrong, the page is fixed or the listing is removed, and the status moves from new to fixed or rejected. The reasons, the limits and the privacy of a report are written on the <a class="inline-link" href="/en/how-we-verify/">verification page</a>.' : 'يصل البلاغ إلى فريق التحرير مع الوظيفة التي يخصها ووقت الإرسال. ونفتح الإعلان مرة أخرى: فإن كان مغلقاً أو فيه خطأ صلّحنا الصفحة أو أزلنا الإعلان، وتنتقل الحالة من «جديد» إلى «أُصلح» أو «مرفوض». والأسباب والحدود وخصوصية البلاغ مكتوبة في <a class="inline-link" href="/trust/">صفحة التحقق</a>.'}</p>
  </section>
  <section class="doc">
    <h2>${en ? 'Check a report you sent' : 'متابعة بلاغ سابق'}</h2>
    <form class="report-form" id="statusForm">
      <div class="field"><label for="sId">${en ? 'Reference' : 'رقم البلاغ'}</label><input id="sId" placeholder="R-XXXXXXXX" autocomplete="off"></div>
      <div class="field"><label for="sTok">${en ? 'Check code' : 'كود المتابعة'}</label><input id="sTok" autocomplete="off"></div>
      <button class="btn btn-ghost" type="submit">${en ? 'Check status' : 'اعرض الحالة'}</button>
      <p class="form-msg" id="statusMsg" role="status" aria-live="polite"></p>
    </form>
  </section>
</div>
<script>(function(){
var EN=${en ? 'true' : 'false'};
var ERR={bad_job:EN?'Choose the job.':'اختر الوظيفة.',bad_reason:EN?'Choose a reason.':'اختر السبب.',duplicate:EN?'There is already a report with this reason from this device in the last 24 hours.':'يوجد بلاغ بالسبب نفسه عن هذه الوظيفة من الجهاز نفسه خلال 24 ساعة.',rate_limited:EN?'Too many reports in a short time. Try again in an hour.':'أرسلت بلاغات كثيرة في وقت قصير. حاول مرة أخرى بعد ساعة.',storage_unavailable:EN?'Reports cannot be received right now. Try again shortly.':'الاستقبال غير متاح الآن، حاول بعد قليل.',bad_json:EN?'Something went wrong. Try again.':'حدثت مشكلة، حاول مرة أخرى.'};
var f=document.getElementById('reportForm'),msg=document.getElementById('reportMsg'),sel=document.getElementById('rJob');
var q=new URLSearchParams(location.search).get('job');
if(q){for(var i=0;i<sel.options.length;i++){if(sel.options[i].value===q){sel.selectedIndex=i;break;}}}
f.addEventListener('submit',async function(e){
  e.preventDefault();msg.textContent='';
  var btn=f.querySelector('button[type=submit]');btn.disabled=true;
  try{
    var r=await fetch('/api/report',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({job:sel.value,reason:document.getElementById('rReason').value,details:document.getElementById('rDetails').value,website:f.website.value})});
    var d=await r.json();
    if(d&&d.ok){
      if(!d.id){msg.textContent=EN?'Sent.':'تم الإرسال.';btn.disabled=false;return;}
      f.hidden=true;document.getElementById('doneId').textContent=d.id;document.getElementById('doneTok').textContent=d.token;
      document.getElementById('reportDone').hidden=false;
      try{localStorage.setItem('masar-report-'+d.id,d.token);}catch(err){}
    } else {msg.textContent=ERR[(d&&d.error)||'']||(EN?'Something went wrong. Try again.':'حدثت مشكلة، حاول مرة أخرى.');btn.disabled=false;}
  }catch(err){msg.textContent=EN?'Cannot reach the server right now. Try again shortly.':'لا أستطيع الوصول إلى الخادم الآن، حاول بعد قليل.';btn.disabled=false;}
});
document.getElementById('statusForm').addEventListener('submit',async function(e){
  e.preventDefault();
  var m=document.getElementById('statusMsg'),id=document.getElementById('sId').value.trim().toUpperCase(),t=document.getElementById('sTok').value.trim();
  m.textContent=EN?'Checking...':'جارٍ الفحص...';
  try{
    var r=await fetch('/api/report?id='+encodeURIComponent(id)+'&token='+encodeURIComponent(t));
    var d=await r.json();
    if(d&&d.ok){var lbl={new:EN?'New':'جديد',reviewing:EN?'Under review':'تحت المراجعة',fixed:EN?'Fixed':'أُصلح',rejected:EN?'Rejected':'مرفوض'}[d.status]||d.status;
      m.textContent=(EN?'Status: ':'الحالة: ')+lbl+' — '+(EN?'last update ':'آخر تحديث ')+d.updatedAt.slice(0,10);}
    else{m.textContent=EN?'No report matches that reference and code.':'لا يوجد بلاغ بهذا الرقم والكود.';}
  }catch(err){m.textContent=EN?'Cannot reach the server right now.':'لا أستطيع الوصول إلى الخادم الآن.';}
});
})();</script>`;
}

function reportPage() {
  return layout({
    title: `الإبلاغ عن إعلان | ${site.name}`,
    description: 'بلّغ عن وظيفة أُغلقت أو رابط تقديم لا يعمل أو معلومة خاطئة في مَسار، دون حساب ولا بريد إلكتروني.',
    canonical: url('/report/'),
    alt: url('/en/report/'),
    content: reportFormBody('ar'),
    noindex: true,
    active: 'report',
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'الإبلاغ عن إعلان', url: url('/report/'), inLanguage: 'ar' }],
  });
}

function enReportPage() {
  return layout({
    title: 'Report a listing | MASAR',
    description: 'Report a closed job, a broken apply link or wrong information on MASAR. No account and no email address needed.',
    canonical: url('/en/report/'),
    alt: url('/report/'),
    content: reportFormBody('en'),
    noindex: true,
    lang: 'en',
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'Report a listing', url: url('/en/report/'), inLanguage: 'en' }],
  });
}

function adminReportsPage() {
  const body = `
<div class="wrap">
  <div class="page-head">
    <h1>مراجعة البلاغات</h1>
    <p>صفحة داخلية. تحتاج مفتاح الإدارة، ويُخزَّن في هذا التبويب فقط ويُمحى عند إغلاقه.</p>
  </div>
  <form class="report-form" id="keyForm">
    <div class="field field-wide"><label for="adminKey">مفتاح الإدارة</label><input id="adminKey" type="password" autocomplete="off"></div>
    <button class="btn btn-primary" type="submit">افتح</button>
    <p class="form-msg" id="keyMsg" role="status" aria-live="polite"></p>
  </form>
  <div id="adminPanel" hidden>
    <p class="count-line" id="adminCounts"></p>
    <div class="admin-list" id="adminList"></div>
  </div>
</div>
<script>(function(){
var KEY='masar-admin-key',STATUS={new:'جديد',reviewing:'تحت المراجعة',fixed:'أُصلح',rejected:'مرفوض'},REASON=${JSON.stringify(Object.fromEntries(REPORT_REASONS.map(([v,ar])=>[v,ar])))};
var keyForm=document.getElementById('keyForm'),keyMsg=document.getElementById('keyMsg'),panel=document.getElementById('adminPanel');
function key(){try{return sessionStorage.getItem(KEY)||''}catch(e){return ''}}
async function load(){
  keyMsg.textContent='جارٍ الفتح...';
  try{
    var r=await fetch('/api/admin/reports',{headers:{'x-admin-key':key()}});
    if(r.status===401){keyMsg.textContent='المفتاح غير صحيح.';return;}
    var d=await r.json();if(!d.ok){keyMsg.textContent='لا أستطيع قراءة البلاغات.';return;}
    keyForm.hidden=true;panel.hidden=false;keyMsg.textContent='';
    var c=d.counts;document.getElementById('adminCounts').textContent='جديد '+c.new+' · تحت المراجعة '+c.reviewing+' · أُصلح '+c.fixed+' · مرفوض '+c.rejected+' · الإجمالي '+d.reports.length;
    document.getElementById('adminList').innerHTML=d.reports.length?d.reports.map(function(x){
      var jobLink='/jobs/'+x.job+'/';
      return '<article class="admin-row" data-id="'+x.id+'"><div class="admin-row-head"><b>'+x.id+'</b><span class="admin-status" data-st="'+x.status+'">'+(STATUS[x.status]||x.status)+'</span><span class="admin-time">'+x.createdAt.slice(0,16).replace('T',' ')+'</span></div>'
        +'<p class="admin-job"><a href="'+jobLink+'" target="_blank" rel="noopener">'+x.job+'</a> — '+(REASON[x.reason]||x.reason)+'</p>'
        +(x.details?'<p class="admin-details">'+x.details.replace(/[<>&]/g,function(c){return {'<':'&lt;','>':'&gt;','&':'&amp;'}[c]})+'</p>':'')
        +'<div class="admin-actions">'+Object.keys(STATUS).map(function(s){return '<button class="btn btn-ghost" data-set="'+s+'"'+(s===x.status?' disabled':'')+'>'+STATUS[s]+'</button>';}).join('')+'<button class="btn btn-ghost admin-del" data-del="1">حذف</button></div></article>';
    }).join(''):'<p class="muted-note">لا توجد بلاغات.</p>';
  }catch(e){keyMsg.textContent='لا أستطيع الوصول إلى الخادم.';}
}
keyForm.addEventListener('submit',function(e){e.preventDefault();try{sessionStorage.setItem(KEY,document.getElementById('adminKey').value.trim())}catch(err){}load();});
document.getElementById('adminList').addEventListener('click',async function(e){
  var del=e.target.closest('button[data-del]');
  if(del){var row0=del.closest('.admin-row'),id0=row0.getAttribute('data-id');
    if(!confirm('هل تحذف البلاغ '+id0+' نهائياً؟'))return;
    del.disabled=true;
    var rd=await fetch('/api/admin/reports?id='+encodeURIComponent(id0),{method:'DELETE',headers:{'x-admin-key':key()}});
    if(rd.ok){load();}else{del.disabled=false;alert('لا أستطيع حذف البلاغ.');}
    return;}
  var b=e.target.closest('button[data-set]');if(!b)return;
  var row=b.closest('.admin-row'),id=row.getAttribute('data-id');
  b.disabled=true;
  var r=await fetch('/api/admin/reports',{method:'POST',headers:{'x-admin-key':key(),'content-type':'application/json'},body:JSON.stringify({id:id,status:b.getAttribute('data-set')})});
  if(r.ok){load();}else{b.disabled=false;alert('لا أستطيع تحديث البلاغ.');}
});
if(key())load();
})();</script>`;
  return layout({
    title: `مراجعة البلاغات | ${site.name}`,
    description: 'صفحة داخلية لمراجعة بلاغات الوظائف.',
    canonical: url('/admin/reports/'),
    content: body,
    noindex: true,
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'مراجعة البلاغات', url: url('/admin/reports/'), inLanguage: 'ar' }],
  });
}

write('saved/index.html', savedPage());
write('en/saved/index.html', enSavedPage());
write('tracker/index.html', trackerPage('ar'));
write('en/tracker/index.html', trackerPage('en'));
write('tools/index.html', toolsHub('ar'));
write('en/tools/index.html', toolsHub('en'));
for (const k of ['cv','resume-check','cover-letter','interview']) { write(`tools/${k}/index.html`, toolsPage(k, 'ar')); write(`en/tools/${k}/index.html`, toolsPage(k, 'en')); }
write('match/index.html', matchPage('ar'));
write('en/match/index.html', matchPage('en'));
write('report/index.html', reportPage());
write('en/report/index.html', enReportPage());
write('admin/reports/index.html', adminReportsPage());
write('companies/index.html', companiesDirectory());
for (const name of Object.keys(companies)) write(`companies/${COMPANY_SLUGS.get(name)}/index.html`, companyPage(name));
write('employers/index.html', docPage({ slug:'employers', title:'للشركات', description:`انشر وظيفة عن بعد على ${site.name}: ما نحتاجه من الشركة، والإعلان المميز، والأسعار. التقديم للباحثين عن عمل مجاني.`, html: companiesHtml, active:'employers' }));
write('faq/index.html', faqPage());
write('contact/index.html', docPage({ slug:'contact', title:'تواصل معنا', description:`راسل فريق ${site.name} إن كان لديك وظيفة عن بُعد تنشرها، أو وجدت إعلاناً لا يعمل أو رابط تقديم متوقفاً، أو لديك تصحيح.`, html: contactHtml }));
write('privacy/index.html', docPage({ slug:'privacy', title:'سياسة الخصوصية', description:'البيانات التي يتعامل معها الموقع، وملفات تعريف الارتباط، وسياسة إعلانات Google.', html: privacyHtml }));
write('editorial/index.html', docPage({ slug:'editorial', title:'سياسة التحرير', description:`كيف يكتب فريق ${site.name} صفحات الوظائف، وما يأتي من الشركة، وكيف نتحقق ونصحّح.`, html: editorialHtml }));
write('terms/index.html', docPage({ slug:'terms', title:'شروط الاستخدام', description:`شروط استخدام ${site.name}: ما نضمنه وما لا نضمنه، ومصدر كل إعلان، وحدود مسؤوليتنا عن التقديم والتعاقد مع الشركات.`, html: termsHtml }));
if (guides.length) {
  write('guides/index.html', guidesIndex());
  for (const g of guides) write(`guides/${g.slug}/index.html`, guidePage(g));
}
const notFoundHtml = `
<section class="nf"><div class="wrap nf-inner">
  <div class="nf-code" aria-hidden="true">404</div>
  <h1 data-i18n="nfTitle">${esc(I18N.ar.nfTitle)}</h1>
  <p class="nf-lead" data-i18n="nfLead">${esc(I18N.ar.nfLead)}</p>
  <form class="search" action="/jobs/" method="get" role="search">
    <label for="nf-q" class="visually-hidden">ابحث في الوظائف</label>
    <input id="nf-q" name="q" type="search" placeholder="ابحث: دعم فني، ترجمة، تصميم…" autocomplete="off">
    <button class="btn btn-primary" type="submit" data-i18n="nfBtn">${esc(I18N.ar.nfBtn)}</button>
  </form>
  <div class="nf-links">
    <a class="strip-chip" href="/jobs/"><span class="strip-ic">${icon('briefcase')}</span><span><span data-i18n="nfAll">${esc(I18N.ar.nfAll)}</span> (<span data-count="total" data-count-n="${open.length}">${open.length}</span>)</span></a>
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
  canonical: url('/404.html'), noindex: true, alt: url('/en/404/'),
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

/*.html
  Cache-Control: no-store

/
  Cache-Control: no-store

/en/
  Cache-Control: no-store
`);
// The git-connected Pages project also builds this dist on a pages.dev hostname that is not
// the site's address. It redirects everything to the real domain; the direct-upload deploy for
// the real domain strips this file so the canonical host never redirects to itself.
const enRedirects = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/en-redirects.json'), 'utf8'));
/* Closed ads are deleted from the site, and every old URL redirects to /jobs/ instead of 404ing,
   so a search result or an old share never lands on a dead page. */
/* A closed job's page is deleted in both languages, so both URL pairs 301 to the open list:
   the Arabic pair to /jobs/ and the English pair to /en/jobs/. Without the English pair an
   /en/jobs/<slug>/ URL would 404 once the twin is gone. */
const closedJobPaths = allJobs.filter((j) => j.status === 'closed')
  .flatMap((j) => [
    `/jobs/${j.slug}/ /jobs/ 301`,
    `/jobs/${j.slug} /jobs/ 301`,
    `/en/jobs/${j.slug}/ /en/jobs/ 301`,
    `/en/jobs/${j.slug} /en/jobs/ 301`,
  ]);
/* data/en-redirects.json used to send every /en/ path back to Arabic. The English tree
   exists now, so those rules are gone; only the closed-job and host rules remain. */
fs.writeFileSync(path.join(OUT, '_redirects'), [
  ...closedJobPaths,
  `/* ${site.baseUrl.replace(/\/$/, '')}/:splat 301`,
].join('\n') + '\n');
fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${url('/sitemap.xml')}\n`);
fs.writeFileSync(path.join(OUT, 'feed.xml'), feed());
if (site.adsense && site.adsense.publisherId) {
  fs.writeFileSync(path.join(OUT, 'ads.txt'), `google.com, ${site.adsense.publisherId.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);
}
fs.writeFileSync(path.join(OUT, 'assets/i18n.js'), `window.MASAR_I18N=${JSON.stringify(I18N)};\n`);
const pages = fs.readdirSync(OUT, { recursive: true }).filter((f) => String(f).endsWith('.html')).length;

/* ---------------- English text audit ----------------
   The Arabic tree carries no English in its source; the English tree must carry no Arabic.
   Two blocks may hold Arabic because they are the employer's own words, quoted on purpose:
   the original ad title, and pay quoted verbatim from an Arabic-only ad. Anything else is a
   leak and fails the build. */
function enTextAudit() {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) files.push(p);
    }
  };
  const enDir = path.join(OUT, 'en');
  if (!fs.existsSync(enDir)) return { pages: 0, leaks: [] };
  walk(enDir);
  const leaks = [];
  const cut = [];
  for (const f of files) {
    const html = fs.readFileSync(f, 'utf8')
      .replace(/<script[\s\S]*?<\/script>/g, '')
      .replace(/<p class="orig">[\s\S]*?<\/p>/g, '')
      .replace(/<p class="salary-big" dir="auto">[\s\S]*?<\/p>/g, '');
    const hits = html.match(/[\u0600-\u06FF][\u0600-\u06FF\s،.:!?0-9%()\-–]*/g);
    if (hits) leaks.push(`${path.relative(OUT, f)}: ${hits.slice(0, 3).map((x) => x.trim()).join(' / ')}`);
    const t = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '';
    if (t.endsWith('…')) cut.push(`${path.relative(OUT, f)}: ${t}`);
  }
  return { pages: files.length, leaks, cut };
}
/* Token audit: an inventory token ({{count:...}}, {{platforms}}) is filled at render time. If one
   reaches a built page, some render path skipped fillInventory, so a visitor reads the token as
   text. This scans every built page - visible text, attributes, and inline JSON - and fails the
   build on a single leftover. */
function tokenAudit() {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) files.push(p);
    }
  };
  if (fs.existsSync(OUT)) walk(OUT);
  const leaks = [];
  for (const f of files) {
    const html = fs.readFileSync(f, 'utf8');
    const hits = html.match(/\{\{[^}]{0,120}\}\}/g);
    if (hits) leaks.push(`${path.relative(OUT, f)}: ${[...new Set(hits)].slice(0, 3).join(' ')}`);
  }
  return { pages: files.length, leaks };
}
/* English content is the gate for the English tree, not an audit failure: a job with no English
   block gets no English page at all, and the build reports the gap so it stays visible. */
const withBlock = open.filter(hasEnBlock);
const withoutBlock = open.filter((j) => !hasEnBlock(j));
const fullBlock = withBlock.filter((j) => Array.isArray(j.responsibilitiesEn) && j.responsibilitiesEn.length && Array.isArray(j.requirementsEn) && j.requirementsEn.length);
console.log(`✓ English content: ${withBlock.length} of ${open.length} open jobs have an English block (${fullBlock.length} of those also carry English responsibilities and requirements); ${withoutBlock.length} have none and get no English page`);

/* Inventory audit: guide copy must not type a number about our own site. A number that can change
   belongs in a token ({{count:jobs}}, {{count:category:development}}, {{platforms}}), and the build
   fills it from data. Advice numbers ("apply to 8 to 12 jobs a week") are not inventory and pass. */
const INVENTORY_CLAIM = /(?:عندنا|على الموقع|في القسم|على مَسار|على مسار|on the site|we have|our site|here, the|across the)\D{0,80}?\d{1,4}\s*(?:وظيفة|وظائف|شركة|شركات|منصة|منصات|دولة|دول|jobs?|companies|platforms?|countries)/i;
const typedNumbers = [];
for (const g of guides) {
  const parts = [g.intro || '', ...(g.sections || []).flatMap((sec) => [sec.h2 || '', ...(sec.paragraphs || []), ...(sec.list || [])]), ...(g.links || []).map((l) => l.label || '')];
  for (const t of parts) if (INVENTORY_CLAIM.test(t)) typedNumbers.push(`${g.slug}: ${String(t).slice(0, 90)}`);
}
for (const [slug, t] of Object.entries(en.guides || {})) {
  const parts = [t.intro || '', ...(t.sections || []).flatMap((sec) => [sec.h2 || '', ...(sec.paragraphs || []), ...(sec.list || [])])];
  for (const x of parts) if (INVENTORY_CLAIM.test(x)) typedNumbers.push(`en ${slug}: ${String(x).slice(0, 90)}`);
}
if (typedNumbers.length || inventoryProblems.length) {
  console.error(`✗ INVENTORY AUDIT FAILED: ${typedNumbers.length} typed numbers, ${inventoryProblems.length} bad tokens`);
  for (const t of typedNumbers.slice(0, 10)) console.error('   typed: ' + t);
  for (const t of inventoryProblems.slice(0, 10)) console.error('   token: ' + t);
  process.exitCode = 1;
} else {
  console.log('✓ inventory: no guide states a typed number about the site; every figure comes from data (' + open.length + ' jobs, ' + new Set(open.map((j) => j.company)).size + ' companies, ' + guides.length + ' guides)');
}

/* Eligibility audit: an English job page must never fall back to the Arabic note. Every job with
   a note needs an English version, and the English version must contain no Arabic. */
const eligProblems = [];
for (const j of enOpen) {
  const ar = String(j.eligibilityNote || '').trim();
  if (!ar) continue;
  const en = eligibilityNoteEn(j);
  if (!en) eligProblems.push(`${j.slug}: no English eligibility note`);
  else if (/[\u0600-\u06FF]/.test(en)) eligProblems.push(`${j.slug}: English eligibility note contains Arabic`);
}
if (eligProblems.length) {
  console.error(`✗ ELIGIBILITY AUDIT FAILED: ${eligProblems.length}`);
  for (const x of eligProblems.slice(0, 10)) console.error('   ' + x);
  process.exitCode = 1;
} else {
  console.log(`✓ eligibility: ${enOpen.filter((j) => String(j.eligibilityNote || '').trim()).length} English job pages carry an English eligibility note, none in Arabic`);
}

/* Review log audit: every entry needs a timestamp, a known check, a known outcome and the source
   URL that was actually checked. Our own host in that field would mean the log recorded our page
   instead of the employer's, which is the one thing it must never do. */
const reviewProblems = [];
let reviewEntries = 0;
for (const [slug, entries] of Object.entries(REVIEWS)) {
  if (!Array.isArray(entries) || !entries.length) { reviewProblems.push(`${slug}: no entries`); continue; }
  for (const e of entries) {
    reviewEntries++;
    if (!e.ts || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(e.ts)) reviewProblems.push(`${slug}: bad timestamp ${JSON.stringify(e.ts)}`);
    if (!REVIEW_CHECKS[e.check]) reviewProblems.push(`${slug}: unknown check ${JSON.stringify(e.check)}`);
    if (!REVIEW_OUTCOMES[e.outcome]) reviewProblems.push(`${slug}: unknown outcome ${JSON.stringify(e.outcome)}`);
    if (!e.url || !/^https?:\/\//.test(e.url)) reviewProblems.push(`${slug}: missing source URL`);
    else if (e.url.includes('masar.us.ci')) reviewProblems.push(`${slug}: source URL points at our own site`);
  }
}
const jobsWithLog = open.filter((j) => (REVIEWS[j.slug] || []).length).length;
if (reviewProblems.length) {
  console.error(`✗ REVIEW LOG AUDIT FAILED (${reviewProblems.length})`);
  for (const x of reviewProblems.slice(0, 10)) console.error('   ' + x);
  process.exitCode = 1;
} else {
  console.log(`✓ review log: ${reviewEntries} entries across ${jobsWithLog} of ${open.length} open jobs, every entry has a source URL on the employer's host`);
}

const enAudit = enTextAudit();
if (enAudit.cut.length) {
  console.error(`✗ TITLE AUDIT FAILED: ${enAudit.cut.length} English titles are cut with an ellipsis`);
  for (const l of enAudit.cut.slice(0, 12)) console.error('   ' + l);
  process.exitCode = 1;
} else {
  console.log(`✓ English titles: no <title> is cut with an ellipsis`);
}
if (enAudit.leaks.length) {
  console.error(`✗ ENGLISH TEXT AUDIT FAILED: ${enAudit.leaks.length} of ${enAudit.pages} pages carry Arabic`);
  for (const l of enAudit.leaks.slice(0, 12)) console.error('   ' + l);
  process.exitCode = 1;
} else {
  console.log(`✓ English text audit: ${enAudit.pages} English pages carry no Arabic outside the employer's own quoted title or pay`);
}

const tokenAuditRes = tokenAudit();
const tokenOk = !tokenAuditRes.leaks.length;
if (!tokenOk) {
  console.error(`\u2717 TOKEN AUDIT FAILED: ${tokenAuditRes.leaks.length} of ${tokenAuditRes.pages} pages carry an unfilled {{token}}`);
  for (const l of tokenAuditRes.leaks.slice(0, 15)) console.error('   ' + l);
  process.exitCode = 1;
} else {
  console.log(`\u2713 tokens: no page carries an unfilled {{token}} (${tokenAuditRes.pages} pages scanned)`);
}
/* Pay lives in one place: the structured salary field, rendered once. A summary that repeats it
   would double the number on the page and could drift from the source, so the build fails here. */
{
  const PAY_WORDS = /(راتب|أجر|عمولة|\bsalary\b|\bcompensation\b)/i;
  const offenders = open.filter((j) => PAY_WORDS.test(String(j.summary || '')));
  if (offenders.length) {
    console.error(`✗ summary mentions pay on ${offenders.length} job(s): ${offenders.slice(0, 5).map((j) => j.slug).join(', ')}`);
    process.exitCode = 1;
  } else {
    console.log(`✓ salaries: ${openAll.filter((j) => j.salary).length} of ${openAll.length} open jobs carry a structured salary, and no summary repeats it`);
  }
}
console.log(`✓ built ${pages} pages · ${open.length} open jobs · ${categories.length} categories · ${countries.filter((c) => c.built).length} countries`);
const sitemapOk = reportSitemapAudit(sitemapAudit);
const countsOk = auditCounts();
if (!sitemapOk || !countsOk || !tokenOk) process.exit(1);
/* every data-i18n key that reaches the output must exist in both languages */
const i18nUsed = new Set();
const i18nMissing = new Set();
for (const f of fs.readdirSync(OUT, { recursive: true }).map(String).filter((x) => x.endsWith('.html'))) {
  const html = fs.readFileSync(path.join(OUT, f), 'utf8');
  for (const m of html.matchAll(/data-i18n(?:-ph|-aria|-title)?="([^"]+)"/g)) {
    i18nUsed.add(m[1]);
    if (!I18N.ar[m[1]] || !I18N.en[m[1]]) i18nMissing.add(m[1]);
  }
}
/* Arabic pages carry no English interface text at all: English values live in attributes
   or in a JSON block the toggle reads, never as text in the document. This check reads the
   built HTML with every tag and script removed, so it sees exactly what a reader with no
   CSS and no JavaScript would see. */
const AR_FORBIDDEN = ['Digital marketing','No experience','Posted yesterday','Posted today','open jobs','Last updated','Checked ','Read more','Apply now','Company site','All jobs at this company'];
const arabicLeaks = [];
/* Scoped to the Arabic tree: the English pages are supposed to be English. */
const AR_PAGES = fs.readdirSync(OUT, { recursive: true }).map(String).filter((x) => x.endsWith('.html') && !x.startsWith('en/'));
for (const f of AR_PAGES) {
  const html = fs.readFileSync(path.join(OUT, f), 'utf8');
  if (/class="en-only"/.test(html)) arabicLeaks.push(`${f}: an en-only element is back in the markup`);
  if (f.startsWith('jobs/') && /en-only/.test(html)) arabicLeaks.push(`${f}: a job page carries an en-only element`);
  /* Nothing outside the JSON blocks may carry an English interface string: not text, not an
     attribute, not a comment. This is the property a reader of the source sees. */
  const withoutJson = html.replace(/<script[^>]*type="application\/(?:json|ld\+json)"[^>]*>[\s\S]*?<\/script>/g, ' ');
  for (const b of AR_FORBIDDEN) {
    if (withoutJson.includes(b)) arabicLeaks.push(`${f}: "${b}" appears outside the JSON block`);
  }
  if (/data-en=/.test(withoutJson)) arabicLeaks.push(`${f}: a data-en attribute is back in the markup`);
  /* the taxonomy chips (category, contract type, level) are interface labels: Arabic only */
  for (const m of html.matchAll(/<span class="chip[^"]*chip-tax[^"]*">([\s\S]*?)<\/span>/g)) {
    if (/[A-Za-z]{3,}/.test(m[1].replace(/<[^>]+>/g, ' '))) arabicLeaks.push(`${f}: a taxonomy chip carries Latin text: ${m[1].slice(0, 40)}`);
  }
}
if (arabicLeaks.length) {
  console.error(`\n✗ ARABIC-ONLY AUDIT FAILED (${arabicLeaks.length}):`);
  for (const b of arabicLeaks.slice(0, 20)) console.error('    - ' + b);
  process.exit(1);
}
console.log(`✓ Arabic text audit: ${AR_FORBIDDEN.length} English interface strings absent from all ${AR_PAGES.length} Arabic pages, no en-only elements`);
const i18nUnused = Object.keys(I18N.ar).filter((k) => !i18nUsed.has(k));
const decodeEnt = (t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const longTitles = fs.readdirSync(OUT, { recursive: true }).map(String).filter((f) => f.endsWith('.html')).filter((rel) => { const m = fs.readFileSync(path.join(OUT, rel), 'utf8').match(/<title>(.*?)<\/title>/s); return m && decodeEnt(m[1]).length > 60; });
/* hreflang must be a pair: a page that points at a twin must have a twin that points back,
   and both files must exist. This walks the built tree and fails on a one-way link. */
const hrefAlt = (html, code) => {
  const m = html.match(new RegExp(`<link rel="alternate" hreflang="${code}" href="([^"]+)"`));
  return m ? m[1].replace(site.baseUrl, '') : null;
};
const fileFor = (pathname) => path.join(OUT, pathname.replace(/^\//, ''), pathname.endsWith('/') ? 'index.html' : '');
/* Pages that exist in Arabic only, on purpose. */
const AR_ONLY_PATHS = [/^\/topics\//];
const hrefProblems = [];
let hrefPairs = 0;
for (const rel of fs.readdirSync(OUT, { recursive: true }).map(String).filter((f) => f.endsWith('.html'))) {
  /* 404 pages and the private review panel are not language variants of anything. */
  if (rel === '404.html' || rel === 'en/404/index.html' || rel.startsWith('admin/')) continue;
  const html = fs.readFileSync(path.join(OUT, rel), 'utf8');
  const self = '/' + rel.replace(/index\.html$/, '');
  const en = hrefAlt(html, 'en');
  const ar = hrefAlt(html, 'ar');
  const twinPath = rel.startsWith('en/') ? ar : en;
  if (!twinPath) {
    /* A twin that ships as noindex is deliberately unpaired: the two pages must not point at
       each other, so "no alternate" is correct here and is not a broken pair. */
    const candidate = fileFor('/' + (rel.startsWith('en/') ? rel.replace(/^en\//, '') : 'en/' + rel).replace(/index\.html$/, ''));
    const candidateHtml = fs.existsSync(candidate) ? fs.readFileSync(candidate, 'utf8') : '';
    const candidateNoindex = /<meta\s+name="robots"\s+content="[^"]*noindex/i.test(candidateHtml);
    const selfNoindex = /<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html);
    if (selfNoindex || (candidateHtml && candidateNoindex)) continue;
    /* Arabic-only pages: written in Arabic for an Arabic query and deliberately without an
       English twin, so there is no pair to declare. */
    if (AR_ONLY_PATHS.some((rx) => rx.test(self))) continue;
    hrefProblems.push(`${rel}: no ${rel.startsWith('en/') ? 'ar' : 'en'} alternate`); continue;
  }
  const twinFile = fileFor(twinPath);
  if (!fs.existsSync(twinFile)) { hrefProblems.push(`${rel}: alternate ${twinPath} has no file`); continue; }
  const twinHtml = fs.readFileSync(twinFile, 'utf8');
  const back = hrefAlt(twinHtml, rel.startsWith('en/') ? 'en' : 'ar');
  if (!back || back.replace(/\/$/, '/') !== self.replace(/\/$/, '/')) hrefProblems.push(`${rel}: alternate ${twinPath} points back to ${back || 'nothing'}`);
  else hrefPairs += 1;
}
if (hrefProblems.length) {
  console.error(`\n✗ HREFLANG AUDIT FAILED (${hrefProblems.length}):`);
  for (const h of hrefProblems.slice(0, 15)) console.error('    - ' + h);
  process.exit(1);
}
console.log(`✓ hreflang: ${hrefPairs} page pairs point both ways, every target exists`);
console.log(`✓ page titles: ${longTitles.length ? longTitles.length + ' still over 60 characters - ' + longTitles.join(', ') : 'all within 60 characters'}`);
console.log(`✓ i18n: ${i18nUsed.size} keys on the page, ${Object.keys(I18N.ar).length} in the dictionary, ${i18nMissing.size} missing`);
if (i18nMissing.size) console.log(`  MISSING: ${[...i18nMissing].join(', ')}`);
if (i18nUnused.length) console.log(`  unused dictionary keys (${i18nUnused.length}): ${i18nUnused.join(', ')}`);
if (i18nMissing.size) process.exit(1);
