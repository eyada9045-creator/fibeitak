#!/usr/bin/env node
/* Dialect gate for MASAR.
   Prints every sentence that still carries Egyptian colloquial markers, with the file and the
   field it lives in, so each one can be rewritten by hand in Modern Standard Arabic.

   Coverage: the long guides (data/guides/*.json) and every job record (data/jobs/*.json),
   every string field, including summary, levelText, suits, responsibilities, requirements,
   niceToHave, benefits and eligibilityNote.

   Usage:
     node scripts/dialect-scan.mjs                 # both trees, prints JSON, exit 0
     node scripts/dialect-scan.mjs --jobs          # job records only
     node scripts/dialect-scan.mjs --guides        # guides only
     node scripts/dialect-scan.mjs --only=students # guides whose filename contains "students"
     node scripts/dialect-scan.mjs --fail-on-hits  # exit 1 when anything is found (use as a gate)
   The count line goes to stderr so stdout stays valid JSON for a pipeline. */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = '/downloads/fibeitak';
/* A marker only counts as a whole word, so "مشروع" or "دهشة" do not trip it. */
const MARK = /(?<![\u0600-\u06FF])(اللي|مش|ده|دي|عشان|علشان|دلوقتي|كده|إحنا|مفيش|بتاع|بتاعة|بتاعك|بتاعتك|بقى|لسه|إيه|ازاي|إزاي|فين|ليه|كام|تاني|أكتر|كتير|برضه|خلاص|أوي|خالص|كمان|عايز|عايزة|هت|ما بت|مش ه|اتحفظ|اتمسح|اتنسخ|اتقفل|اتقفلت|اتشالت|اتصلح|اتكتب|اتفحص|اتقال|اتعلم|اتأكد|بيوظف|بتوظف|بيحتاج|بتحتاج|بيطلب|بتطلب|بيشتغل|بتشتغل|بيدور|بتدور|بيتحسب|بتتحسب|بيتنشر|بتتنشر|بيقدر|بتقدر|بيحصل|بتعمل|بيعمل|هتبقى|هيكون|هيبقى|هتكون|هتعمل|هيظهر|هتلاقي|بتلاقي|هتاخد|بتاخد|بياخد|بيقول|بتقول|بيتطلب|بتتكلم|بيتكلم|بيتغير|بتتغير|بيوصل|بيحوّل|بتتقفل|بتتشال|بنكتب|بنعمل|بنشيل|بنراجع|بنسيب|بنحدّث|بنقدّر|بنخمّن|بنحوّل|بنعلّم|بنسجل|بيقيّم|بيفرق|بتقيس|بتسأل|بيسأل|بتتلغي|بتأثر|بتحدد|بيحدد|بيقفل|بتقفل|بيتقفل|بيتعمل|بتتعمل|بيتبني|بتتبني|بيميز|بيكسب|بيفحص|بيقدّم|بتقدّم|بتقدم|بيقدم|بيخص|بتخص|متفترضش|جرّب|خليك|حط|احكي|شوف|اعمل|قول)(?![\u0600-\u06FF])/;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => (args.find((a) => a.startsWith(`--${name}=`)) || '').split('=')[1] || '';
const only = value('only');
const wantJobs = flag('--jobs') || (!flag('--jobs') && !flag('--guides'));
const wantGuides = flag('--guides') || (!flag('--jobs') && !flag('--guides'));

const out = [];
const walk = (val, ctx) => {
  if (typeof val === 'string') {
    if (!MARK.test(val)) return;
    val.split(/(?<=[.!؟])\s+/).forEach((s, i) => {
      if (MARK.test(s)) out.push({ tree: ctx.tree, file: ctx.file, field: ctx.field || '(root)', idx: i, text: s.trim() });
    });
  } else if (Array.isArray(val)) {
    val.forEach((v, i) => walk(v, { ...ctx, field: `${ctx.field}[${i}]` }));
  } else if (val && typeof val === 'object') {
    for (const [k, v] of Object.entries(val)) walk(v, { ...ctx, field: ctx.field ? `${ctx.field}.${k}` : k });
  }
};

const readTree = (dir, tree, filter) => {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return;
  for (const f of fs.readdirSync(full).filter((x) => x.endsWith('.json')).sort()) {
    if (only && !f.includes(only)) continue;
    if (filter && !filter(f)) continue;
    let data;
    try { data = JSON.parse(fs.readFileSync(path.join(full, f), 'utf8')); } catch { continue; }
    walk(data, { tree, file: `${dir}/${f}`, field: '' });
  }
};

if (wantGuides) readTree('data/guides', 'guide');
if (wantJobs) readTree('data/jobs', 'job');

const byField = {};
for (const h of out) byField[h.field.replace(/\[\d+\]/g, '[]')] = (byField[h.field.replace(/\[\d+\]/g, '[]')] || 0) + 1;
console.log(JSON.stringify(out, null, 1));
const files = new Set(out.map((o) => o.file));
console.error(`${out.length} sentences across ${files.size} files`);
if (out.length) console.error(`by field: ${Object.entries(byField).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
if (flag('--fail-on-hits') && out.length) process.exit(1);
