import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
process.env.APP_PASSWORD = 'correct horse battery'; delete process.env.ANTHROPIC_API_KEY;
const { useQuery } = await import('../lib/db.js'), login = await import('../api/login.js'), data = await import('../api/data.js'), sort = await import('../api/sort.js');
const pg = new PGlite(); useQuery(async (t, a) => (await pg.query(t, a)).rows);
const H = { host: 'x.test', origin: 'https://x.test', 'content-type': 'application/json' };
const req = (body, h = {}) => new Request('https://x.test/api', { method: 'POST', headers: { ...H, ...h }, body: JSON.stringify(body) });
let cookie; const get = async (h = { cookie }) => (await data.GET(new Request('https://x.test/api', { headers: h }))), post = b => data.POST(req(b, { cookie }));
before(async () => { cookie = (await login.POST(req({ password: 'correct horse battery' }))).headers.get('set-cookie').split(';')[0] });

test('nothing is served without signing in', async () => {
  assert.equal((await get({})).status, 401);
  assert.equal((await get({ cookie: cookie.slice(0, -3) + 'abc' })).status, 401);
  const [, exp, sig] = /=(\d+)\.(.*)/.exec(cookie); assert.equal((await get({ cookie: `wp_session=${+exp + 1}.${sig}` })).status, 401);
  assert.equal((await data.POST(req({ op: 'delete', path: 'tasks/nirit-q1-1' }))).status, 401);
  assert.equal((await sort.POST(req({ prompt: 'x' }))).status, 401);
});
test('other sites cannot write', async () => assert.equal((await data.POST(req({ op: 'delete', path: 'tasks/a' }, { cookie, origin: 'https://evil.test' }))).status, 403));
test('starts with five empty tasks per manager and quarter, once', async () => {
  assert.equal(Object.keys((await (await get()).json()).tasks).length, 100);
  await post({ op: 'delete', path: 'tasks/amit-q4-5' }); assert.equal(Object.keys((await (await get()).json()).tasks).length, 99);
});
test('update merges fields, also at the same moment', async () => {
  const r = await Promise.all([{ title: 'א' }, { q: { 1: { actions: 'ב' } } }, { q: { 1: { notes: 'ג' } } }].map(d => post({ op: 'update', path: 'tasks/nirit-q1-1', data: d }))); assert.ok(r.every(x => x.status === 200));
  const t = (await (await get()).json()).tasks['nirit-q1-1']; assert.deepEqual([t.title, t.q[1].actions, t.q[1].notes, t.q[1].in], ['א', 'ב', 'ג', true]);
});
test('bad writes are refused', async () => {
  assert.equal((await post({ op: 'update', path: 'tasks/none', data: { a: 1 } })).status, 404);
  for (const b of [{ op: 'set', path: 'meta/seeded', data: {} }, { op: 'drop', path: 'tasks/a', data: {} }, { op: 'set', path: 'tasks/a' }, null]) assert.equal((await post(b)).status, 400);
});
test('sort says so when there is no key', async () => assert.equal((await sort.POST(req({ prompt: 'x' }, { cookie }))).status, 503));
test('guessing the password is stopped', async () => {
  const from = { 'x-forwarded-for': '9.9.9.9' };
  for (let i = 0; i < 10; i++) assert.equal((await login.POST(req({ password: 'no' }, from))).status, 401);
  assert.equal((await login.POST(req({ password: 'correct horse battery' }, from))).status, 429);
  assert.equal((await login.POST(req({ password: 'correct horse battery' }, { 'x-forwarded-for': '8.8.8.8' }))).status, 200);
});
