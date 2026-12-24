// Interface language: English or Arabic. The choice is kept on the device; changing it reloads the page so every screen,
// the text direction and the fonts start from one consistent state.
// t("English text") returns the Arabic when it is known and the English text otherwise, so a missing translation never breaks a screen.
// Use {name} in a sentence for values that change: t('Last sent: {date}', { date }).
import ar from './ar';

const KEY = 'ha:lang';
export const LANGS = { en: { label: 'English', dir: 'ltr' }, ar: { label: 'العربية', dir: 'rtl' } };

let current = 'en';
try { const v = localStorage.getItem(KEY); if (v && LANGS[v]) current = v; } catch (e) { /* storage blocked */ }

export const getLang = () => current;
export const isRtl = () => LANGS[current].dir === 'rtl';

// Sentences built by the server with numbers inside. Each pattern maps to an Arabic sentence.
const AR_PATTERNS = [
  [/^No entry for (\d+) days$/, n => `لا إدخال منذ ${n} يومًا`],
  [/^(\d+) juz overdue for revision$/, n => `${n} أجزاء متأخرة المراجعة`],
  [/^Mostly Poor or Fair this month$/, () => 'معظم التقييمات ضعيف أو مقبول هذا الشهر'],
  [/^(\d+) days? ago$/, n => `منذ ${n} يومًا`],
];

export function t(text, vars) {
  if (typeof text !== 'string' || !text) return text;
  let out = text;
  if (current === 'ar') {
    if (Object.prototype.hasOwnProperty.call(ar, text)) out = ar[text];
    else {
      for (const [re, fn] of AR_PATTERNS) { const m = re.exec(text); if (m) { out = fn(...m.slice(1)); break; } }
      if (out === text && /^(Failed to|Could not|Unable to) /.test(text)) out = 'تعذّر إكمال العملية. حاول مرة أخرى.'; // any other server or network failure message
    }
  }
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
  return out;
}

// Locale for dates: Arabic month and day names with Western digits (the rest of the app uses Western digits).
export const dateLocale = (fallback) => (current === 'ar' ? 'ar-u-nu-latn' : fallback);

export function setLang(lang) {
  if (!LANGS[lang] || lang === current) return;
  try { localStorage.setItem(KEY, lang); } catch (e) { /* storage blocked */ }
  window.location.reload();
}

// Direction and language on <html>, set before the first paint.
if (typeof document !== 'undefined') {
  document.documentElement.lang = current;
  document.documentElement.dir = LANGS[current].dir;
}
