#!/usr/bin/env node
/** يتأكد أن روابط التقديم ما زالت تعمل قبل النشر: node build/verify-links.mjs */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const dir = path.join(ROOT, 'data/jobs');
const allJobs = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
// الوظائف المغلقة لم تعد معروضة للزوار، فلا داعي لفحص رابطها
const jobs = allJobs.filter((j) => j.status !== 'closed');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

// بعض مواقع التوظيف تحجب الفحص الآلي (403/429) وهي تعمل في المتصفح — لا نحسبها ميتة
const BLOCKED = new Set([401, 403, 405, 429]);
let dead = 0;
const blockedList = [];
for (const j of jobs) {
  let status = 0;
  let body = '';
  // خطأ شبكة أو 5xx غالباً عطل مؤقت في السيرفر، مش إعلان اتشال: بنعيد المحاولة مرة قبل الحكم
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(j.applyUrl, { headers: { 'user-agent': UA }, redirect: 'follow' });
      status = res.status;
      body = (await res.text()).slice(0, 400000);
    } catch (e) {
      status = 0;
    }
    const transient = status === 0 || status >= 500;
    if (!transient || attempt === 2) break;
    await new Promise((r) => setTimeout(r, 3000));
  }
  const ok = status >= 200 && status < 400;
  const blocked = BLOCKED.has(status) || status >= 500;
  if (!ok && !blocked) dead++;
  if (blocked) blockedList.push(j.slug);
  // صفحة قد ترجع 200 وهي معروضة كإعلان مغلق: نتحقق أن عنوان الإعلان موجود في الصفحة
  let suspicious = false;
  if (ok && body) {
    const words = (j.titleEn || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 4).slice(0, 4);
    const low = body.toLowerCase();
    suspicious = words.length >= 2 && !words.some((w) => low.includes(w));
  }
  const mark = ok ? (suspicious ? '⚠' : '✓') : blocked ? '⚠' : '✗';
  const note = ok
    ? suspicious ? '  (راجع يدوياً: عنوان الإعلان غير موجود في الصفحة)' : ''
    : blocked ? '  (محجوب أو خطأ سيرفر مؤقت — افتحه في المتصفح وتأكد أنه ما زال مفتوحاً)' : '';
  console.log(`${mark} ${status}  ${j.slug}${note}`);
}
// نسجّل تاريخ آخر فحص فعلي لروابط التقديم، والبناء بيعرضه للزائر
try {
  const cairo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  fs.writeFileSync(path.join(ROOT, 'data/linkcheck.json'), JSON.stringify({ checkedOn: cairo, openJobs: jobs.length, blocked: blockedList }, null, 2) + '\n');
} catch (e) {
  console.error('تعذر تحديث data/linkcheck.json:', e.message);
}
if (blockedList.length) console.log(`\n${blockedList.length} رابط محجوب أمام الفحص الآلي (403/429) — تحقق منه يدوياً قبل النشر:\n  ${blockedList.join('\n  ')}`);
console.log(dead ? `\n${dead} رابط لا يعمل — احذف الوظيفة أو حدّثها قبل النشر.` : '\nكل الروابط تعمل.');
process.exit(dead ? 1 : 0);
