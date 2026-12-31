# תוכניות עבודה 2027

לוח תוכניות העבודה הרבעוניות של הנהלת OZ Global B2B: משימה שנתית, משימה רבעונית, סטטוס, הערות והערות לדיון, עם ייבוא מ-Word, Excel ו-PDF.

## התקנה ב-Vercel

1. חיבור המאגר לפרויקט חדש ב-Vercel.
2. Storage ← Neon ← Connect. המשתנה `DATABASE_URL` נוצר אוטומטית, והטבלאות נוצרות בכניסה הראשונה.
3. Settings ← Environment Variables:
   - `APP_PASSWORD`: סיסמת הכניסה, 12 תווים לפחות. החלפת הסיסמה מנתקת את כולם.
   - `ANTHROPIC_API_KEY`: לא חובה. בלעדיו הייבוא מזהה רק טבלאות Word ו-Excel לפי כותרות, ו-PDF לא נקלט.
4. Redeploy.

## מבנה

- `public/`: הדף. `app.js` הוא הטבלה, `import.js` הייבוא, `platform.js` החיבור ל-API.
- `api/`: `login` (כניסה), `data` (קריאה ושמירה), `sort` (שיבוץ קובץ עם Claude).
- `lib/`: מסד הנתונים והכניסה.
- `test/`: הרצה עם `npm install && npm test`.
