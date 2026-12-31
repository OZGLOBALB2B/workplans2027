const SAY = { wrong: 'הסיסמה לא נכונה.', wait: 'היו יותר מדי ניסיונות. נסו שוב בעוד רבע שעה.', setup: 'ההתקנה עוד לא הושלמה. צריך לחבר מסד נתונים ולהגדיר סיסמה של 12 תווים לפחות ב-Vercel, ואז לפרוס מחדש.', database: 'אין כרגע חיבור למסד הנתונים. נסו שוב בעוד רגע.' };
const f = document.querySelector('form'), e = document.querySelector('#e'), b = document.querySelector('button');
f.onsubmit = async ev => {
  ev.preventDefault(); b.disabled = true; e.textContent = '';
  try { const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: document.querySelector('#p').value }) }); if (r.ok) { location.replace('/' + location.hash); return } e.textContent = SAY[(await r.json().catch(() => ({}))).error] || 'הכניסה נכשלה. נסו שוב.' } catch { e.textContent = 'אין חיבור לרשת. נסו שוב.' }
  b.disabled = false;
};
