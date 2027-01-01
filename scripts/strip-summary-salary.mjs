#!/usr/bin/env node
/* Salary belongs in one place on the page, from the structured field. Summaries that mention it
   are trimmed here: the "the ad does not state a salary" tail goes, and any sentence that quotes
   a figure goes with it. Nothing else in the summary is touched. */
import fs from 'node:fs';
import path from 'node:path';
const JOBS = '/downloads/fibeitak/data/jobs';
const WRITE = process.argv.includes('--write');
const PATTERNS = [
  /[،,]?\s*و?الراتب\s+(?:مش|غير|لم)\s+مذكور[^.]*\.?/g,
  /[،,]?\s*و?الراتب\s+(?:غير\s+معلن|معلن|المذكور|المعلن)[^.]*\.?/g,
  /[،,]?\s*و?الراتب\s+(?:يبدأ|يتراوح|بين|من)\s[^.]*\.?/g,
  /[،,]?\s*و?الأجر\s+(?:مش|غير|لم)\s+مذكور[^.]*\.?/g,
  /\s*[،,]?\s*و?الراتب\s*\d[^.]*\.?/g,
  /\s*[،,]?\s*(?:salary|pay)\s+(?:is\s+)?not\s+(?:stated|listed|disclosed)[^.]*\.?/gi,
];
let touched = 0, remaining = [];
for (const f of fs.readdirSync(JOBS).filter((x) => x.endsWith('.json'))) {
  const p = path.join(JOBS, f);
  const j = JSON.parse(fs.readFileSync(p, 'utf8'));
  if (!j.summary) continue;
  let s = j.summary;
  for (const re of PATTERNS) s = s.replace(re, '');
  /* Anything still naming pay goes at sentence level: the figure lives in the structured field. */
  const PAY = /(راتب|أجر|عمولة|salary|compensation|\$\s?\d)/i;
  s = s.split(/(?<=\.)\s+/).filter((sentence) => !PAY.test(sentence)).join(' ');
  s = s.replace(/\s+([.،])/g, '$1').replace(/[،,]\s*\./g, '.').replace(/\.\s*\./g, '.').replace(/\s{2,}/g, ' ').trim();
  if (s !== j.summary) { touched++; if (WRITE) { j.summary = s; fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n'); } }
  if (/راتب|أجر|\bsalary\b/i.test(s)) remaining.push(j.slug);
}
console.log(JSON.stringify({ mode: WRITE ? 'WRITE' : 'DRY', touched, remaining: remaining.length, sample: remaining.slice(0, 5) }, null, 1));
