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

const dead = []; const blocked = [];
for (const j of jobs) {
  let status = 0, body = '';
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(j.applyUrl, { headers: { 'user-agent': UA }, redirect: 'follow' });
      status = res.status; body = (await res.text()).slice(0, 300000);
    } catch { status = 0; }
    if (!(status === 0 || status >= 500) || i === 1) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (status === 404 || status === 410) {
    dead.push(j.slug);
    logReview(j.slug, 'apply_link', 'dead', j.applyUrl, `HTTP ${status}`);
    continue;
  }
  if (status === 0 || status === 401 || status === 403 || status === 405 || status === 429 || status >= 500) {
    blocked.push(j.slug);
    logReview(j.slug, 'apply_link', 'blocked', j.applyUrl,
      status === 0 ? 'host refused the automated request' : `HTTP ${status}`);
    continue;
  }
  const low = body.toLowerCase();
  const closedNotice = /no longer (available|accepting)|position (has been|is) filled|this job (is|has) (closed|expired)|vacancy is closed/.test(low);
  if (closedNotice) {
    dead.push(j.slug);
    logReview(j.slug, 'apply_link', 'dead', j.applyUrl, 'ad page says the role is closed');
  }
}

// تاريخ آخر فحص للروابط بيتحدّث كل تشغيل، حتى لو مفيش وظيفة اتقفلت ولا اتسجل سطر.
try {
  fs.writeFileSync(path.join(ROOT, 'data/linkcheck.json'),
    JSON.stringify({ checkedOn: DAY, openJobs: jobs.length, blocked }, null, 2) + '\n');
} catch (e) {
  console.error('تعذر تحديث data/linkcheck.json:', e.message);
}

console.log(JSON.stringify({ checked: jobs.length, dead, blocked: blocked.length, checkedOn: DAY }, null, 1));
if (DO_CLOSE && dead.length) {
  for (const slug of dead) execFileSync('node', [path.join(ROOT, 'admin/admin.mjs'), 'close', slug], { stdio: 'inherit' });
}
