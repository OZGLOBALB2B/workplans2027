/* One shared password. The cookie is signed with a key derived from it, so changing the password signs everyone out. */
import { createHmac, timingSafeEqual, scryptSync } from 'node:crypto';
const DAYS = 30, NAME = 'wp_session';
let memo = {};
const key = () => { const p = process.env.APP_PASSWORD; if (!p || p.length < 12) return null; if (memo.p !== p) memo = { p, k: scryptSync(p, 'work-plans-2027', 32) }; return memo.k };
const sign = v => createHmac('sha256', key()).update(v).digest('base64url');
const same = (a, b) => { const x = createHmac('sha256', 'cmp').update(a).digest(), y = createHmac('sha256', 'cmp').update(b).digest(); return timingSafeEqual(x, y) };
export const ready = () => !!key();
export const passwordOk = p => typeof p === 'string' && ready() && same(p, process.env.APP_PASSWORD);
export const cookie = () => { const v = String(Date.now() + DAYS * 864e5); return `${NAME}=${v}.${sign(v)}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Strict` };
export const signedIn = req => { if (!ready()) return false; const m = new RegExp(`(?:^|;\\s*)${NAME}=(\\d+)\\.([\\w-]+)`).exec(req.headers.get('cookie') || ''); return !!m && +m[1] > Date.now() && same(m[2], sign(m[1])) };
export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
/* every request that changes something must come from this site's own pages */
export const ownSite = req => { const o = req.headers.get('origin'); return !!o && new URL(o).host === (req.headers.get('x-forwarded-host') || req.headers.get('host')) };
