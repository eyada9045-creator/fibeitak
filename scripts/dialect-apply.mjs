#!/usr/bin/env node
/* Apply hand-written MSA replacements to guide sentences.
   Input: JSON object keyed "file|field|idx" -> replacement sentence. */
import fs from 'node:fs';
import path from 'node:path';
const dir = '/downloads/fibeitak/data/guides';
const map = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const touched = new Map();
let applied = 0, missed = [];
for (const [key, replacement] of Object.entries(map)) {
  const [file, field, idxRaw] = key.split('|');
  const idx = Number(idxRaw);
  const p = path.join(dir, file);
  const g = touched.has(file) ? touched.get(file) : JSON.parse(fs.readFileSync(p, 'utf8'));
  const segs = field.replace(/^\./, '').split(/\.|\[|\]/).filter((x) => x !== '');
  let node = g;
  for (let i = 0; i < segs.length - 1; i++) node = node[/^\d+$/.test(segs[i]) ? Number(segs[i]) : segs[i]];
  const last = segs[segs.length - 1];
  const holder = node[/^\d+$/.test(last) ? Number(last) : last];
  if (typeof holder !== 'string') { missed.push(key); continue; }
  const sentences = holder.split(/(?<=[.!؟])\s+/);
  if (sentences[idx] === undefined) { missed.push(key); continue; }
  sentences[idx] = replacement;
  const joined = sentences.join(' ');
  if (/^\d+$/.test(last)) node[Number(last)] = joined; else node[last] = joined;
  touched.set(file, g); applied++;
}
for (const [file, g] of touched) fs.writeFileSync(path.join(dir, file), JSON.stringify(g, null, 2) + '\n');
console.log(JSON.stringify({ applied, missed }, null, 1));
