/* dpo-check.js — שאלון "בדיקת חובת מינוי ממונה על הגנת הפרטיות".
   פועל בדפדפן בלבד: אין שליחה לשרת, אין Analytics, אין שמירה (לא cookies, לא localStorage). */
(() => {
  const form = document.querySelector('[data-dpo-check]');
  if (!form) return;
  const out = document.getElementById('dpo-result');
  const err = document.getElementById('dpo-error');
  const Q = ['q1', 'q2', 'q3', 'q4'];

  const after = `
    <p>להרחבה: <a href="../../articles/dpo-appointment/">מי חייב למנות ממונה על הגנת הפרטיות?</a></p>
    <p><a class="btn btn--gold" href="#area=privacy">לפנייה בנושא ממונה על הגנת הפרטיות</a></p>`;

  const RESULTS = {
    likely: ['סביר שחלה עליכם חובת מינוי', 'לפי התשובות, סביר שחלה עליכם חובת מינוי.'],
    maybe: ['ייתכן שחלה עליכם חובת מינוי', 'ייתכן שחלה עליכם חובת מינוי. אין סף מספרי קבוע ל"היקף ניכר", והבחינה פרטנית.'],
    unsure: ['נדרשת בחינה פרטנית', 'נדרשת בחינה פרטנית.'],
    none: ['לא נראה שחלה חובת מינוי', 'לפי התשובות לא נראה שחלה חובת מינוי. עם זאת, רוב החובות האחרות בחוק חלות על כל ארגון שמחזיק מידע אישי, והרשות ממליצה לשקול מינוי וולונטרי. מומלץ לתעד את הבדיקה.'],
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const a = {};
    Q.forEach((q) => { const c = form.querySelector(`input[name="${q}"]:checked`); a[q] = c ? c.value : ''; });
    const missing = Q.filter((q) => !a[q]);
    if (missing.length) {
      err.textContent = `נא לענות על כל השאלות (חסרות ${missing.length}).`;
      out.innerHTML = '';
      form.querySelector(`input[name="${missing[0]}"]`).focus();
      return;
    }
    err.textContent = '';
    const v = Object.values(a);
    const key = a.q1 === 'yes' || a.q2 === 'yes' ? 'likely'
      : a.q3 === 'yes' || a.q4 === 'yes' ? 'maybe'
      : v.includes('unsure') ? 'unsure' : 'none';
    const [title, text] = RESULTS[key];
    out.innerHTML = `<div class="callout"><h3>${title}</h3><p>${text}</p>${after}</div>`;
  });

  form.addEventListener('reset', () => { out.innerHTML = ''; err.textContent = ''; });
})();
