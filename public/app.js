/* Work plans board.
   Stored data (db):
     tasks/{id}: {mgr, order, title, q: {"1": {in, actions, weekly, status: ""|"on"|"off", notes, with: [person ids]}, ...}}
       One task, one name; each quarter it belongs to (in: true) has its own actions (quarterly task), monthly actions (weekly, its first name), status, notes and partners (with).
     talks/{id}: {mgr, q, text, done, at}   discussion notes of one manager in one quarter */
const App = (() => {
  const $ = s => document.querySelector(s);
  const MGR = [['nirit', 'נירית'], ['sivan', 'סיון'], ['yael', 'יעל'], ['ribi', 'ריבי'], ['amit', 'עמית']].map(([id, name]) => ({ id, name }));
  /* who a task can be shared with: the managers and Liel */
  const TEAM = [['sivan', 'סיון'], ['ribi', 'ריבי'], ['nirit', 'נירית'], ['amit', 'עמית'], ['yael', 'יעל'], ['liel', 'ליאל']].map(([id, name]) => ({ id, name }));
  const team = v => TEAM.filter(p => Array.isArray(v) && v.includes(p.id)).map(p => p.id), teamNames = v => team(v).map(id => TEAM.find(p => p.id === id).name).join(', ');
  const QN = ['1', '2', '3', '4'], MONTHS = { 1: 'ינואר עד מרץ', 2: 'אפריל עד יוני', 3: 'יולי עד ספטמבר', 4: 'אוקטובר עד דצמבר' };
  const mgrName = id => MGR.find(m => m.id === id)?.name || '';
  const view = { mgr: 'nirit', q: '1' };
  const S = { tasks: new Map(), talks: new Map() };           // what the store last said
  const pend = new Map();                                     // path -> fields typed here and not confirmed yet
  let db = null, user = null, live = { tasks: false, talks: false }, canWrite = true;

  const el = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) k.startsWith('on') ? n.addEventListener(k.slice(2), v) : k in n && k !== 'list' ? n[k] = v : n.setAttribute(k, v); n.append(...kids.filter(k => k != null)); return n };
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  const clone = v => JSON.parse(JSON.stringify(v ?? {}));
  const merge = (a, b) => { for (const [k, v] of Object.entries(b)) a[k] = isObj(v) ? merge(isObj(a[k]) ? a[k] : {}, v) : v; return a };
  const newId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const str = v => typeof v === 'string' ? v : '';

  /* ---------- reading ---------- */
  const all = col => { const out = new Map(); for (const [id, d] of S[col]) out.set(id, pend.has(col + '/' + id) ? merge(clone(d), pend.get(col + '/' + id)) : d); return out };
  const inQ = (t, q) => t.q?.[q]?.in === true;
  const quarters = t => QN.filter(q => inQ(t, q));
  const byOrder = ([a, x], [b, y]) => (x.order ?? 1e15) - (y.order ?? 1e15) || a.localeCompare(b);
  const tasksOf = (mgr, q, src = all('tasks')) => [...src].filter(([, t]) => t.mgr === mgr && (!q || inQ(t, q))).sort(byOrder);
  const blank = t => !str(t.title).trim() && QN.every(q => !str(t.q?.[q]?.actions).trim() && !str(t.q?.[q]?.weekly).trim() && !str(t.q?.[q]?.notes).trim() && !t.q?.[q]?.status && !team(t.q?.[q]?.with).length);

  /* ---------- saving: one write at a time per document, only the fields that changed ---------- */
  const timers = new Map(), chain = new Map(); let failed = false;
  const saved = (t, bad) => { const s = $('#saved'); s.textContent = t; s.classList.toggle('bad', !!bad) };
  const edit = (path, patch, now) => {
    pend.set(path, merge(pend.get(path) || {}, patch));
    clearTimeout(timers.get(path)); timers.set(path, setTimeout(() => flush(path), now ? 0 : 700));
    saved('שומר…');
  };
  const run = (path, job) => { const p = (chain.get(path) || Promise.resolve()).then(job); chain.set(path, p.catch(() => {})); return p };
  const flush = path => {
    clearTimeout(timers.get(path)); timers.delete(path);
    return run(path, async () => {
      const patch = pend.get(path); if (!patch || !db) return;
      const sent = clone(patch);
      try {
        await db.doc(path).update(sent);
        /* keep only what was typed while the write was on its way */
        const [col, id] = path.split('/'), rest = diff(sent, pend.get(path) || {});
        if (S[col].has(id)) S[col].set(id, merge(clone(S[col].get(id)), sent));
        rest ? pend.set(path, rest) : pend.delete(path);
        failed = false; if (!pend.size) { saved('נשמר'); hide('fail') }
      } catch (e) { await trouble(e, path) }
    });
  };
  const diff = (a, b) => { const o = {}; for (const k in b) { if (isObj(b[k]) && isObj(a[k])) { const d = diff(a[k], b[k]); if (d) o[k] = d } else if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) o[k] = b[k] } return Object.keys(o).length ? o : null };
  const flushAll = () => Promise.all([...pend.keys()].map(flush));
  async function trouble(e, path) {
    if (e?.code === 'invalid_argument') {
      if (await user?.can('data.write').catch(() => null) !== true) { readOnly(); return }
      const [col, id] = path.split('/');
      if (!S[col].has(id)) { pend.delete(path); return }       // removed by someone else meanwhile
    }
    failed = true; saved('לא נשמר', true);
    show('fail', e?.code === 'quota_exceeded' ? 'השינוי לא נשמר, כי שטח האחסון של המערכת מלא.' : 'השינוי האחרון עוד לא נשמר. הטקסט נשאר כאן, וננסה שוב אוטומטית.');
    clearTimeout(trouble.t); trouble.t = setTimeout(flushAll, 6000);
  }
  const put = async (path, data) => run(path, async () => { data ? await db.doc(path).set(data) : await db.doc(path).delete() });
  /* whole-document changes (add, delete, move, import, undo): on screen at once, put back if the write fails */
  async function commit(changes, shown) {
    await flushAll();
    const before = [];
    for (const [path, data] of changes) { const [col, id] = path.split('/'); before.push([path, S[col].has(id) ? clone(S[col].get(id)) : null]); data ? S[col].set(id, data) : S[col].delete(id) }
    saved('שומר…'); draw(); shown?.();
    for (let i = 0; i < changes.length; i++) {
      try { await put(...changes[i]) } catch (e) {
        for (const [path, data] of before.slice(i)) { const [col, id] = path.split('/'); data ? S[col].set(id, data) : S[col].delete(id) }
        commit.partial = i; draw(); await trouble(e, changes[i][0]); clearTimeout(trouble.t); hide('fail'); saved('לא נשמר', true);
        toast(i ? 'רק חלק מהשינויים נשמרו. בדקו את החיבור ונסו שוב.' : 'השינוי לא נשמר. בדקו את החיבור ונסו שוב.', i ? () => commit(before.slice(0, i)) : null);
        return null;
      }
    }
    if (!pend.size) saved('נשמר');
    return before;
  }

  /* ---------- messages ---------- */
  const msgs = new Map(), drawMsg = () => { const m = $('#msg'); m.textContent = [...msgs.values()].join(' '); m.hidden = !msgs.size };
  const show = (k, t) => { msgs.set(k, t); drawMsg() }, hide = k => { msgs.delete(k); drawMsg() };
  let tt; const toast = (text, undo, ms = undo ? 12000 : 4500) => { clearTimeout(tt); const t = $('#toast'), b = t.querySelector('button'); t.querySelector('span').textContent = text; b.hidden = !undo; b.onclick = () => { t.hidden = true; undo?.() }; t.hidden = false; tt = setTimeout(() => t.hidden = true, ms) };
  const ask = (title, text, options) => new Promise(done => { const d = $('#ask'); $('#ask-t').textContent = title; $('#ask-p').textContent = text; $('#ask-b').replaceChildren(...options.map(([v, l, c]) => el('button', { type: 'button', className: 'btn ' + (c || ''), textContent: l, onclick: () => { d.returnValue = v; d.close(v) } }))); d.returnValue = ''; d.onclose = () => done(d.returnValue); d.showModal() });
  function readOnly() { canWrite = false; pend.clear(); saved(''); show('ro', 'יש לך הרשאת צפייה בלבד, ולכן אי אפשר לשנות כאן. מי שמנהל את המערכת יכול לתת הרשאת עריכה מתפריט השיתוף.'); draw() }

  /* ---------- drawing ---------- */
  const X = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';
  /* a text box that grows with its text; `fresh` never touches the box someone is typing in */
  const box = (label, placeholder, oninput, max = 12000) => {
    const t = el('textarea', { rows: 1, maxLength: max, placeholder }); t.setAttribute('aria-label', label);
    const w = el('div', { className: 'grow' }, t); w.dataset.v = '';
    t.addEventListener('input', () => { w.dataset.v = t.value; oninput?.(t.value) });
    w.fresh = v => { if (document.activeElement !== t && t.value !== v) t.value = v; w.dataset.v = t.value; t.readOnly = !canWrite };
    w.area = t; return w;
  };
  /* a button that shows the chosen people and opens a list of checkboxes; onpick gets the new list of ids */
  const people = onpick => {
    let now = []; const cks = TEAM.map(p => { const c = el('input', { type: 'checkbox', value: p.id, onchange: () => { now = TEAM.map(x => x.id).filter(id => id === p.id ? c.checked : now.includes(id)); paint(); place(); onpick(now) } }); return c });
    const list = el('div', { className: 'team', popover: 'auto' }, ...TEAM.map((p, i) => el('label', {}, cks[i], p.name))); list.setAttribute('role', 'group'); list.setAttribute('aria-label', 'בשיתוף');
    const b = el('button', { type: 'button', className: 'with' }), w = el('div', {}, b, list);
    b.popoverTargetElement = list;
    const shut = e => { if (!list.contains(e.target)) list.hidePopover() };
    list.addEventListener('toggle', e => {
      const open = e.newState === 'open'; b.setAttribute('aria-expanded', open);
      window[open ? 'addEventListener' : 'removeEventListener']('scroll', shut, true); window[open ? 'addEventListener' : 'removeEventListener']('resize', shut);
    });
    const place = () => { const r = b.getBoundingClientRect(), h = TEAM.length * 44 + 14, up = r.bottom + h > innerHeight && r.top > h; list.style.right = Math.max(8, document.documentElement.clientWidth - r.right) + 'px'; list.style.top = (up ? r.top - h - 4 : Math.min(r.bottom + 4, Math.max(8, innerHeight - h - 8))) + 'px'; list.style.minWidth = r.width + 'px' };
    list.addEventListener('beforetoggle', e => e.newState === 'open' && place());
    const paint = () => { const n = teamNames(now); b.textContent = n || 'בחירה'; b.classList.toggle('none', !n); b.setAttribute('aria-label', 'בשיתוף: ' + (n || 'לא נבחר')); cks.forEach(c => c.checked = now.includes(c.value)) };
    w.fresh = v => { now = team(v); paint(); b.disabled = !canWrite; if (!canWrite) list.matches(':popover-open') && list.hidePopover() };
    w.fresh([]); return w;
  };
  const rows = new Map(), notes = new Map(); let shown = '';

  function makeRow(id) {
    const { q } = view, path = 'tasks/' + id, get = () => all('tasks').get(id);
    const title = box('מהלך שנתי', 'מהלך שנתי', v => { edit(path, { title: v }); side() }, 400);
    const act = box('משימה רבעונית', 'מה צריך לעשות ברבעון הזה', v => edit(path, { q: { [q]: { actions: v } } }));
    const wk = box('פעולות חודשיות', 'פעולות מקדמות לחודש הקרוב', v => edit(path, { q: { [q]: { weekly: v } } }));
    const nt = box('הערות', 'הערות', v => edit(path, { q: { [q]: { notes: v } } }));
    title.area.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); act.area.focus() } });
    for (const b of [title, act, wk, nt]) b.area.addEventListener('blur', () => pend.has(path) && flush(path));
    const st = [['on', 'במסלול'], ['off', 'לא במסלול']].map(([s, l]) => { const b = el('button', { type: 'button', textContent: l, onclick: () => { edit(path, { q: { [q]: { status: get().q[q].status === s ? '' : s } } }, true); draw() } }); b.dataset.s = s; return b });
    const wt = people(v => { edit(path, { q: { [q]: { with: v } } }, true); side() });
    const qs = QN.map(k => { const b = el('button', { type: 'button', textContent: 'Q' + k, onclick: () => toggleQ(id, [k], !inQ(get(), k)) }); b.dataset.k = k; return b });
    const every = el('button', { type: 'button', className: 'all', textContent: 'כל השנה', onclick: () => toggleQ(id, QN, true) });
    const del = el('button', { type: 'button', className: 'del', innerHTML: X, onclick: () => removeTask(id) });
    const cell = (c, l, ...k) => { const n = el('div', { className: 'cell ' + c }, ...k); n.setAttribute('role', 'cell'); n.dataset.l = l; return n };
    const group = el('div', { className: 'qs' }, ...qs, every); group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'הרבעונים של המשימה');
    const sg = el('div', { className: 'st' }, ...st); sg.setAttribute('role', 'group'); sg.setAttribute('aria-label', 'סטטוס');
    const row = el('div', { className: 'row' }, cell('c-title', '', title, group), cell('c-wt', 'בשיתוף', wt), cell('c-act', 'משימה רבעונית', act), cell('c-wk', 'פעולות חודשיות', wk), cell('c-st', '', sg), cell('c-nt', 'הערות', nt), cell('c-del', '', del));
    row.setAttribute('role', 'row'); row.dataset.id = id;
    row.patch = t => {
      const d = t.q[q] || {}, name = str(t.title) || 'משימה ללא שם';
      title.fresh(str(t.title)); act.fresh(str(d.actions)); wk.fresh(str(d.weekly)); nt.fresh(str(d.notes)); wt.fresh(d.with);
      for (const b of st) { b.setAttribute('aria-pressed', d.status === b.dataset.s); b.disabled = !canWrite }
      for (const b of qs) { const on = inQ(t, b.dataset.k); b.setAttribute('aria-pressed', on); b.disabled = !canWrite; b.title = on ? 'המשימה ב-Q' + b.dataset.k : 'הוספת המשימה גם ל-Q' + b.dataset.k }
      every.hidden = quarters(t).length === 4 || !canWrite;
      del.hidden = !canWrite; del.setAttribute('aria-label', 'הסרת המשימה: ' + name);
    };
    row.title_ = title.area; return row;
  }
  function makeNote(id) {
    const path = 'talks/' + id, text = box('נושא לדיון הנהלה', '', v => edit(path, { text: v }), 4000);
    text.area.addEventListener('blur', () => pend.has(path) && flush(path));
    const ck = el('input', { type: 'checkbox', onchange: () => { edit(path, { done: ck.checked }, true); draw() } }); ck.setAttribute('aria-label', 'עלה לדיון');
    const del = el('button', { type: 'button', className: 'del', innerHTML: X, onclick: async () => { const b = await commit([['talks/' + id, null]]); if (b) toast('הנושא נמחק', () => commit(b)) } }); del.setAttribute('aria-label', 'מחיקת הנושא');
    const n = el('div', { className: 'note' }, el('label', { className: 'ck', title: 'עלה לדיון' }, ck), text, del);
    n.patch = d => { text.fresh(str(d.text)); ck.checked = !!d.done; ck.disabled = del.hidden = !canWrite; n.classList.toggle('done', !!d.done) };
    return n;
  }
  /* keeps rows that stay, so the cursor and an open keyboard are never disturbed */
  function sync(host, cache, list, make, empty) {
    const want = new Set(list.map(([id]) => id));
    for (const [id, n] of cache) if (!want.has(id)) { n.remove(); cache.delete(id) }
    host.querySelector(':scope>.empty')?.remove();
    list.forEach(([id, d], i) => { let n = cache.get(id); if (!n) cache.set(id, n = make(id)); if (host.children[i] !== n) host.insertBefore(n, host.children[i] || null); n.patch(d) });
    if (!list.length && empty) host.append(el('p', { className: 'empty', textContent: empty }));
  }
  const count = (n, one, many) => n === 1 ? one : n + ' ' + many;
  function tally(mgr) {
    const l = tasksOf(mgr, view.q).filter(([, t]) => !blank(t)), on = l.filter(([, t]) => t.q[view.q].status === 'on').length, off = l.filter(([, t]) => t.q[view.q].status === 'off').length;
    return { n: l.length, on, off, none: l.length - on - off };
  }
  function side() {
    const host = $('#people');
    if (!host.children.length) host.append(...MGR.map(m => { const b = el('button', { type: 'button', className: 'person', onclick: () => go(m.id, view.q) }, el('span', { className: 'n br', textContent: m.name }), el('small')); b.dataset.m = m.id; return b }));
    for (const b of host.children) {
      const c = tally(b.dataset.m), s = b.querySelector('small'); b.setAttribute('aria-current', b.dataset.m === view.mgr);
      s.replaceChildren(live.tasks ? c.n ? count(c.n, 'משימה אחת', 'משימות') : 'עוד אין משימות' : '…', ...(c.off ? [', ', el('span', { className: 'r', textContent: c.off + ' לא במסלול' })] : []));
    }
    const c = tally(view.mgr);
    $('#sum').textContent = !live.tasks ? '' : !c.n ? 'עוד לא הוזנו משימות לרבעון הזה.' : [c.on && c.on + ' במסלול', c.off && c.off + ' לא במסלול', c.none && c.none + ' בלי סטטוס'].filter(Boolean).join(', ');
  }
  function draw() {
    const { mgr, q } = view, key = mgr + q;
    const tabs = $('#tabs');
    if (!tabs.children.length) {
      tabs.append(...QN.map(k => { const b = el('button', { type: 'button', className: 'tab', id: 'tab-q' + k, onclick: () => go(view.mgr, k) }, el('b', { className: 'br', textContent: 'Q' + k }), el('small', { textContent: MONTHS[k] })); b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'panel'); b.dataset.q = k; return b }));
      tabs.addEventListener('keydown', e => { const d = { ArrowLeft: 1, ArrowRight: -1 }[e.key]; if (d) { e.preventDefault(); const k = QN[(QN.indexOf(view.q) + d + 4) % 4]; go(view.mgr, k); $('#tab-q' + k).focus() } });
    }
    for (const b of tabs.children) { b.setAttribute('aria-selected', b.dataset.q === q); b.tabIndex = b.dataset.q === q ? 0 : -1 }
    $('#panel').setAttribute('aria-labelledby', 'tab-q' + q);
    $('#who').textContent = `${mgrName(mgr)}, רבעון ${q}`;
    side();
    if (shown !== key) { shown = key; rows.clear(); notes.clear(); $('#rows').replaceChildren(); $('#talks').replaceChildren() }
    $('#add').disabled = $('#talk-add').disabled = $('#talk-new').disabled = !canWrite || !live.tasks || !live.talks;
    $('#imp-open').disabled = $('#add').disabled;
    if (live.tasks) sync($('#rows'), rows, tasksOf(mgr, q), makeRow, 'אין משימות ברבעון הזה. אפשר להוסיף משימה או לייבא תוכנית מקובץ.');
    else if (!$('#rows').children.length) $('#rows').append(el('p', { className: 'empty', textContent: 'טוען את תוכניות העבודה…' }));
    if (live.talks) sync($('#talks'), notes, [...all('talks')].filter(([, d]) => d.mgr === mgr && String(d.q) === q).sort((a, b) => (a[1].at || 0) - (b[1].at || 0) || a[0].localeCompare(b[0])), makeNote);
  }

  /* ---------- actions ---------- */
  const newTask = (mgr, qs, order, title = '') => ({ mgr, order, title, q: Object.fromEntries(qs.map(q => [q, { in: true, actions: '', weekly: '', status: '', notes: '', with: [] }])) });
  const lastOrder = (mgr, src = all('tasks')) => Math.max(0, ...tasksOf(mgr, null, src).map(([, t]) => t.order || 0));
  async function addTask() {
    const id = newId();
    await commit([['tasks/' + id, newTask(view.mgr, [view.q], lastOrder(view.mgr) + 1)]], () => rows.get(id)?.title_.focus());
  }
  /* Adding a task to another quarter takes the place of an empty row there, so the base rows do not pile up */
  const emptyIn = (src, mgr, q, not) => tasksOf(mgr, q, src).find(([id, t]) => id !== not && blank(t) && quarters(t).length === 1);
  async function toggleQ(id, ks, on) {
    const src = all('tasks'), t = clone(src.get(id));
    if (!on && quarters(t).length === 1) return toast('המשימה חייבת להיות לפחות ברבעון אחד. כדי להסיר אותה, לחצו על ה-X שבסוף השורה.');
    const changes = [];
    for (const k of ks) {
      if (inQ(t, k) === on) continue;
      t.q[k] = { actions: '', weekly: '', status: '', notes: '', with: team(t.q[view.q]?.with), ...t.q[k], in: on };
      const e = on && !blank(t) && emptyIn(src, t.mgr, k, id); if (e) { changes.push(['tasks/' + e[0], null]); src.delete(e[0]) }
    }
    const b = await commit([['tasks/' + id, t], ...changes]);
    if (b) toast(on ? ks.length > 1 ? 'המשימה מופיעה עכשיו בכל הרבעונים. לכל רבעון פעולות משלו.' : `המשימה נוספה ל-Q${ks[0]}. שם אפשר לכתוב לה פעולות משלה.` : `המשימה הוסרה מ-Q${ks[0]}.`, () => commit(b));
  }
  async function removeTask(id) {
    const t = clone(all('tasks').get(id)), n = quarters(t).length; let how = 'all';
    if (n > 1) how = await ask('להסיר את המשימה?', `"${str(t.title) || 'משימה ללא שם'}" מופיעה ב-${n} רבעונים.`, [['one', `רק מ-Q${view.q}`, 'navy'], ['all', 'מכל הרבעונים', 'red'], ['', 'ביטול']]);
    if (!how) return;
    if (how === 'one') t.q[view.q].in = false;
    const b = await commit([['tasks/' + id, how === 'one' ? t : null]]);
    if (b) toast(how === 'one' ? `המשימה הוסרה מ-Q${view.q}` : 'המשימה נמחקה', () => commit(b));
  }
  async function addTalk() {
    const t = $('#talk-new'), text = t.value.trim(); if (!text || !canWrite) return;
    t.value = ''; t.parentNode.dataset.v = '';
    if (!await commit([['talks/' + newId(), { mgr: view.mgr, q: view.q, text, done: false, at: Date.now() }]])) { t.value = text; t.parentNode.dataset.v = text }
  }

  function go(mgr, q) { if (document.activeElement?.tagName === 'TEXTAREA') document.activeElement.blur(); view.mgr = mgr; view.q = q; const h = `#${mgr}-q${q}`; if (location.hash !== h) location.hash = h; draw() }
  const readHash = () => { const m = /^#([a-z]+)-q([1-4])$/.exec(location.hash); if (m && mgrName(m[1])) { view.mgr = m[1]; view.q = m[2] } };
  addEventListener('hashchange', () => { readHash(); draw() });
  $('#add').onclick = addTask;
  $('#talk-f').onsubmit = e => { e.preventDefault(); addTalk() };
  $('#talk-new').addEventListener('input', e => e.target.parentNode.dataset.v = e.target.value);
  $('#talk-new').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); addTalk() } });
  addEventListener('pagehide', flushAll); document.addEventListener('visibilitychange', () => document.hidden && flushAll());

  async function start() {
    readHash(); draw();
    if (!window.claude?.use) { show('db', 'השמירה זמינה רק כשפותחים את המערכת מתוך Claude.'); return }
    [db, user] = await Promise.all(['db', 'user'].map(n => claude.use(n).catch(() => null)));
    if (!db) { $('#rows').replaceChildren(el('p', { className: 'empty', textContent: 'כדי לראות ולעדכן את תוכניות העבודה צריך להתחבר לחשבון Claude ולפתוח את הקישור ששותף איתך.' })); return }
    if (await user?.can('data.write').catch(() => null) === false) readOnly();
    const wait = new Set(['tasks', 'talks']), late = setTimeout(() => show('late', 'הנתונים עוד לא הגיעו או שאינם מעודכנים. ממשיכים לנסות.'), 10000);
    for (const col of ['tasks', 'talks']) db.collection(col).limit(1000).onSnapshot(s => {
      if (s.metadata.fromCache && s.empty && !live[col]) return;
      /* a change on its way here must not be undone by an older picture of the store */
      if (s.metadata.fromCache && live[col] === 'sure') return;
      S[col] = new Map(s.docs.map(d => [d.id, d.data()]));
      live[col] = s.metadata.fromCache ? live[col] || 'cache' : 'sure';
      if (!s.metadata.fromCache) { wait.delete(col); if (!wait.size) { clearTimeout(late); hide('late') } }
      draw();
    }, () => { clearTimeout(late); canWrite = false; show('late', 'החיבור לנתונים נותק. סגרו את הדף ופתחו אותו שוב.'); draw() });
  }

  /* a new version of the page keeps text that was not saved yet */
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => ({ view: { ...view }, pend: [...pend], talk: $('#talk-new').value, imp: window.Import?.keep?.() }));
  const boot = d => { if (d?.view) { Object.assign(view, d.view) } if (Array.isArray(d?.pend)) for (const [p, v] of d.pend) pend.set(p, v); if (d?.talk) { $('#talk-new').value = d.talk; $('#talk-new').parentNode.dataset.v = d.talk } start().then(() => { flushAll(); window.Import?.restore?.(d?.imp) }) };
  hot?.ready ? hot.ready(boot) : addEventListener('DOMContentLoaded', () => boot(hot?.data));

  return { $, el, box, people, TEAM, team, MGR, QN, mgrName, view, all, tasksOf, inQ, quarters, blank, clone, str, newId, newTask, lastOrder, emptyIn, commit, toast, ask, go, count };
})();
