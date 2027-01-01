#!/usr/bin/env node
/* Ask each job's own source for the pay data and the location facts it publishes, and write
   them into data/jobs/*.json. Dry run by default: --write is needed to touch the data files.
   Sources: Greenhouse (pay_transparency), Ashby (includeCompensation), Lever, Workable, and
   the posting page itself as a last resort. Nothing is converted or estimated. */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = '/downloads/fibeitak';
const JOBS = path.join(ROOT, 'data/jobs');
const CACHE = '/tmp/masar-src';
const WRITE = process.argv.includes('--write');
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7);
fs.mkdirSync(CACHE, { recursive: true });

const UA = 'Mozilla/5.0 (compatible; MasarBot/1.0; +https://masar.us.ci/about/)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, key, tries = 3) {
  const f = path.join(CACHE, key.replace(/[^a-z0-9._-]+/gi, '_').slice(0, 150));
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json,text/html' }, signal: AbortSignal.timeout(30000) });
      const text = await r.text();
      if (r.ok) { const out = { status: r.status, body: text }; fs.writeFileSync(f, JSON.stringify(out)); return out; }
      if (r.status === 404) { const out = { status: 404, body: text }; fs.writeFileSync(f, JSON.stringify(out)); return out; }
      if (i === tries - 1) return { status: r.status, body: text };
      await sleep(1200 * (i + 1));
    } catch (e) {
      if (i === tries - 1) return { status: 0, body: '', error: String(e) };
      await sleep(1500 * (i + 1));
    }
  }
  return { status: 0, body: '' };
}
const jparse = (res) => { try { return JSON.parse(res.body); } catch { return null; } };
const strip = (h) => String(h || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

/* ---------- money ---------- */
const SYM = { USD: '$', EUR: '€', GBP: '£', EGP: 'ج.م', SAR: 'ر.س', AED: 'د.إ', CAD: 'C$', AUD: 'A$', INR: '₹', BRL: 'R$', PLN: 'zł', CHF: 'CHF', SEK: 'kr', ZAR: 'R', NGN: '₦', KES: 'KSh', JPY: '¥' };
const PERIOD_AR = { YEAR: 'سنوياً', MONTH: 'شهرياً', HOUR: 'في الساعة', DAY: 'يومياً', WEEK: 'أسبوعياً', PIECE: 'لكل قطعة', CONTRACT: 'لكل عقد' };
const PERIOD_EN = { YEAR: 'a year', MONTH: 'a month', HOUR: 'an hour', DAY: 'a day', WEEK: 'a week', PIECE: 'per piece', CONTRACT: 'per contract' };
const normPeriod = (p) => { const s = String(p || '').toUpperCase(); if (/YEAR|ANNUAL/.test(s)) return 'YEAR'; if (/MONTH/.test(s)) return 'MONTH'; if (/HOUR/.test(s)) return 'HOUR'; if (/DAY/.test(s)) return 'DAY'; if (/WEEK/.test(s)) return 'WEEK'; if (/PIECE|PROJECT/.test(s)) return 'PIECE'; return null; };
const nf = (n) => Math.round(n).toLocaleString('en-US');
const money = (v, cur) => (SYM[cur] ? (cur === 'USD' || cur === 'EUR' || cur === 'GBP' ? SYM[cur] : SYM[cur] + ' ') : cur + ' ') + nf(v);

function rangeText(min, max, cur, period, noteAr, noteEn) {
  const per = PERIOD_AR[period] || '';
  const perEn = PERIOD_EN[period] || '';
  let ar, en;
  if (Number.isFinite(min) && Number.isFinite(max) && min !== max) {
    ar = `${money(min, cur)} – ${money(max, cur)} ${per}`.trim();
    en = `${money(min, cur)} – ${money(max, cur)} ${perEn}`.trim();
  } else {
    const v = Number.isFinite(min) ? min : max;
    ar = `${money(v, cur)} ${per}`.trim();
    en = `${money(v, cur)} ${perEn}`.trim();
  }
  if (noteAr) ar += ` (${noteAr})`;
  if (noteEn) en += ` (${noteEn})`;
  return { ar: ar.replace(/\s+/g, ' '), en: en.replace(/\s+/g, ' ') };
}

const COUNTRY_AR = { 'united states': 'الولايات المتحدة', 'us': 'الولايات المتحدة', 'usa': 'الولايات المتحدة', 'canada': 'كندا', 'united kingdom': 'المملكة المتحدة', 'uk': 'المملكة المتحدة', 'germany': 'ألمانيا', 'france': 'فرنسا', 'india': 'الهند', 'ireland': 'أيرلندا', 'australia': 'أستراليا', 'netherlands': 'هولندا', 'singapore': 'سنغافورة', 'japan': 'اليابان', 'brazil': 'البرازيل', 'poland': 'بولندا', 'spain': 'إسبانيا', 'italy': 'إيطاليا', 'egypt': 'مصر', 'uae': 'الإمارات', 'united arab emirates': 'الإمارات', 'saudi arabia': 'السعودية', 'south africa': 'جنوب أفريقيا', 'nigeria': 'نيجيريا', 'kenya': 'كينيا', 'switzerland': 'سويسرا', 'sweden': 'السويد', 'denmark': 'الدنمارك', 'norway': 'النرويج', 'israel': 'إسرائيل', 'turkey': 'تركيا', 'mexico': 'المكسيك', 'argentina': 'الأرجنتين', 'colombia': 'كولومبيا', 'portugal': 'البرتغال', 'belgium': 'بلجيكا', 'austria': 'النمسا', 'new zealand': 'نيوزيلندا', 'czech republic': 'التشيك', 'romania': 'رومانيا', 'ukraine': 'أوكرانيا', 'pakistan': 'باكستان', 'bangladesh': 'بنغلاديش', 'philippines': 'الفلبين', 'indonesia': 'إندونيسيا', 'malaysia': 'ماليزيا', 'vietnam': 'فيتنام', 'china': 'الصين', 'hong kong': 'هونغ كونغ', 'korea': 'كوريا الجنوبية', 'south korea': 'كوريا الجنوبية', 'taiwan': 'تايوان', 'jordan': 'الأردن', 'lebanon': 'لبنان', 'morocco': 'المغرب', 'tunisia': 'تونس', 'algeria': 'الجزائر', 'qatar': 'قطر', 'kuwait': 'الكويت', 'bahrain': 'البحرين', 'oman': 'عُمان', 'iraq': 'العراق' };
function countryAr(name) {
  const k = String(name || '').toLowerCase().trim();
  if (COUNTRY_AR[k]) return COUNTRY_AR[k];
  for (const [key, val] of Object.entries(COUNTRY_AR)) if (k.includes(key)) return val;
  return null;
}
function residencyNote(title, blurb) {
  const t = `${title || ''} ${blurb ? strip(blurb).slice(0, 400) : ''}`;
  const m = t.match(/for (?:residents of |candidates (?:based|located) in |those based in )?(?:the )?([A-Z][A-Za-z .]+?)(?: only|\.|,| salary|$)/);
  const raw = (m && m[1]) || t;
  for (const [en, ar] of Object.entries(COUNTRY_AR)) {
    if (new RegExp(`\\b${en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(raw)) {
      if (en === 'us' || en === 'usa' || en === 'united states') return { ar: 'نطاق راتب مقيمي الولايات المتحدة', en: 'United States salary range' };
      return { ar: `نطاق راتب مقيمي ${ar}`, en: `${en.replace(/\b\w/g, (c) => c.toUpperCase())} salary range` };
    }
  }
  return null;
}


const CITY_COUNTRY = { 'madrid':'Spain','london':'United Kingdom','lisbon':'Portugal','berlin':'Germany','munich':'Germany','paris':'France','amsterdam':'Netherlands','dublin':'Ireland','warsaw':'Poland','krakow':'Poland','barcelona':'Spain','rome':'Italy','milan':'Italy','zurich':'Switzerland','stockholm':'Sweden','copenhagen':'Denmark','oslo':'Norway','helsinki':'Finland','vienna':'Austria','brussels':'Belgium','prague':'Czech Republic','budapest':'Hungary','bucharest':'Romania','sofia':'Bulgaria','athens':'Greece','istanbul':'Turkey','tel aviv':'Israel','dubai':'United Arab Emirates','abu dhabi':'United Arab Emirates','riyadh':'Saudi Arabia','jeddah':'Saudi Arabia','doha':'Qatar','cairo':'Egypt','alexandria':'Egypt','amman':'Jordan','beirut':'Lebanon','casablanca':'Morocco','tunis':'Tunisia','algiers':'Algeria','lagos':'Nigeria','nairobi':'Kenya','accra':'Ghana','johannesburg':'South Africa','cape town':'South Africa','new york':'United States','san francisco':'United States','seattle':'United States','austin':'United States','boston':'United States','chicago':'United States','denver':'United States','los angeles':'United States','toronto':'Canada','vancouver':'Canada','montreal':'Canada','mexico city':'Mexico','sao paulo':'Brazil','buenos aires':'Argentina','bogota':'Colombia','santiago':'Chile','lima':'Peru','bangalore':'India','bengaluru':'India','mumbai':'India','delhi':'India','hyderabad':'India','pune':'India','singapore':'Singapore','tokyo':'Japan','seoul':'South Korea','shanghai':'China','beijing':'China','hong kong':'Hong Kong','sydney':'Australia','melbourne':'Australia','auckland':'New Zealand','jakarta':'Indonesia','kuala lumpur':'Malaysia','manila':'Philippines','bangkok':'Thailand','ho chi minh city':'Vietnam','hanoi':'Vietnam','karachi':'Pakistan','lahore':'Pakistan','dhaka':'Bangladesh','tbilisi':'Georgia','yerevan':'Armenia','kyiv':'Ukraine','kiev':'Ukraine','belgrade':'Serbia','zagreb':'Croatia','ljubljana':'Slovenia','bratislava':'Slovakia','vilnius':'Lithuania','riga':'Latvia','tallinn':'Estonia','reykjavik':'Iceland','luxembourg':'Luxembourg','malta':'Malta','limassol':'Cyprus','nicosia':'Cyprus' };
function countriesInText(text) {
  const t = String(text || '').toLowerCase();
  const found = new Set();
  for (const [key] of Object.entries(COUNTRY_AR)) {
    if (key.length < 3) continue;
    if (new RegExp(`(^|[^a-z])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(t)) found.add(COUNTRY_AR[key] && Object.entries(COUNTRY_AR).find(([k, v]) => v === COUNTRY_AR[key] && k === key)?.[0] ? key : key);
  }
  for (const [city, country] of Object.entries(CITY_COUNTRY)) {
    if (new RegExp(`(^|[^a-z])${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(t)) found.add(country);
  }
  return [...new Set(found)];
}
const COUNTRY_CANON = { 'us':'United States','usa':'United States','united states':'United States','uk':'United Kingdom','uae':'United Arab Emirates','korea':'South Korea','south korea':'South Korea' };
function canon(list) { return [...new Set(list.map((c) => { const k = String(c).toLowerCase().trim(); return COUNTRY_CANON[k] || c; }))]; }

/* ---------- eligibility ---------- */
const ANYWHERE_RE = /\b(anywhere(?: in the world)?|worldwide|world-wide|globally remote|remote worldwide|fully remote worldwide|work from anywhere|global remote)\b/i;
const PLAIN_REMOTE_RE = /\bremote\b/i;

const REGION_RE = /\b(emea|apac|amer|latam|europe|africa|asia|middle east|mena|north america|south america)\b/i;
function classify(job, locText, descText, countryList) {
  const loc = String(locText || '');
  const named = canon([...(countryList || []).filter(Boolean), ...countriesInText(loc)]);
  const anywhereInLoc = /\b(anywhere|worldwide|world-wide|global)\b/i.test(loc);
  if (anywhereInLoc) return { scope: 'worldwide', countries: ['Worldwide'] };
  if (named.length) return { scope: named.length > 1 ? 'countries' : 'country', countries: named };
  if (ANYWHERE_RE.test(descText.slice(0, 4000))) return { scope: 'worldwide', countries: ['Worldwide'] };
  if (!loc) return null;                       // no evidence either way: leave the record alone
  if (REGION_RE.test(loc)) return { scope: 'region', countries: [], regionOnly: loc };
  return { scope: 'remote-unspecified', countries: [] };
}

/* ---------- providers ---------- */
function parseUrl(u) {
  try {
    const url = new URL(u);
    const h = url.hostname;
    let m;
    if ((m = h.match(/greenhouse\.io$/)) && (m = url.pathname.match(/^\/([^/]+)\/jobs\/(\d+)/))) return { kind: 'greenhouse', board: m[1], id: m[2], eu: h.startsWith('job-boards.eu') };
    if (h === 'jobs.ashbyhq.com' && (m = url.pathname.match(/^\/([^/]+)\/([0-9a-f-]{36})/))) return { kind: 'ashby', board: m[1], id: m[2] };
    if (h === 'jobs.lever.co' && (m = url.pathname.match(/^\/([^/]+)\/([0-9a-f-]{36})/))) return { kind: 'lever', board: m[1], id: m[2] };
    if (h === 'apply.workable.com' && (m = url.pathname.match(/^\/([^/]+)\/j\/([A-Z0-9]+)/))) return { kind: 'workable', board: m[1], id: m[2] };
    return { kind: 'page', url: u };
  } catch { return { kind: 'page', url: u }; }
}

async function greenhouseJob(board, id, eu) {
  const host = 'boards-api.greenhouse.io'; // the US API also serves EU-hosted boards
  const res = await get(`https://${host}/v1/boards/${board}/jobs/${id}?pay_transparency=true`, `gh-${board}-${id}`);
  return jparse(res);
}
async function ashbyBoard(board) {
  const res = await get(`https://api.ashbyhq.com/posting-api/job-board/${board}?includeCompensation=true`, `ashby-${board}`);
  return jparse(res);
}
async function leverBoard(board) {
  const res = await get(`https://api.lever.co/v0/postings/${board}?mode=json`, `lever-${board}`);
  return jparse(res);
}

function payFromGreenhouse(j) {
  const ranges = j.pay_input_ranges || [];
  if (!ranges.length) return null;
  const r = ranges[0];
  const cur = r.currency_type || 'USD';
  const min = r.min_cents != null ? r.min_cents / 100 : null;
  const max = r.max_cents != null ? r.max_cents / 100 : null;
  const note = residencyNote(r.title, r.blurb);
  const t = rangeText(min, max, cur, 'YEAR', note && note.ar, note && note.en);
  return { min, max, currency: cur, period: 'YEAR', text: t.ar, textEn: t.en, source: 'greenhouse pay_input_ranges', rangeTitle: r.title || null, residency: note ? note.en : null };
}
function payFromAshby(j) {
  const comp = j.compensation;
  if (!comp) return null;
  const comps = comp.summaryComponents || (comp.compensationTiers || []).flatMap((t) => t.components || []);
  const sal = comps.find((c) => /salary/i.test(c.compensationType || '')) || comps[0];
  if (!sal) return null;
  const cur = sal.currencyCode || 'USD';
  const period = normPeriod(sal.interval) || 'YEAR';
  const min = sal.minValue, max = sal.maxValue;
  if (min == null && max == null) return null;
  const t = rangeText(min, max, cur, period);
  return { min, max, currency: cur, period, text: t.ar, textEn: t.en, source: 'ashby compensation' };
}
function payFromLever(p) {
  const s = p.salaryRange;
  if (!s) return null;
  const cur = s.currency || 'USD';
  const period = normPeriod(s.interval) || 'YEAR';
  const t = rangeText(s.min, s.max, cur, period);
  return { min: s.min, max: s.max, currency: cur, period, text: t.ar, textEn: t.en, source: 'lever salaryRange' };
}
function payFromJsonLd(html) {
  const out = [];
  const re = /<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) { try { out.push(JSON.parse(m[1])); } catch {} }
  for (const o of out) {
    const arr = Array.isArray(o) ? o : (o['@graph'] || [o]);
    for (const node of arr) {
      if (!node || !/JobPosting/.test(String(node['@type']))) continue;
      const b = node.baseSalary;
      const v = b && (b.value || b);
      if (!v) continue;
      const min = Number(v.minValue ?? v.value ?? NaN);
      const max = Number(v.maxValue ?? v.minValue ?? v.value ?? NaN);
      const cur = b.currency || v.currency || 'USD';
      const period = normPeriod(v.unitText) || 'YEAR';
      if (!Number.isFinite(min) && !Number.isFinite(max)) continue;
      const t = rangeText(Number.isFinite(min) ? min : max, Number.isFinite(max) ? max : min, cur, period);
      return { min: Number.isFinite(min) ? min : null, max: Number.isFinite(max) ? max : null, currency: cur, period, text: t.ar, textEn: t.en, source: 'JobPosting baseSalary on the posting page' };
    }
  }
  return null;
}
function payFromText(text) {
  if (!text) return null;
  const t = strip(text).slice(0, 20000);
  const patterns = [
    /\$\s?([\d,]{4,9})(?:\s?[-–—]\s?\$?\s?([\d,]{4,9}))?\s?(?:USD)?\s?(?:per year|a year|annually|\/yr|yearly)/i,
    /\$\s?([\d,]{2,9})\s?[-–—]\s?\$?\s?([\d,]{2,9})\s?(?:per hour|an hour|\/hr|hourly)/i,
    /([\d,]{4,9})\s?[-–—]\s?([\d,]{4,9})\s?(?:USD|EUR|GBP)\s?(?:per year|annually|a year)/i,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (m) {
      const min = Number(m[1].replace(/,/g, ''));
      const max = m[2] ? Number(m[2].replace(/,/g, '')) : min;
      if (!Number.isFinite(min)) continue;
      const cur = /\$|USD/i.test(m[0]) ? 'USD' : /EUR|€/.test(m[0]) ? 'EUR' : 'GBP';
      const period = /hour|hr/i.test(m[0]) ? 'HOUR' : 'YEAR';
      const rt = rangeText(min, max, cur, period);
      return { min, max, currency: cur, period, text: rt.ar, textEn: rt.en, source: 'salary stated in the ad text' };
    }
  }
  return null;
}

/* ---------- main ---------- */
const files = fs.readdirSync(JOBS).filter((f) => f.endsWith('.json'));
const jobs = files.map((f) => ({ f, j: JSON.parse(fs.readFileSync(path.join(JOBS, f), 'utf8')) })).filter(({ j }) => j.status === 'open');
const report = { total: jobs.length, fetched: 0, notFetched: [], salaryBefore: 0, salaryAfter: 0, gained: [], changedRange: [], worldwideBefore: 0, worldwideAfter: 0, leftWorldwide: [], errors: [] };
const ashbyCache = new Map(), leverCache = new Map();

const queue = jobs.filter(({ j }) => !ONLY || j.slug.includes(ONLY));
async function handle({ f, j }) {
  {
  if (j.salary) report.salaryBefore++;
  if (j.scope === 'worldwide') report.worldwideBefore++;
  const src = parseUrl(j.applyUrl || j.sourceUrl || '');
  let pay = null, locText = '', descText = '', countryList = [], fetched = false;

  try {
    if (src.kind === 'greenhouse') {
      const d = await greenhouseJob(src.board, src.id, src.eu);
      if (d && d.title) {
        fetched = true;
        locText = (d.location && d.location.name) || '';
        countryList = []; // offices are the employer's own locations, not who may apply
        descText = strip(d.content || '');
        pay = payFromGreenhouse(d);
        if (!pay) pay = payFromText(descText);
      }
    } else if (src.kind === 'ashby') {
      if (!ashbyCache.has(src.board)) ashbyCache.set(src.board, await ashbyBoard(src.board));
      const board = ashbyCache.get(src.board);
      const d = board && (board.jobs || []).find((x) => x.id === src.id);
      if (d) {
        fetched = true;
        locText = [d.location, ...(d.secondaryLocations || []).map((s) => s.location)].filter(Boolean).join(' · ');
        descText = strip(d.descriptionPlain || d.descriptionHtml || '');
        pay = payFromAshby(d) || payFromText(descText);
      }
    } else if (src.kind === 'lever') {
      if (!leverCache.has(src.board)) leverCache.set(src.board, await leverBoard(src.board));
      const board = leverCache.get(src.board);
      const d = Array.isArray(board) && board.find((x) => x.id === src.id);
      if (d) {
        fetched = true;
        locText = (d.categories && d.categories.location) || '';
        countryList = (d.countries || []);
        descText = strip(d.descriptionPlain || d.description || '');
        pay = payFromLever(d) || payFromText(descText);
      }
    } else {
      const res = await get(j.applyUrl || j.sourceUrl, `page-${j.slug}`);
      if (res.status === 200 && res.body) {
        fetched = true;
        descText = strip(res.body);
        pay = payFromJsonLd(res.body) || payFromText(descText);
        const m = res.body.match(/"jobLocation"[^}]*"addressLocality"\s*:\s*"([^"]+)"/);
        if (m) locText = m[1];
      }
    }
  } catch (e) {
    report.errors.push({ slug: j.slug, error: String(e).slice(0, 160) });
  }

  if (fetched) report.fetched++; else report.notFetched.push({ slug: j.slug, kind: src.kind, status: 'no source data' });
  const patch = {};
  if (pay && (!j.salary || !j.salary.text)) {
    patch.salary = { min: pay.min, max: pay.max, currency: pay.currency, period: pay.period, text: pay.text };
    if (pay.textEn) patch.salaryEn = pay.textEn;
    patch.salarySource = pay.source;
    if (pay.residency) patch.salaryResidency = pay.residency;
    if (pay.rangeTitle) patch.salaryRangeTitle = pay.rangeTitle;
  }
  // eligibility: only reclassify the ones currently marked worldwide, and only with evidence
  if (j.scope === 'worldwide' && fetched) {
    const c = classify(j, locText, descText, countryList);
    if (c && c.scope !== 'worldwide') {
      patch.scope = c.scope;
      patch.countries = c.countries;
      patch.eligibilityEvidence = { source: src.kind, location: locText || null, checkedOn: new Date().toISOString().slice(0, 10) };
      if (c.scope === 'remote-unspecified') {
        patch.locationAr = 'عن بعد (الدول غير محددة)';
        patch.locationEn = 'Remote (countries not stated)';
      }
      if (c.scope === 'region') {
        patch.locationAr = `عن بعد — ${c.regionOnly} (الدول المحددة غير مذكورة)`;
        patch.locationEn = `Remote — ${c.regionOnly} (countries not stated)`;
      }
    } else if (locText) {
      patch.eligibilityEvidence = { source: src.kind, location: locText, explicitAnywhere: true, checkedOn: new Date().toISOString().slice(0, 10) };
    }
  }

  if (patch.salary) report.gained.push({ slug: j.slug, text: patch.salary.text, source: patch.salarySource });
  if (patch.scope) report.leftWorldwide.push({ slug: j.slug, to: patch.scope, location: locText || null });
  if (Object.keys(patch).length && WRITE) {
    const updated = { ...j, ...patch };
    fs.writeFileSync(path.join(JOBS, f), JSON.stringify(updated, null, 2) + '\n');
  }
  if (WRITE) {
    if (patch.salary) report.salaryAfter++;
    else if (j.salary) report.salaryAfter++;
    if ((patch.scope || j.scope) === 'worldwide') report.worldwideAfter++;
  }
  }
}
for (let i = 0; i < queue.length; i += 6) await Promise.all(queue.slice(i, i + 6).map(handle));
fs.writeFileSync('/tmp/pay-report.json', JSON.stringify(report, null, 1));
console.log(JSON.stringify({ mode: WRITE ? 'WRITE' : 'DRY', total: report.total, salaryBefore: report.salaryBefore, gained: report.gained.length, worldwideBefore: report.worldwideBefore, leftWorldwide: report.leftWorldwide.length, errors: report.errors.length }, null, 1));
console.log('leftWorldwide sample:', JSON.stringify(report.leftWorldwide.slice(0, 8), null, 1));
console.log('gained sample:', JSON.stringify(report.gained.slice(0, 8), null, 1));
