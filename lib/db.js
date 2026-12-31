/* Postgres (Neon). One row per document: col is "tasks" or "talks", data holds the fields the page uses. */
import { neon } from '@neondatabase/serverless';
let query = null, ready = null;
export const useQuery = q => { query = q; ready = null };      // tests pass their own database
const run = (text, args = []) => { query ||= (sql => (t, a) => sql.query(t, a))(neon(process.env.DATABASE_URL)); return query(text, args) };
export const configured = () => !!query || !!process.env.DATABASE_URL;

const MGR = ['nirit', 'sivan', 'yael', 'ribi', 'amit'];
/* five empty tasks for each manager in each quarter, only the first time the database is used */
function seed() {
  const rows = [];
  for (const mgr of MGR) for (let q = 1; q <= 4; q++) for (let i = 1; i <= 5; i++) rows.push({ id: `${mgr}-q${q}-${i}`, data: { mgr, order: q * 10 + i, title: '', q: { [q]: { in: true, actions: '', status: '', notes: '' } } } });
  return JSON.stringify(rows);
}
const setup = () => ready ||= (async () => {
  await run(`CREATE TABLE IF NOT EXISTS docs (col text NOT NULL, id text NOT NULL, data jsonb NOT NULL, v integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (col, id))`);
  await run(`CREATE TABLE IF NOT EXISTS meta (key text PRIMARY KEY, value jsonb NOT NULL, at timestamptz NOT NULL DEFAULT now())`);
  await run(`WITH first AS (INSERT INTO meta (key, value) VALUES ('seeded', 'true') ON CONFLICT DO NOTHING RETURNING key)
    INSERT INTO docs (col, id, data) SELECT 'tasks', r->>'id', r->'data' FROM first, jsonb_array_elements($1::jsonb) r ON CONFLICT DO NOTHING`, [seed()]);
})().catch(e => { ready = null; throw e });

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
export const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = isObj(v) ? merge(isObj(o[k]) ? o[k] : {}, v) : v; return o };

export async function all() { await setup(); const out = { tasks: {}, talks: {} }; for (const r of await run('SELECT col, id, data FROM docs')) if (out[r.col]) out[r.col][r.id] = r.data; return out }
export async function set(col, id, data) { await setup(); await run(`INSERT INTO docs (col, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (col, id) DO UPDATE SET data = EXCLUDED.data, v = docs.v + 1, updated_at = now()`, [col, id, JSON.stringify(data)]) }
export async function remove(col, id) { await setup(); await run('DELETE FROM docs WHERE col = $1 AND id = $2', [col, id]) }
/* changes only the given fields; two people editing different fields of one task both keep their text */
export async function update(col, id, patch) {
  await setup();
  for (let i = 0; i < 6; i++) {
    const [row] = await run('SELECT data, v FROM docs WHERE col = $1 AND id = $2', [col, id]); if (!row) return false;
    const done = await run('UPDATE docs SET data = $3::jsonb, v = v + 1, updated_at = now() WHERE col = $1 AND id = $2 AND v = $4 RETURNING v', [col, id, JSON.stringify(merge(row.data, patch)), row.v]);
    if (done.length) return true;
  }
  throw new Error('busy');
}
/* sign-in attempts: at most `max` failures in 15 minutes for all visitors from one address */
export async function attempts(who) { await setup(); const [r] = await run(`SELECT value FROM meta WHERE key = $1 AND at > now() - interval '15 minutes'`, ['try:' + who]); return +(r?.value ?? 0) }
export async function failed(who) { await setup(); await run(`INSERT INTO meta (key, value) VALUES ($1, '1') ON CONFLICT (key) DO UPDATE SET value = to_jsonb(CASE WHEN meta.at > now() - interval '15 minutes' THEN (meta.value)::text::int + 1 ELSE 1 END), at = now()`, ['try:' + who]) }
