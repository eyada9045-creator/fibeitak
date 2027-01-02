#!/usr/bin/env node
/* Gate before any push: every open job needs its English twin for the summary, the eligibility note
   and the location. A job missing any of them builds without an English page while its Arabic page
   still declares the /en/ alternate, and the hreflang audit fails the whole deploy. Run:
     node scripts/en-gate.mjs      (exit 1 when anything is missing) */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const eligibilityEn = read('data/i18n/eligibility-en.json');
const locationsEn = read('data/i18n/locations-en.json');
const dir = path.join(ROOT, 'data/jobs');

let bad = 0;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  if (j.status !== 'open') continue;
  const missing = [];
  if (!j.summaryEn || !String(j.summaryEn).trim()) missing.push('summaryEn');
  if (j.eligibilityNote && !eligibilityEn[j.eligibilityNote]) missing.push('eligibility-en');
  if (j.locationAr && !locationsEn[j.locationAr]) missing.push('locations-en');
  if (missing.length) { console.log('MISSING', j.slug, missing.join(',')); bad++; }
}
console.log(`en-gate: ${bad === 0 ? 'clean' : `${bad} job(s) missing an English block`}`);
process.exit(bad ? 1 : 0);
