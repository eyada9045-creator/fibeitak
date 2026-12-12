#!/usr/bin/env node
/** يطبع أهلية كل وظيفة مفتوحة عشان تُراجع بالعين كل ليلة: node build/audit-eligibility.mjs */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const dir = path.join(ROOT, 'data/jobs');
const jobs = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));

const open = jobs.filter((j) => j.status === 'open');
for (const j of open) {
  console.log(`${j.slug}\n  الدول: ${j.scope === 'worldwide' ? 'أي مكان' : j.countries.join('، ')} · المستوى: ${j.level}\n  الأهلية: ${j.eligibilityNote}`);
}
console.log(`\n${open.length} وظيفة مفتوحة — راجع كل سطر أهلية قبل النشر.`);
