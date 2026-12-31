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
/* Text already stored: the name is spelled סיון (each start), and once, "בשיתוף: ליאל" lines in the notes move to the field.
   A line with a name that is not on the list stays in the notes. Nothing else is touched. */
const TEAM = { 'סיון': 'sivan', 'ריבי': 'ribi', 'נירית': 'nirit', 'עמית': 'amit', 'יעל': 'yael', 'ליאל': 'liel' };
export function lift(t) {
  let hit = false; const q = {};
  for (const [k, d] of Object.entries(t.q || {})) {
    const ids = new Set(Array.isArray(d?.with) ? d.with : []), had = ids.size;
    const lines = String(d?.notes || '').split('\n').filter(l => { const m = /^\s*בשיתוף\s*:\s*(.+)$/.exec(l), n = m && m[1].split(',').map(x => x.trim()).filter(Boolean); if (!n?.length || !n.every(x => TEAM[x])) return true; n.forEach(x => ids.add(TEAM[x])); return false });
    if (lines.join('\n') === String(d?.notes || '')) { q[k] = d; continue }
    hit = true; q[k] = { ...d, notes: lines.join('\n').trim(), with: Object.values(TEAM).filter(x => ids.has(x)) };
  }
  return hit ? { ...t, q } : null;
}
async function tidy() {
  await run(`UPDATE docs SET data = replace(data::text, 'סיוון', 'סיון')::jsonb, v = v + 1, updated_at = now() WHERE data::text LIKE '%סיוון%'`);
  if ((await run(`SELECT 1 FROM meta WHERE key = 'with-field'`)).length) return;
  for (let i = 0; i < 6; i++) {
    let missed = false;
    for (const r of await run(`SELECT id, data, v FROM docs WHERE col = 'tasks' AND data::text LIKE '%בשיתוף%'`)) {
      const next = lift(r.data); if (!next) continue;
      if (!(await run(`UPDATE docs SET data = $2::jsonb, v = v + 1, updated_at = now() WHERE col = 'tasks' AND id = $1 AND v = $3 RETURNING v`, [r.id, JSON.stringify(next), r.v])).length) missed = true;   // edited meanwhile: look again
    }
    if (!missed) { await run(`INSERT INTO meta (key, value) VALUES ('with-field', 'true') ON CONFLICT DO NOTHING`); return }
  }
}
const setup = () => ready ||= (async () => {
  await run(`CREATE TABLE IF NOT EXISTS docs (col text NOT NULL, id text NOT NULL, data jsonb NOT NULL, v integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (col, id))`);
  await run(`CREATE TABLE IF NOT EXISTS meta (key text PRIMARY KEY, value jsonb NOT NULL, at timestamptz NOT NULL DEFAULT now())`);
  await run(`WITH first AS (INSERT INTO meta (key, value) VALUES ('seeded', 'true') ON CONFLICT DO NOTHING RETURNING key)
    INSERT INTO docs (col, id, data) SELECT 'tasks', r->>'id', r->'data' FROM first, jsonb_array_elements($1::jsonb) r ON CONFLICT DO NOTHING`, [seed()]);
  await tidy();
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
