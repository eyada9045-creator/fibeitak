/** قواعد التحقق المشتركة بين البناء وأداة الإدارة */
export const REQUIRED = ['slug','titleAr','titleEn','company','category','employmentType','typeAr','locationAr','countries','scope','datePosted','addedOn','lastReviewed','status','level','levelText','applyUrl','sourceName','sourceUrl','verifiedOn','summary','responsibilities','requirements','skills','suits','tags','eligibilityNote'];
export const TYPES = ['FULL_TIME','PART_TIME','CONTRACTOR','TEMPORARY','INTERN','VOLUNTEER','PER_DIEM','OTHER'];
export const STATUSES = ['draft','open','closed'];
export const SCOPES = ['country','countries','region','worldwide','remote-unspecified'];

export function validateJobs(jobs, { categories = [], companies = {}, levels = [] } = {}) {
  const problems = [];
  const seen = new Set();
  const catSlugs = new Set(categories.map((c) => c.slug));
  const levelKeys = new Set(levels.map((l) => l.key));
  for (const j of jobs) {
    const where = `data/jobs/${j.slug || '(no slug)'}.json`;
    for (const k of REQUIRED) if (j[k] === undefined || j[k] === null || j[k] === '') problems.push(`${where}: missing "${k}"`);
    if (seen.has(j.slug)) problems.push(`${where}: duplicate slug`);
    seen.add(j.slug);
    if (j.slug && !/^[a-z0-9-]+$/.test(j.slug)) problems.push(`${where}: slug must be lowercase a-z0-9-`);
    if (j.category && !catSlugs.has(j.category)) problems.push(`${where}: unknown category "${j.category}"`);
    if (j.level && !levelKeys.has(j.level)) problems.push(`${where}: unknown level "${j.level}"`);
    if (j.status && !STATUSES.includes(j.status)) problems.push(`${where}: status must be draft|open|closed`);
    if (j.scope && !SCOPES.includes(j.scope)) problems.push(`${where}: scope must be ${SCOPES.join('|')}`);
    if (j.employmentType && !TYPES.includes(j.employmentType)) problems.push(`${where}: employmentType must be one of ${TYPES.join(', ')}`);
    for (const k of ['datePosted','addedOn','lastReviewed','verifiedOn']) if (j[k] && !/^\d{4}-\d{2}-\d{2}$/.test(j[k])) problems.push(`${where}: ${k} must be YYYY-MM-DD`);
    if (j.validThrough && !/^\d{4}-\d{2}-\d{2}$/.test(j.validThrough)) problems.push(`${where}: validThrough must be YYYY-MM-DD`);
    for (const k of ['applyUrl','companyUrl','sourceUrl']) if (j[k] && !/^https:\/\//.test(j[k])) problems.push(`${where}: ${k} must be https`);
    /* A posting that says only "Remote" names no country. That is its own scope, and the
       honest record has an empty countries list rather than an invented one. */
    if (j.scope !== 'remote-unspecified' && (!Array.isArray(j.countries) || j.countries.length === 0)) problems.push(`${where}: countries needs at least one country`);
    if (j.scope === 'remote-unspecified' && Array.isArray(j.countries) && j.countries.length) problems.push(`${where}: remote-unspecified must not claim countries`);
    for (const k of ['responsibilities','requirements','skills','tags']) if (j[k] && (!Array.isArray(j[k]) || j[k].length === 0)) problems.push(`${where}: ${k} must be a non-empty array`);
    if (j.company && companies && Object.keys(companies).length && !companies[j.company]) problems.push(`${where}: company "${j.company}" is missing from data/companies.json`);
    if (typeof j.featured !== 'boolean') problems.push(`${where}: featured must be true or false`);
    if (j.eligibilityNote && j.eligibilityNote.trim().length < 15) problems.push(`${where}: eligibilityNote must say which country or region the posting names`);
    if (j.eligibilityNote && j.status === 'open' && /أوكرانيا|Ukraine|US only|United States only/i.test(j.eligibilityNote)) problems.push(`${where}: eligibilityNote says the posting is not open to Egypt or the Gulf, so it cannot be open`);
    /* The site carries remote roles only. A hybrid or on-site location is not a middle
       category: it must fail before a batch is pushed, not be softened in the wording. */
    if (j.status === 'open' && /هجين|حضوري|من المكتب|on-?site|hybrid/i.test(`${j.locationAr || ''} ${j.locationEn || ''}`)) problems.push(`${where}: location says hybrid or on-site, and the site carries remote roles only`);

  }
  return problems;
}
