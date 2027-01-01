/* MASAR — job report intake (Cloudflare Pages Function, KV-backed).
   POST /api/report      submit a report; returns {ok, id, token}
   GET  /api/report      check a report's status: ?id=R-XXXX&token=...
   Storage: one KV record per report (r:<id>), a 24h duplicate guard, a 1h rate limit.
   No personal data is asked for. The reporter's IP is stored only as a salted hash
   for the rate limit and the duplicate guard, and is never returned by any endpoint. */

const REASONS = new Set(['closed', 'dead_link', 'wrong_info', 'not_remote', 'duplicate', 'fees', 'other']);
const STATUSES = new Set(['new', 'reviewing', 'fixed', 'rejected']);

const out = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

async function hash(value, salt) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${value}`));
  return [...new Uint8Array(buf)].slice(0, 10).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function onRequestPost({ request, env }) {
  const kv = env.REPORTS;
  if (!kv) return out({ ok: false, error: 'storage_unavailable' }, 503);

  let data;
  try { data = await request.json(); } catch { return out({ ok: false, error: 'bad_json' }, 400); }
  if (data && data.website) return out({ ok: true, id: null, token: null }); // honeypot: silent drop

  const job = String((data && data.job) || '').trim().toLowerCase();
  const reason = String((data && data.reason) || '').trim();
  const details = String((data && data.details) || '').trim().slice(0, 1200);

  if (!/^[a-z0-9-]{3,120}$/.test(job)) return out({ ok: false, error: 'bad_job' }, 400);
  if (!REASONS.has(reason)) return out({ ok: false, error: 'bad_reason' }, 400);

  const salt = env.REPORTS_SALT || 'masar';
  const ipHash = await hash(request.headers.get('cf-connecting-ip') || '0', salt);
  const now = Date.now();

  const rlKey = `rl:${ipHash}`;
  const seen = (await kv.get(rlKey, 'json')) || null;
  const window = seen && now - seen.t < 3600e3 ? seen : { n: 0, t: now };
  if (window.n >= 5) return out({ ok: false, error: 'rate_limited' }, 429);
  window.n += 1;
  await kv.put(rlKey, JSON.stringify(window), { expirationTtl: 3600 });

  const dupKey = `dup:${job}:${reason}:${ipHash}`;
  if (await kv.get(dupKey)) return out({ ok: false, error: 'duplicate' }, 409);
  await kv.put(dupKey, '1', { expirationTtl: 86400 });

  const id = `R-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const token = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  const at = new Date(now).toISOString();
  const record = {
    id, job, reason, details,
    status: 'new',
    createdAt: at,
    updatedAt: at,
    history: [{ status: 'new', at }],
    ipHash,
    tokenHash: await hash(token, salt),
  };
  await kv.put(`r:${id}`, JSON.stringify(record));
  return out({ ok: true, id, token });
}

export async function onRequestGet({ request, env }) {
  const kv = env.REPORTS;
  if (!kv) return out({ ok: false, error: 'storage_unavailable' }, 503);
  const u = new URL(request.url);
  const id = String(u.searchParams.get('id') || '').trim().toUpperCase();
  const token = String(u.searchParams.get('token') || '').trim();
  if (!/^R-[A-Z0-9]{6,10}$/.test(id) || !token) return out({ ok: false, error: 'bad_request' }, 400);
  const rec = await kv.get(`r:${id}`, 'json');
  if (!rec) return out({ ok: false, error: 'not_found' }, 404);
  const salt = env.REPORTS_SALT || 'masar';
  if ((await hash(token, salt)) !== rec.tokenHash) return out({ ok: false, error: 'not_found' }, 404);
  return out({ ok: true, id: rec.id, job: rec.job, reason: rec.reason, status: rec.status, createdAt: rec.createdAt, updatedAt: rec.updatedAt });
}

export const STATUS_LIST = [...STATUSES];
