#!/usr/bin/env node
/** يتأكد أن روابط التقديم ما زالت تعمل قبل النشر: node build/verify-links.mjs */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const dir = path.join(ROOT, 'data/jobs');
const jobs = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

let dead = 0;
for (const j of jobs) {
  let status = 0;
  let body = '';
  try {
    const res = await fetch(j.applyUrl, { headers: { 'user-agent': UA }, redirect: 'follow' });
    status = res.status;
    body = (await res.text()).slice(0, 400000);
  } catch (e) {
    status = 0;
  }
  const ok = status >= 200 && status < 400;
  if (!ok) dead++;
  // صفحة قد ترجع 200 وهي معروضة كإعلان مغلق: نتحقق أن عنوان الإعلان موجود في الصفحة
  let suspicious = false;
  if (ok && body) {
    const words = (j.titleEn || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 4).slice(0, 4);
    const low = body.toLowerCase();
    suspicious = words.length >= 2 && !words.some((w) => low.includes(w));
  }
  console.log(`${ok ? (suspicious ? '⚠' : '✓') : '✗'} ${status}  ${j.slug}${suspicious ? '  (راجع يدوياً: عنوان الإعلان غير موجود في الصفحة)' : ''}`);
}
console.log(dead ? `\n${dead} رابط لا يعمل — احذف الوظيفة أو حدّثها قبل النشر.` : '\nكل الروابط تعمل.');
process.exit(dead ? 1 : 0);
