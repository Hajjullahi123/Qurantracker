import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SURAHS } from '../../utils/quranData';
import { loadMushaf, clampPage, pageOfAyah, pageContent, firstPageOfJuz, toArabicDigits, TOTAL_PAGES } from '../../utils/mushaf';
import { t } from '../../i18n';
import '../../components/quran/mushaf.css';

const SIZES = [22, 26, 30, 36, 44];
const readSize = () => { try { const v = parseInt(localStorage.getItem('ha:mushafSize'), 10); return SIZES.includes(v) ? v : 30; } catch { return 30; } };
const surahName = n => SURAHS[n - 1]?.ar || '';
const selCls = 'border border-slate-200 rounded-xl px-2 py-2 bg-white text-sm';

const QuranMushaf = () => {
  const [params, setParams] = useSearchParams();
  const [m, setM] = useState(null);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(readSize());
  const ready = useRef(false);
  const touch = useRef(null);

  useEffect(() => { loadMushaf().then(setM).catch(() => setFailed(true)); }, []);

  // Where to open: ?page=N, or ?surah=S&from=A (the ayahs from..to are highlighted).
  const mark = useMemo(() => {
    const s = parseInt(params.get('surah'), 10), from = parseInt(params.get('from'), 10) || 1;
    const to = parseInt(params.get('to'), 10) || from;
    return Number.isInteger(s) ? { surah: s, from: Math.min(from, to), to: Math.max(from, to) } : null;
  }, [params]);

  useEffect(() => {
    if (!m || ready.current) return;
    ready.current = true;
    setPage(params.get('page') ? clampPage(params.get('page')) : mark ? pageOfAyah(m, mark.surah, mark.from) : 1);
  }, [m, params, mark]);

  const go = n => {
    const p = clampPage(n);
    setPage(p);
    setParams(prev => { const next = new URLSearchParams(prev); next.set('page', String(p)); return next; }, { replace: true });
    window.scrollTo({ top: 0 });
  };
  useEffect(() => {
    const onKey = e => { if (e.key === 'ArrowLeft') go(page + 1); else if (e.key === 'ArrowRight') go(page - 1); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const resize = d => { const i = Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(size) + d)); setSize(SIZES[i]); try { localStorage.setItem('ha:mushafSize', String(SIZES[i])); } catch { /* storage blocked */ } };

  const content = useMemo(() => (m ? pageContent(m, page) : null), [m, page]);
  const isMarked = (surah, n) => mark && mark.surah === surah && n >= mark.from && n <= mark.to;
  const firstBlock = content?.blocks[0];

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div><h1 className="text-2xl font-black text-slate-900 text-left mb-0">{t('Mushaf')}</h1>
          <p className="text-sm text-slate-500 text-left m-0">{t('Read the Qur\'an page by page, as in the Madinah mushaf.')}</p></div>
        <div className="flex items-center gap-1" role="group" aria-label={t('Text size')}>
          <button onClick={() => resize(-1)} disabled={size === SIZES[0]} className="w-10 h-10 rounded-xl border border-slate-200 bg-white font-bold disabled:opacity-40" aria-label={t('Smaller text')}>A−</button>
          <button onClick={() => resize(1)} disabled={size === SIZES[SIZES.length - 1]} className="w-10 h-10 rounded-xl border border-slate-200 bg-white font-bold disabled:opacity-40" aria-label={t('Larger text')}>A+</button>
        </div>
      </div>

      {m && (
        <div className="flex flex-wrap gap-2 items-center">
          <select aria-label={t('Surah')} value={firstBlock?.surah || 1} onChange={e => go(pageOfAyah(m, e.target.value, 1))} className={selCls}>
            {SURAHS.map(s => <option key={s.n} value={s.n}>{s.n}. {s.en} · {s.ar}</option>)}
          </select>
          <select aria-label={t('Juz')} value={content?.juz || 1} onChange={e => go(firstPageOfJuz(m, e.target.value))} className={selCls}>
            {Array.from({ length: 30 }, (_, i) => <option key={i + 1} value={i + 1}>{t('Juz')} {i + 1}</option>)}
          </select>
          <label className="flex items-center gap-1 text-sm text-slate-500">{t('Page')}
            <input type="number" min="1" max={TOTAL_PAGES} value={page} onChange={e => e.target.value && go(e.target.value)} className={`${selCls} w-20`} dir="ltr" /></label>
        </div>
      )}

      {failed && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{t('The mushaf could not be loaded. Check the connection and try again.')}</div>}
      {!m && !failed && <div className="h-96 rounded-2xl bg-slate-100 animate-pulse" />}

      {content && (
        <div className="relative"
          onTouchStart={e => { touch.current = e.touches[0].clientX; }}
          onTouchEnd={e => { if (touch.current == null) return; const dx = e.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(dx) > 70) go(page + (dx > 0 ? 1 : -1)); }}>
          <article className="mushaf-page bg-[#fffdf5] border border-amber-200 rounded-2xl shadow-sm px-4 sm:px-8 py-5" dir="rtl" lang="ar" style={{ fontSize: size }}>
            <header className="flex items-center justify-between text-sm text-amber-900/70 mb-3" style={{ fontSize: 15 }}>
              <span>{t('Juz')} {toArabicDigits(content.juz)}</span>
              <span>{content.blocks.map(b => surahName(b.surah)).join(' · ')}</span>
            </header>
            {content.blocks.map(b => (
              <section key={b.surah}>
                {b.opens && (
                  <div className="mushaf-surah-head">
                    <div>سورة {surahName(b.surah)}</div>
                    {b.surah !== 1 && b.surah !== 9 && <div className="mushaf-bismillah">{m.s[0][0]}</div>}
                  </div>
                )}
                <p className="mushaf-text">
                  {b.ayahs.map(a => (
                    <React.Fragment key={a.n}>
                      <span className={isMarked(b.surah, a.n) ? 'mushaf-mark' : ''}>{a.text}{' '}<span className="mushaf-end">{' ﴿'}{toArabicDigits(a.n)}{'﴾'}</span>{' '}</span>
                    </React.Fragment>
                  ))}
                </p>
              </section>
            ))}
            <footer className="text-center text-amber-900/70 mt-3" style={{ fontSize: 15 }}>{toArabicDigits(page)}</footer>
          </article>
        </div>
      )}

      {m && (
        <div className="flex items-center justify-between gap-2">
          {/* The mushaf is read from right to left: the next page is on the left. */}
          <button onClick={() => go(page - 1)} disabled={page <= 1} className="px-5 py-3 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-700 disabled:opacity-40">{t('Previous page')}</button>
          <span className="text-xs text-slate-500" dir="ltr">{page} / {TOTAL_PAGES}</span>
          <button onClick={() => go(page + 1)} disabled={page >= TOTAL_PAGES} className="px-5 py-3 rounded-xl bg-emerald-600 text-white text-sm font-bold disabled:opacity-40">{t('Next page')}</button>
        </div>
      )}
      <p className="text-[11px] text-slate-400 text-left m-0">{t('Text: The Noble Qur\'an Encyclopedia (Uthmani, Hafs), CC BY-SA 4.0. Font: Amiri Quran.')}</p>
    </div>
  );
};
export default QuranMushaf;
