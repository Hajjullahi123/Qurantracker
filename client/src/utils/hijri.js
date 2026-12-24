// Hijri (Umm al-Qura) date for display next to the Gregorian one. Returns '' where the browser lacks the calendar.
import { getLang } from '../i18n';
const mk = loc => {
  try { return new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); }
  catch { return null; }
};
const fmt = getLang() === 'ar' ? mk('ar-u-ca-islamic-umalqura-nu-latn') : mk('en-u-ca-islamic-umalqura');

export const hijriDate = value => {
  if (!fmt || !value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  try {
    const out = fmt.format(d);
    return /\d{4}/.test(out) ? `${out.replace(/\s*(AH|ه|هـ)\s*$/i, '')} ${getLang() === 'ar' ? 'هـ' : 'AH'}` : '';
  } catch { return ''; }
};
