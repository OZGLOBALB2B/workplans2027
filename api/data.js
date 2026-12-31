import { signedIn, json, ownSite } from '../lib/auth.js';
import { all, set, update, remove } from '../lib/db.js';
const oops = e => { console.error('data', e?.message); return json({ error: 'database' }, 503) };
export async function GET(req) {
  if (!signedIn(req)) return json({ error: 'login' }, 401);
  try { return json({ ...await all(), ai: !!process.env.ANTHROPIC_API_KEY }) } catch (e) { return oops(e) }
}
export async function POST(req) {
  if (!ownSite(req)) return json({ error: 'origin' }, 403);
  if (!signedIn(req)) return json({ error: 'login' }, 401);
  const raw = await req.text(); if (raw.length > 400000) return json({ error: 'invalid' }, 413);
  let b; try { b = JSON.parse(raw) } catch { return json({ error: 'invalid' }, 400) }
  const m = /^(tasks|talks)\/([\w-]{1,80})$/.exec(b?.path || ''), obj = b?.data && typeof b.data === 'object' && !Array.isArray(b.data);
  if (!m || !['set', 'update', 'delete'].includes(b.op) || (b.op !== 'delete' && !obj)) return json({ error: 'invalid' }, 400);
  try {
    if (b.op === 'set') await set(m[1], m[2], b.data);
    else if (b.op === 'delete') await remove(m[1], m[2]);
    else if (!await update(m[1], m[2], b.data)) return json({ error: 'missing' }, 404);
    return json({ ok: true });
  } catch (e) { return oops(e) }
}
