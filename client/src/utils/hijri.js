// Hijri (Umm al-Qura) date for display next to the Gregorian one. Returns '' where the browser lacks the calendar.
const fmt = (() => {
  try { return new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); }
  catch { return null; }
})();

export const hijriDate = value => {
  if (!fmt || !value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  try {
    const out = fmt.format(d);
    return /\d{4}/.test(out) ? `${out.replace(/\s*(AH|ه)\s*$/i, '')} AH` : '';
  } catch { return ''; }
};
