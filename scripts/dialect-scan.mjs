#!/usr/bin/env node
/* Print every sentence in a guide that still carries Egyptian colloquial markers, with a path to
   the field it lives in, so each one can be rewritten by hand in MSA. */
import fs from 'node:fs';
import path from 'node:path';
const MARK = /(?<![\u0600-\u06FF])(اللي|مش|ده|دي|عشان|دلوقتي|كده|إحنا|مفيش|بتاع|بقى|هت|بيوظف|بتوظف|بيحتاج|بيطلب|بتطلب|بيشتغل|بتشتغل|بيدور|بتدور|بيتحسب|بتتحسب|بيتنشر|بتتنشر|بيقدر|بتقدر|معندكش|خليك|اعمل|شوف|اتعلم|اتأكد|بتاعك|بتاعتك|بيحصل|بتعمل|بيعمل|هتبقى|هيكون|مش ه|ما بت|بيقول|بتقول|بيتطلب|بتتكلم|بيتكلم|هتلاقي|بتلاقي|بيتغير|بتتغير|اتشالت|اتقفلت|اتصلح|اتكتب|اتفحص|اتقال)(?![\u0600-\u06FF])/;
const dir = '/downloads/fibeitak/data/guides';
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7);
const out = [];
const walk = (val, p) => {
  if (typeof val === 'string') {
    if (!MARK.test(val)) return;
    const sentences = val.split(/(?<=[.!؟])\s+/);
    sentences.forEach((s, i) => { if (MARK.test(s)) out.push({ file: p.file, field: p.field, idx: i, text: s }); });
  } else if (Array.isArray(val)) val.forEach((v, i) => walk(v, { ...p, field: `${p.field}[${i}]` }));
  else if (val && typeof val === 'object') for (const [k, v] of Object.entries(val)) walk(v, { ...p, field: `${p.field}.${k}` });
};
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  if (only && !f.includes(only)) continue;
  const g = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  walk(g, { file: f, field: '' });
}
console.log(JSON.stringify(out, null, 1));
console.error(`${out.length} sentences across ${new Set(out.map((o) => o.file)).size} files`);
