#!/usr/bin/env node
/**
 * أداة إدارة في بيتك (محلية، بدون سيرفر وبدون كلمات مرور)
 * الاستخدام:
 *   node admin/admin.mjs list [--all]
 *   node admin/admin.mjs new --slug my-job
 *   node admin/admin.mjs add --from /path/to/job.json
 *   node admin/admin.mjs publish <slug> | close <slug> | reopen <slug> | delete <slug>
 *   node admin/admin.mjs feature <slug> | unfeature <slug>
 *   node admin/admin.mjs review <slug> [<slug>...]
 *   node admin/admin.mjs stats
 *   node admin/admin.mjs check
 */
import fs from 'node:fs';
import path from 'node:path';
import { validateJobs } from '../build/lib/schema.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const JOBS = path.join(ROOT, 'data/jobs');
const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const categories = readJSON(path.join(ROOT, 'data/categories.json'));
const levels = readJSON(path.join(ROOT, 'data/levels.json'));
const companies = readJSON(path.join(ROOT, 'data/companies.json'));
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const all = () => fs.readdirSync(JOBS).filter((f) => f.endsWith('.json')).map((f) => ({ file: path.join(JOBS, f), data: readJSON(path.join(JOBS, f)) }));
const find = (slug) => all().find((x) => x.data.slug === slug);
const save = (x) => fs.writeFileSync(x.file, JSON.stringify(x.data, null, 2));
const staleDays = 30;
const days = (iso) => Math.round((Date.parse(today()) - Date.parse(iso)) / 86400000);

const [cmd, ...args] = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf('--' + name); return i === -1 ? null : args[i + 1]; };

function fail(msg) { console.error('✗ ' + msg); process.exit(1); }

switch (cmd) {
  case 'list': {
    const showAll = args.includes('--all');
    const rows = all().filter((x) => showAll || x.data.status !== 'closed')
      .sort((a, b) => b.data.datePosted.localeCompare(a.data.datePosted));
    console.log('الحالة  | آخر مراجعة | نُشر       | القسم              | الوظيفة');
    for (const { data: j } of rows) {
      const stale = days(j.lastReviewed) > staleDays ? ' ⚠' : '  ';
      console.log(`${j.status.padEnd(6)} | ${j.lastReviewed}${stale} | ${j.datePosted} | ${(categories.find((c) => c.slug === j.category) || {}).name || j.category} | ${j.titleAr} (${j.company})`);
    }
    console.log(`\n${rows.length} وظيفة${showAll ? '' : ' (بدون المغلقة)'} — ⚠ = مراجعة أقدم من ${staleDays} يوماً`);
    break;
  }
  case 'new': {
    const slug = opt('slug');
    if (!slug || !/^[a-z0-9-]+$/.test(slug)) fail('مطلوب --slug بحروف صغيرة وأرقام وشُرَط');
    const target = path.join(JOBS, slug + '.json');
    if (fs.existsSync(target)) fail('الملف موجود بالفعل: ' + target);
    const tpl = readJSON(path.join(ROOT, 'data/job-template.json'));
    tpl.slug = slug;
    tpl.datePosted = today(); tpl.addedOn = today(); tpl.lastReviewed = today(); tpl.verifiedOn = today();
    tpl.status = 'draft';
    fs.writeFileSync(target, JSON.stringify(tpl, null, 2));
    console.log('✓ أُنشئ مسودة: ' + target + '\n  املأ الحقول ثم: node admin/admin.mjs publish ' + slug);
    break;
  }
  case 'add': {
    const from = opt('from');
    if (!from) fail('مطلوب --from <ملف JSON>');
    const j = readJSON(path.resolve(from));
    if (!j.slug) fail('الملف لا يحتوي slug');
    const problems = validateJobs([j], { categories, companies, levels });
    if (problems.length) fail('الوظيفة غير صالحة:\n  - ' + problems.join('\n  - '));
    const target = path.join(JOBS, j.slug + '.json');
    if (fs.existsSync(target)) fail('يوجد ملف بنفس الـ slug: ' + target);
    j.status = j.status || 'draft';
    fs.writeFileSync(target, JSON.stringify(j, null, 2));
    console.log(`✓ أُضيفت كـ ${j.status}: ${j.slug} — للنشر: node admin/admin.mjs publish ${j.slug}`);
    break;
  }
  case 'publish': case 'close': case 'reopen': case 'feature': case 'unfeature': case 'delete': {
    const slug = args[0];
    if (!slug) fail('مطلوب slug');
    const x = find(slug) || fail('لا توجد وظيفة بهذا الـ slug: ' + slug);
    if (cmd === 'delete') { fs.unlinkSync(x.file); console.log('✓ حُذفت: ' + slug); break; }
    if (cmd === 'publish') { x.data.status = 'open'; x.data.lastReviewed = today(); x.data.verifiedOn = today(); }
    if (cmd === 'close') x.data.status = 'closed';
    if (cmd === 'reopen') { x.data.status = 'open'; x.data.lastReviewed = today(); }
    if (cmd === 'feature') x.data.featured = true;
    if (cmd === 'unfeature') x.data.featured = false;
    save(x);
    console.log(`✓ ${slug}: status=${x.data.status} featured=${x.data.featured}`);
    break;
  }
  case 'review': {
    if (!args.length) fail('مطلوب slug واحد على الأقل');
    for (const slug of args) {
      const x = find(slug) || fail('لا توجد وظيفة: ' + slug);
      x.data.lastReviewed = today(); x.data.verifiedOn = today(); save(x);
      console.log('✓ روجعت: ' + slug);
    }
    break;
  }
  case 'stats': {
    const rows = all().map((x) => x.data);
    const by = (fn) => rows.reduce((m, j) => { const k = fn(j); m[k] = (m[k] || 0) + 1; return m; }, {});
    const catCount = by((j) => (categories.find((c) => c.slug === j.category) || {}).name || j.category);
    const statusCount = by((j) => j.status);
    const levelCount = by((j) => (levels.find((l) => l.key === j.level) || {}).name || j.level);
    const scopeCount = by((j) => j.scope);
    console.log(`الإجمالي: ${rows.length} وظيفة\n`);
    console.log('الحالة: ' + Object.entries(statusCount).map(([k, v]) => `${k}=${v}`).join(' · '));
    console.log('النطاق: ' + Object.entries(scopeCount).map(([k, v]) => `${k}=${v}`).join(' · '));
    console.log('مميزة: ' + rows.filter((j) => j.featured).length + ' · معلنة الراتب: ' + rows.filter((j) => j.salary).length);
    console.log('\nالأقسام:'); for (const [k, v] of Object.entries(catCount).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${v}`);
    console.log('\nالمستويات:'); for (const [k, v] of Object.entries(levelCount)) console.log(`  ${k}: ${v}`);
    const stale = rows.filter((j) => j.status === 'open' && days(j.lastReviewed) > staleDays);
    console.log(`\nتحتاج مراجعة (أقدم من ${staleDays} يوماً): ${stale.length}`);
    for (const j of stale) console.log(`  ⚠ ${j.slug} — آخر مراجعة ${j.lastReviewed}`);
    break;
  }
  case 'check': {
    const rows = all();
    const problems = validateJobs(rows.map((x) => x.data), { categories, companies, levels });
    const stale = rows.filter((x) => x.data.status === 'open' && days(x.data.lastReviewed) > staleDays);
    if (problems.length) { console.error('✗ مشاكل في البيانات:\n  - ' + problems.join('\n  - ')); }
    else console.log(`✓ ${rows.length} وظيفة صالحة`);
    if (stale.length) console.log(`⚠ ${stale.length} وظيفة تحتاج إعادة مراجعة: ` + stale.map((x) => x.data.slug).join(', '));
    console.log('لتأكيد أن روابط التقديم تعمل: node build/verify-links.mjs');
    process.exit(problems.length ? 1 : 0);
  }
  default:
    console.log(`أداة إدارة في بيتك

  list [--all]                 قائمة الوظائف وحالة كل واحدة
  new --slug <slug>            إنشاء مسودة جديدة من القالب
  add --from <file.json>       استيراد وظيفة جاهزة كمسودة
  publish|close|reopen <slug>  تغيير حالة النشر
  feature|unfeature <slug>     تعليم الوظيفة كمميزة
  review <slug>...             تحديث تاريخ آخر مراجعة
  stats                        إحصاء الوظائف
  check                        تحقق من صحة البيانات والمراجعات المتأخرة
`);
}
