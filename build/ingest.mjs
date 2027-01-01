#!/usr/bin/env node
/**
 * يجمع مرشحين من لوحات التوظيف الرسمية (Ashby / Greenhouse / Lever / Workable / SmartRecruiters)،
 * يفلتر: عن بعد + أهلية تشمل مصر/الخليج أو عالمية، يزيل التكرار، يتحقق من الرابط، ويكتب النتيجة في /tmp.
 * التشغيل: node build/ingest.mjs [--out /tmp/ingest.json] [--limit 2000]
 * لا ينشر شيئاً: الكتابة في data/jobs تبقى يدوية بعد كتابة المحتوى العربي.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : '/tmp/ingest.json';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const sources = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/sources.json'), 'utf8'));
const existing = fs.readdirSync(path.join(ROOT, 'data/jobs')).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/jobs', f), 'utf8')));

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ').trim();
const slugify = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);

const ARAB = /egypt|saudi|uae|united arab emirates|qatar|kuwait|bahrain|oman|jordan|lebanon|iraq|morocco|algeria|tunisia|libya|sudan|yemen|palestine|syria|gulf|mena|middle east/i;
const OPEN_WIDE = /worldwide|world wide|anywhere|global|emea|africa|remote$/i;
const CLOSED_REGION = /\b(us only|usa only|united states only|canada only|americas|apac|australia|new zealand|india|japan|korea|singapore|europe only|uk only|germany|france|poland|brazil|latam|philippines)\b/i;

// نطاق ساعات زمنية في نص الموقع (زي "UTC-3 to UTC+3"): بنقبله بس لو UTC+2 (توقيت مصر) جوّاه.
function tzBand(l) {
  const m = [...l.matchAll(/(?:utc|gmt)\s*([+-]\s*\d{1,2})/gi)].map((x) => Number(String(x[1]).replace(/\s+/g, '')));
  if (m.length < 2) return null;
  const lo = Math.min(...m); const hi = Math.max(...m);
  return { lo, hi, includes: lo <= 2 && 2 <= hi };
}

function classify(loc) {
  const l = (loc || '').trim();
  if (!l) return { verdict: 'review', why: 'no location stated' };
  const wide = OPEN_WIDE.test(l);
  const arab = ARAB.test(l);
  const band = tzBand(l);
  const closed = CLOSED_REGION.test(l) && !arab && !/worldwide|anywhere|global/i.test(l);
  if (closed) return { verdict: 'reject', why: 'region excludes Egypt: ' + l };
  if (wide || arab) return { verdict: 'accept', why: l };
  if (band && band.includes) return { verdict: 'accept', why: 'timezone band includes UTC+2: ' + l };
  if (band && !band.includes) return { verdict: 'reject', why: 'timezone band excludes UTC+2: ' + l };
  return { verdict: 'review', why: l };
}

async function jget(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(url + ' -> ' + res.status);
  return res.json();
}

async function fromAshby(token) {
  const d = await jget(`https://api.ashbyhq.com/posting-api/job-board/${token}`);
  return (d.jobs || []).map((j) => ({
    source: 'ashby', board: token, title: j.title, company: token, location: j.location || '',
    url: j.jobUrl, posted: (j.publishedAt || '').slice(0, 10), type: j.employmentType || '',
    text: (j.descriptionPlain || j.descriptionHtml || '').replace(/<[^>]+>/g, ' ').slice(0, 20000),
  }));
}
async function fromGreenhouse(token) {
  const d = await jget(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs`);
  return (d.jobs || []).map((j) => ({
    source: 'greenhouse', board: token, title: j.title, company: token,
    location: (j.location && j.location.name) || '', url: j.absolute_url,
    posted: (j.first_published || j.updated_at || '').slice(0, 10), type: '', text: '',
  }));
}
async function fromLever(token) {
  const d = await jget(`https://api.lever.co/v0/postings/${token}?mode=json`);
  return (d || []).map((j) => ({
    source: 'lever', board: token, title: j.text, company: token,
    location: (j.categories && j.categories.location) || '', url: j.hostedUrl,
    posted: j.createdAt ? new Date(j.createdAt).toISOString().slice(0, 10) : '', type: (j.categories && j.categories.commitment) || '',
    text: (j.descriptionPlain || '').slice(0, 20000),
  }));
}
async function fromWorkable(account) {
  const d = await jget(`https://apply.workable.com/api/v1/widget/accounts/${account}?details=true`);
  return (d.jobs || []).map((j) => ({
    source: 'workable', board: account, title: j.title, company: account,
    location: [j.city, j.country, j.telecommuting ? 'Remote' : ''].filter(Boolean).join(', '),
    url: `https://apply.workable.com/${account}/j/${j.shortcode}/`,
    posted: (j.published_on || j.created_at || '').slice(0, 10), type: j.employment_type || '',
    text: (j.description || '').replace(/<[^>]+>/g, ' ').slice(0, 20000),
  }));
}

const fetchers = { ashby: fromAshby, greenhouse: fromGreenhouse, lever: fromLever, workable: fromWorkable };
const raw = [];
const errors = [];
for (const [kind, tokens] of Object.entries(sources)) {
  const fn = fetchers[kind];
  if (!fn) continue;
  for (const token of tokens) {
    try {
      const rows = await fn(token);
      raw.push(...rows.map((r) => ({ ...r, kind })));
    } catch (e) { errors.push(String(e.message || e)); }
  }
}

// التكرار: نفس رابط التقديم، أو نفس الشركة + نفس العنوان
const seenUrl = new Set(); const seenCT = new Set();
for (const j of existing) { seenUrl.add(norm(j.applyUrl)); seenCT.add(norm(j.company) + '|' + norm(j.titleEn)); }
const stats = { fetched: raw.length, accept: 0, review: 0, reject: 0, dup: 0, dead: 0 };
const accepted = []; const review = [];
const rejReasons = {};
for (const j of raw) {
  const c = classify(j.location);
  if (c.verdict === 'reject') { stats.reject++; rejReasons[c.why.slice(0, 40)] = (rejReasons[c.why.slice(0, 40)] || 0) + 1; continue; }
  const key = norm(j.url); const ct = norm(j.company) + '|' + norm(j.title);
  if (seenUrl.has(key) || seenCT.has(ct)) { stats.dup++; continue; }
  seenUrl.add(key); seenCT.add(ct);
  const rec = { ...j, eligibilityWhy: c.why, slug: slugify((j.company || '') + '-' + (j.title || '')) };
  if (c.verdict === 'review') { stats.review++; review.push(rec); } else { stats.accept++; accepted.push(rec); }
}

// فحص الرابط للمقبولين فقط (حتى لا نضرب مئات الصفحات بلا داعي)
async function checkLink(url) {
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'follow' });
    return res.status;
  } catch { return 0; }
}
const checked = [];
const QUEUE = accepted.slice();
async function worker() {
  while (QUEUE.length) {
    const rec = QUEUE.shift();
    const status = await checkLink(rec.url);
    rec.linkStatus = status;
    const blocked = [0, 401, 403, 405, 429].includes(status) || status >= 500;
    if (status >= 200 && status < 400) checked.push(rec);
    else if (blocked) { rec.linkBlocked = true; checked.push(rec); stats.blocked = (stats.blocked || 0) + 1; }
    else stats.dead++;
  }
}
await Promise.all(Array.from({ length: 10 }, worker));
// سقف لكل شركة حتى لا تهيمن شركة واحدة على المخزون
const CAP = args.includes('--cap') ? Number(args[args.indexOf('--cap') + 1]) : 12;
const perBoard = {};
const capped = [];
for (const rec of checked.sort((a, b) => (b.posted || '').localeCompare(a.posted || ''))) {
  perBoard[rec.board] = (perBoard[rec.board] || 0) + 1;
  if (perBoard[rec.board] <= CAP) capped.push(rec);
}
stats.capped = capped.length;
fs.writeFileSync(OUT, JSON.stringify({ stats, perBoard, errors, accepted: capped, review: review.slice(0, 300), rejectSample: rejReasons }, null, 1));
console.log(JSON.stringify({ ...stats, boards: Object.values(sources).flat().length, errors: errors.slice(0, 5), out: OUT }, null, 1));
