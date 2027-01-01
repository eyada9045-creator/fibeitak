#!/usr/bin/env node
/* Gate for anything that writes data/jobs: exits non-zero with the exact problems if a record
   would fail the build. The nightly pass can run this before it commits. */
import fs from 'node:fs';
import path from 'node:path';
import { validateJobs } from '../build/lib/schema.mjs';
const ROOT = path.resolve(import.meta.dirname, '..');
const dir = path.join(ROOT, 'data/jobs');
const jobs = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
const categories = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/categories.json'), 'utf8'));
const companies = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/companies.json'), 'utf8'));
const levels = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/levels.json'), 'utf8'));
const problems = validateJobs(jobs, { categories, companies, levels });
if (problems.length) { console.error(`✗ ${problems.length} problem(s):\n` + problems.join('\n')); process.exit(1); }
console.log(`✓ ${jobs.length} job records pass the schema (scopes: ${[...new Set(jobs.map((j) => j.scope))].join(', ')})`);
