/* Gives the page the storage, sign-in and Claude calls it uses, through this site's own /api. */
(() => {
  const go = () => { location.href = '/login.html' + location.hash };
  const call = async (url, opt) => { let r; try { r = await fetch(url, opt) } catch (e) { throw { code: e?.name === 'AbortError' ? 'cancelled' : 'unavailable' } } const b = await r.json().catch(() => ({})); if (r.status === 401) { go(); throw { code: 'session_expired' } } if (!r.ok) throw { code: b.error || (r.status === 413 ? 'prompt_too_large' : 'unavailable') }; return b };
  const post = (url, body, signal) => call(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  const subs = []; let last = null, writes = 0, stamp = 0, ai = false, timer;
  /* an answer that was read while something was being saved may be older than the screen, so it is dropped */
  async function pull() {
    clearTimeout(timer); const at = stamp;
    try { const d = await call('/api/data'); ai = d.ai; if (at === stamp && !writes) { last = d; subs.forEach(tell) } } catch { }
    finally { timer = setTimeout(() => document.hidden || pull(), last ? 20000 : 4000) }
  }
  const tell = ([col, f]) => f({ docs: Object.entries(last[col]).map(([id, d]) => ({ id, data: () => d })), empty: !Object.keys(last[col]).length, metadata: { fromCache: false } });
  const write = async (op, path, data) => { writes++; stamp++; try { await post('/api/data', { op, path, data }) } catch (e) { throw e.code === 'missing' ? { code: 'invalid_argument' } : e } finally { writes--; stamp++ } if (!writes) { clearTimeout(timer); timer = setTimeout(pull, 1500) } };
  document.addEventListener('visibilitychange', () => document.hidden || pull());
  const db = {
    doc: p => ({ set: d => write('set', p, d), update: d => write('update', p, d), delete: () => write('delete', p) }),
    collection: col => ({ limit: () => ({ onSnapshot: f => { const s = [col, f]; subs.push(s); last ? tell(s) : subs.length === 1 && pull() } }) }),
  };
  const b64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(b) });
  const sample = {
    limits: async () => ({ images: { maxCount: 4 } }),
    json: async (prompt, { images = [], signal } = {}) => { const { text } = await post('/api/sort', { prompt, images: await Promise.all(images.map(b64)) }, signal), m = /\{[\s\S]*\}/.exec(text); try { return JSON.parse(m[0]) } catch { throw { code: 'invalid_json' } } },
  };
  window.WEB = true;
  window.claude = { use: async n => n === 'db' ? db : n === 'user' ? { can: async () => true } : n === 'sample' && ai ? sample : null };
})();
