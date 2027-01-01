/* MASAR — reports admin API. Key comes from the Pages project env var REPORTS_ADMIN_KEY.
   GET  /api/admin/reports          list every report (no reporter data exists to leak)
   POST /api/admin/reports          {id, status} to move a report along its states */

const STATUSES = new Set(['new', 'reviewing', 'fixed', 'rejected']);

const out = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

function authorised(request, env) {
  const given = request.headers.get('x-admin-key') || '';
  const want = env.REPORTS_ADMIN_KEY || '';
  if (!want || !given) return false;
  if (given.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i += 1) diff |= given.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

export async function onRequestGet({ request, env }) {
  if (!authorised(request, env)) return out({ ok: false, error: 'unauthorised' }, 401);
  const kv = env.REPORTS;
  if (!kv) return out({ ok: false, error: 'storage_unavailable' }, 503);

  const list = await kv.list({ prefix: 'r:', limit: 1000 });
  const reports = [];
  for (const key of list.keys) {
    const rec = await kv.get(key.name, 'json');
    if (!rec) continue;
    reports.push({
      id: rec.id, job: rec.job, reason: rec.reason, details: rec.details,
      status: rec.status, createdAt: rec.createdAt, updatedAt: rec.updatedAt, history: rec.history,
    });
  }
  reports.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const counts = { new: 0, reviewing: 0, fixed: 0, rejected: 0 };
  for (const r of reports) counts[r.status] = (counts[r.status] || 0) + 1;
  return out({ ok: true, counts, reports });
}


export async function onRequestDelete({ request, env }) {
  if (!authorised(request, env)) return out({ ok: false, error: 'unauthorised' }, 401);
  const kv = env.REPORTS;
  if (!kv) return out({ ok: false, error: 'storage_unavailable' }, 503);
  const id = String(new URL(request.url).searchParams.get('id') || '').trim().toUpperCase();
  if (!/^R-[A-Z0-9]{6,10}$/.test(id)) return out({ ok: false, error: 'bad_id' }, 400);
  const rec = await kv.get(`r:${id}`, 'json');
  if (!rec) return out({ ok: false, error: 'not_found' }, 404);
  await kv.delete(`r:${id}`);
  return out({ ok: true, id, deleted: true });
}

export async function onRequestPost({ request, env }) {
  if (!authorised(request, env)) return out({ ok: false, error: 'unauthorised' }, 401);
  const kv = env.REPORTS;
  if (!kv) return out({ ok: false, error: 'storage_unavailable' }, 503);
  let data;
  try { data = await request.json(); } catch { return out({ ok: false, error: 'bad_json' }, 400); }
  const id = String((data && data.id) || '').toUpperCase();
  const status = String((data && data.status) || '');
  if (!/^R-[A-Z0-9]{6,10}$/.test(id)) return out({ ok: false, error: 'bad_id' }, 400);
  if (!STATUSES.has(status)) return out({ ok: false, error: 'bad_status' }, 400);
  const rec = await kv.get(`r:${id}`, 'json');
  if (!rec) return out({ ok: false, error: 'not_found' }, 404);
  const at = new Date().toISOString();
  rec.status = status;
  rec.updatedAt = at;
  rec.history = [...(rec.history || []), { status, at }];
  await kv.put(`r:${id}`, JSON.stringify(rec));
  return out({ ok: true, id, status, updatedAt: at });
}
