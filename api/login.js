import { createHash } from 'node:crypto';
import { ready, passwordOk, cookie, json, ownSite } from '../lib/auth.js';
import { attempts, failed, configured } from '../lib/db.js';
export async function POST(req) {
  if (!ownSite(req)) return json({ error: 'origin' }, 403);
  if (!ready() || !configured()) return json({ error: 'setup', password: ready(), database: configured() }, 503);
  const who = createHash('sha256').update((req.headers.get('x-forwarded-for') || '').split(',')[0].trim()).digest('hex').slice(0, 24);
  const { password } = await req.json().catch(() => ({}));
  try {
    if (await attempts(who) >= 10) return json({ error: 'wait' }, 429);
    if (!passwordOk(password)) { await failed(who); return json({ error: 'wrong' }, 401) }
  } catch (e) { console.error('login', e?.message); return json({ error: 'database' }, 503) }
  return json({ ok: true }, 200, { 'set-cookie': cookie() });
}
