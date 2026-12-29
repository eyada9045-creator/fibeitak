#!/usr/bin/env node
/**
 * كنس الإزالة كل 6 ساعات: يفحص روابط التقديم للوظائف المفتوحة، ويقفل أي وظيفة رجّع رابطها 404/410
 * أو صفحة إعلان مغلق. 403/429/5xx تُعد حجباً آلياً ولا تُقفل. التشغيل: node build/sweep.mjs [--close]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const dir = path.join(ROOT, 'data/jobs');
const DO_CLOSE = process.argv.includes('--close');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const jobs = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))).filter((j) => j.status === 'open');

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
  if (status === 404 || status === 410) { dead.push(j.slug); continue; }
  if (status === 0 || status === 401 || status === 403 || status === 405 || status === 429 || status >= 500) { blocked.push(j.slug); continue; }
  const low = body.toLowerCase();
  const closedNotice = /no longer (available|accepting)|position (has been|is) filled|this job (is|has) (closed|expired)|vacancy is closed/.test(low);
  if (closedNotice) dead.push(j.slug);
}
console.log(JSON.stringify({ checked: jobs.length, dead, blocked: blocked.length }, null, 1));
if (DO_CLOSE && dead.length) {
  for (const slug of dead) execFileSync('node', [path.join(ROOT, 'admin/admin.mjs'), 'close', slug], { stdio: 'inherit' });
}
