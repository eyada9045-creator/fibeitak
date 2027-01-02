#!/usr/bin/env node
/**
 * كنس الإزالة كل ساعتين: يفحص روابط التقديم للوظائف المفتوحة، ويقفل أي وظيفة رجّع رابطها 404/410
 * أو صفحة إعلان مغلق. 403/429/5xx تُعد حجباً آلياً ولا تُقفل. التشغيل: node build/sweep.mjs [--close]
 *
 * بيكتب كمان تاريخ آخر فحص لرابط التقديم في data/linkcheck.json كل تشغيل،
 * وبيسجّل سطر في data/reviews/<slug>.json بس لما النتيجة تخرج عن ok (dead/blocked/changed).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const dir = path.join(ROOT, 'data/jobs');
const reviewsDir = path.join(ROOT, 'data/reviews');
const DO_CLOSE = process.argv.includes('--close');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const jobs = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))).filter((j) => j.status === 'open');

const parts = (d) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
}).formatToParts(d);
const now = new Date();
const g = (t) => parts(now).find((p) => p.type === t).value;
const offset = (new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', timeZoneName: 'longOffset' })
  .formatToParts(now).find((p) => p.type === 'timeZoneName').value || 'GMT+02:00').replace('GMT', '');
const STAMP = `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}:${g('second')}${offset}`;
const DAY = `${g('year')}-${g('month')}-${g('day')}`;

/* تبريد المضيف بين الجولات: نفس ملف data/board-backoff.json اللي بيستخدمه الإدخال، بمفاتيح
   host:<host>. المضيف اللي بيرد 429 بيتستثنى في الجولات الجاية لفترة بتتضاعف (٢ ثم ٤ ... حتى ٢٤
   ساعة)، ويرجع تلقائياً عند أول نجاح. الوظائف اللي بتتخطى كده بتتعدّ محجوبة وبتظهر في تقرير
   الجولة بعددها، عشان التبريد الطويل ما يخفيش تراكم وظائف غير مفحوصة. */
const backoffPath = path.join(ROOT, 'data/board-backoff.json');
let backoff = {};
try { backoff = JSON.parse(fs.readFileSync(backoffPath, 'utf8')); } catch { backoff = {}; }
const bootNow = Date.now();
const hostKey = (h) => `host:${h}`;
const backedOffUntil = (h) => {
  const st = backoff[hostKey(h)];
  return st && st.until && Date.parse(st.until) > bootNow ? st.until : null;
};
const bumpHost = (h) => {
  const k = hostKey(h);
  const strikes = ((backoff[k] && backoff[k].strikes) || 0) + 1;
  const hours = Math.min(2 ** Math.max(1, strikes), 24);
  backoff[k] = { strikes, hours, until: new Date(Date.now() + hours * 3600 * 1000).toISOString() };
};
const clearHost = (h) => { const k = hostKey(h); if (backoff[k]) delete backoff[k]; };

function logReview(slug, check, outcome, url, note) {
  fs.mkdirSync(reviewsDir, { recursive: true });
  const file = path.join(reviewsDir, `${slug}.json`);
  let rec = { slug, entries: [] };
  if (fs.existsSync(file)) {
    try { rec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { rec = { slug, entries: [] }; }
    if (!Array.isArray(rec.entries)) rec.entries = [];
  }
  rec.slug = slug;
  // سطر واحد لكل حالة: لو آخر سطر مسجّل هو نفس الفحص بنفس النتيجة، منكتبش سطر مكرر كل تشغيل.
  const last = rec.entries[rec.entries.length - 1];
  if (last && last.check === check && last.outcome === outcome && last.url === url && last.note === note) {
    fs.writeFileSync(file, JSON.stringify(rec, null, 2) + '\n');
    return;
  }
  rec.entries.push({ ts: STAMP, check, outcome, url, method: 'http', note });
  rec.entries.sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  fs.writeFileSync(file, JSON.stringify(rec, null, 2) + '\n');
}

// تنظيم الطلبات لكل مضيف: مهلة بين أي طلبين لنفس المضيف، ولو المضيف ردّ 429 نوقف ضربه
// لبقية التشغيل ونسجّل الباقي محجوباً (مش ميتاً). Workable على وجه الخصوص بيرفض الدفعات السريعة.
// المضيفات اللي بترفض الدفعات السريعة بتاخد مهلة أطول. باقي المضيفات مهلة قصيرة عشان الكنس
// كله يخلص في أقل من دقيقتين (وإلا التشغيل بيتقطع).
const HOST_GAP_MS = 250;
const HOST_GAP_OVERRIDE = new Map([['apply.workable.com', 1500], ['ats.rippling.com', 1500]]);
const gapFor = (host) => HOST_GAP_OVERRIDE.get(host) || HOST_GAP_MS;
const lastHit = new Map();
const throttled = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hostOf = (u) => { try { return new URL(u).host; } catch { return 'invalid'; } };
async function pacedGet(url) {
  const host = hostOf(url);
  if (throttled.has(host)) return { status: 429, body: '', skipped: true };
  const gap = gapFor(host);
  const since = Date.now() - (lastHit.get(host) || 0);
  if (since < gap) await sleep(gap - since);
  lastHit.set(host, Date.now());
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'follow' });
    const body = (await res.text()).slice(0, 300000);
    if (res.status === 429) { throttled.set(host, Date.now()); bumpHost(host); }
    else if (res.ok) clearHost(host);
    return { status: res.status, body };
  } catch {
    return { status: 0, body: '' };
  }
}

const dead = []; const blocked = [];
// بنفحص المضيفات بالتوازي (كل مضيف لوحده بالتسلسل مع المهل بتاعته)، عشان الكنس كله يخلص
// في وقت معقول مع نمو عدد الوظائف.
const byHost = new Map();
for (const j of jobs) {
  const h = hostOf(j.applyUrl);
  if (!byHost.has(h)) byHost.set(h, []);
  byHost.get(h).push(j);
}
const hostGroups = [...byHost.values()];
async function checkJob(j) {
  let status = 0, body = '', skipped = false;
  for (let i = 0; i < 2; i++) {
    const r = await pacedGet(j.applyUrl);
    status = r.status; body = r.body; skipped = Boolean(r.skipped);
    if (status === 429 || skipped) break;
    if (!(status === 0 || status >= 500) || i === 1) break;
    await sleep(2000);
  }
  if (status === 404 || status === 410) {
    dead.push(j.slug);
    logReview(j.slug, 'apply_link', 'dead', j.applyUrl, `HTTP ${status}`);
    return;
  }
  if (status === 0 || status === 401 || status === 403 || status === 405 || status === 429 || status >= 500) {
    blocked.push(j.slug);
    logReview(j.slug, 'apply_link', 'blocked', j.applyUrl,
      skipped ? 'host throttled this run (429 earlier), not re-requested'
        : status === 0 ? 'host refused the automated request' : `HTTP ${status}`);
    return;
  }
  const low = body.toLowerCase();
  const closedNotice = /no longer (available|accepting)|position (has been|is) filled|this job (is|has) (closed|expired)|vacancy is closed/.test(low);
  if (closedNotice) {
    dead.push(j.slug);
    logReview(j.slug, 'apply_link', 'dead', j.applyUrl, 'ad page says the role is closed');
  }
}
let hostCursor = 0;
const backedOff = []; // { host, jobs, until }
async function hostWorker() {
  while (hostCursor < hostGroups.length) {
    const group = hostGroups[hostCursor++];
    const until = backedOffUntil(hostOf(group[0].applyUrl));
    if (until) { backedOff.push({ host: hostOf(group[0].applyUrl), jobs: group.length, until }); continue; }
    for (const j of group) await checkJob(j);
  }
}
await Promise.all(Array.from({ length: Math.min(8, hostGroups.length) }, hostWorker));

// Lever بيسيب صفحة الإعلان شغالة بعد أرشفته، فالصفحة بترد 200 والوظيفة مقفولة فعلاً. الفيصل هو
// نقطة الإعلان المفردة في الـAPI: 404 معناها الإعلان مؤرشف.
const leverGone = [];
for (const j of jobs) {
  let u = null;
  try { u = new URL(j.applyUrl); } catch { continue; }
  if (u.host !== 'jobs.lever.co') continue;
  const seg = u.pathname.split('/').filter(Boolean);
  if (seg.length < 2) continue;
  let status = 0;
  try {
    const res = await fetch(`https://api.lever.co/v0/postings/${seg[0]}/${seg[1]}`,
      { headers: { 'user-agent': UA }, redirect: 'follow' });
    status = res.status;
  } catch { status = 0; }
  await sleep(gapFor('api.lever.co'));
  if (status === 404 || status === 410) leverGone.push({ slug: j.slug, applyUrl: j.applyUrl, status });
}
for (const g of leverGone) {
  if (!dead.includes(g.slug)) dead.push(g.slug);
  const idx = blocked.indexOf(g.slug);
  if (idx >= 0) blocked.splice(idx, 1);
  logReview(g.slug, 'apply_link', 'dead', g.applyUrl,
    `Lever posting API returns ${g.status}: the posting is archived while the hosted page still renders`);
}

// Workable بيرفض طلبات الصفحة من غير متصفح (429 دايم)، فبنراجع الوظائف المحجوبة عليه من لوحة
// الشركة نفسها: لو الكود موجود في قائمة الوظائف المنشورة، يبقى الإعلان حيّ ونسجّله ok بالملاحظة.
const workableBlocked = [];
for (const slug of [...blocked]) {
  const j = jobs.find((x) => x.slug === slug);
  if (!j) continue;
  let host = '';
  try { host = new URL(j.applyUrl).host; } catch { continue; }
  if (host !== 'apply.workable.com') continue;
  const seg = (u) => { try { return new URL(u).pathname.split('/').filter(Boolean); } catch { return []; } };
  let parts2 = seg(j.applyUrl);
  let account = parts2[0] === 'j' ? '' : parts2[0];
  if (!account) { const s2 = seg(j.sourceUrl || ''); account = s2[0] || ''; }
  const shortcode = (parts2[parts2.indexOf('j') + 1] || '').toUpperCase();
  if (!account || !shortcode) continue;
  workableBlocked.push({ slug, account, shortcode, j });
}
if (workableBlocked.length) {
  const boards = new Map();
  for (const account of new Set(workableBlocked.map((w) => w.account))) {
    try {
      const res = await fetch(`https://apply.workable.com/api/v1/widget/accounts/${account}?details=true`,
        { headers: { 'user-agent': UA }, redirect: 'follow' });
      if (!res.ok) { boards.set(account, null); continue; }
      const data = await res.json();
      boards.set(account, new Set((data.jobs || []).map((x) => String(x.shortcode || '').toUpperCase())));
    } catch { boards.set(account, null); }
    await sleep(gapFor('apply.workable.com'));
  }
  for (const w of workableBlocked) {
    const set = boards.get(w.account);
    if (!set || !set.has(w.shortcode)) continue;
    const idx = blocked.indexOf(w.slug);
    if (idx >= 0) blocked.splice(idx, 1);
    logReview(w.slug, 'apply_link', 'ok', w.j.applyUrl,
      'HTTP 429 on the posting page; listing confirmed live on the employer board');
  }
}

// نفس المعالجة لصفحات Greenhouse: صفحات الوظائف بترفض العملاء الآليين بـ403، لكن الـAPI بيرجّع
// الوظيفة نفسها. لو الـAPI أكّد إن الوظيفة موجودة، الإعلان حيّ ونسجّله ok بالملاحظة.
const ghBlocked = [];
for (const slug of [...blocked]) {
  const j = jobs.find((x) => x.slug === slug);
  if (!j) continue;
  let u = null;
  try { u = new URL(j.applyUrl); } catch { continue; }
  if (!/greenhouse\.io$/.test(u.host)) continue;
  const m = u.pathname.match(/\/([^/]+)\/jobs\/(\d+)/);
  if (!m) continue;
  ghBlocked.push({ slug, board: m[1], id: m[2], j });
}
if (ghBlocked.length) {
  const seen = new Set();
  for (const g of ghBlocked) {
    const key = g.board + '|' + g.id;
    if (seen.has(key)) continue;
    seen.add(key);
    let ok = false;
    try {
      const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${g.board}/jobs/${g.id}`,
        { headers: { 'user-agent': UA }, redirect: 'follow' });
      ok = res.ok;
    } catch { ok = false; }
    await sleep(gapFor('boards-api.greenhouse.io'));
    if (!ok) continue;
    const idx = blocked.indexOf(g.slug);
    if (idx >= 0) blocked.splice(idx, 1);
    logReview(g.slug, 'apply_link', 'ok', g.j.applyUrl,
      'HTTP 403 on the posting page; job confirmed live on the employer Greenhouse API');
  }
}

// تاريخ آخر فحص للروابط بيتحدّث كل تشغيل، حتى لو مفيش وظيفة اتقفلت ولا اتسجل سطر.
try {
  fs.writeFileSync(path.join(ROOT, 'data/linkcheck.json'),
    JSON.stringify({ checkedOn: DAY, openJobs: jobs.length, blocked, backedOff: backedOff.map((b) => b.host) }, null, 2) + '\n');
} catch (e) {
  console.error('تعذر تحديث data/linkcheck.json:', e.message);
}

try {
  fs.writeFileSync(backoffPath, JSON.stringify(backoff, null, 2) + '\n');
} catch (e) {
  console.error('تعذر تحديث data/board-backoff.json:', e.message);
}
const longBlocked = Object.entries(backoff)
  .filter(([k, v]) => k.startsWith('host:') && v && v.strikes >= 5)
  .map(([k, v]) => ({ host: k.slice(5), strikes: v.strikes, until: v.until }));
console.log(JSON.stringify({
  checked: jobs.length, dead, blocked: blocked.length,
  throttledHosts: [...throttled.keys()],
  backedOff,
  backedOffJobs: backedOff.reduce((n, b) => n + b.jobs, 0),
  longBlocked,
  checkedOn: DAY,
}, null, 1));
if (DO_CLOSE && dead.length) {
  for (const slug of dead) execFileSync('node', [path.join(ROOT, 'admin/admin.mjs'), 'close', slug], { stdio: 'inherit' });
}
