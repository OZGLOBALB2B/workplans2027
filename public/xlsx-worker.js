/* Reads a workbook away from the page: file bytes in, plain rows of text out. */
importScripts('vendor/xlsx.min.js');
onmessage = ({ data }) => {
  try {
    const wb = XLSX.read(data, { type: 'array', cellDates: false }), out = [];
    wb.SheetNames.forEach((name, i) => {
      if (wb.Workbook?.Sheets?.[i]?.Hidden) return;
      const ws = wb.Sheets[name]; if (!ws?.['!ref']) return;
      const all = XLSX.utils.decode_range(ws['!ref']), last = { r: Math.min(all.e.r, 1500), c: Math.min(all.e.c, 60) };
      const text = c => c ? String(c.t === 'e' ? '' : c.w ?? c.v ?? '').replace(/\r\n?/g, '\n').trim() : '';
      const rows = [];
      for (let r = 0; r <= last.r; r++) { const row = []; for (let c = 0; c <= last.c; c++) row.push(text(ws[XLSX.utils.encode_cell({ r, c })])); rows.push(row) }
      for (const m of ws['!merges'] || []) for (let r = m.s.r; r <= Math.min(m.e.r, last.r); r++) for (let c = m.s.c; c <= Math.min(m.e.c, last.c); c++) rows[r][c] = rows[m.s.r]?.[m.s.c] || '';
      const keep = rows.filter(r => r.some(Boolean)); if (keep.length) out.push({ name, rows: keep, cut: all.e.r > last.r || all.e.c > last.c });
    });
    postMessage({ sheets: out });
  } catch (e) { postMessage({ error: /password|encrypt/i.test(e?.message) ? 'locked' : 'unreadable' }) }
};
