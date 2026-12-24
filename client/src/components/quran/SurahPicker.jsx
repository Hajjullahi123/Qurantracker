import React from 'react';
import { SURAHS, surahInfo, juzOf } from '../../utils/quranData';
import { t } from '../../i18n';

// Surah + ayah range picker. Keeps ayah numbers inside the real surah length and works out the juz.
// value: { surahNumber, ayahStart, ayahEnd }   onChange(next) receives the same shape plus { surah, juz }.
export default function SurahPicker({ value, onChange, compact = false, disabled = false }) {
  const n = value.surahNumber ? Number(value.surahNumber) : null;
  const info = n ? surahInfo(n) : null;
  const cls = `w-full border-0 rounded-xl bg-white shadow-sm ${compact ? 'px-2 py-2 text-sm' : 'px-4 py-3'}`;

  const emit = (patch) => {
    const next = { ...value, ...patch };
    const inf = next.surahNumber ? surahInfo(Number(next.surahNumber)) : null;
    if (inf) {
      const clamp = v => (v === '' || v == null ? '' : Math.min(Math.max(1, Number(v)), inf.ayahs));
      next.ayahStart = clamp(next.ayahStart);
      next.ayahEnd = clamp(next.ayahEnd);
      if (next.ayahStart === '' && next.ayahEnd !== '') next.ayahStart = 1;
      if (next.ayahStart !== '' && next.ayahEnd !== '' && next.ayahEnd < next.ayahStart) next.ayahEnd = next.ayahStart;
      next.surah = inf.en;
      next.juz = juzOf(inf.n, next.ayahStart || 1) || '';
    } else {
      next.surah = '';
      next.juz = '';
    }
    onChange(next);
  };

  return (
    <div className={compact ? 'space-y-1' : 'space-y-3'}>
      <select
        disabled={disabled}
        value={n || ''}
        onChange={(e) => emit({ surahNumber: e.target.value ? Number(e.target.value) : '', ayahStart: '', ayahEnd: '' })}
        className={cls}
        aria-label={t("Surah")}
      >
        <option value="">{compact ? t("Surah…") : t("-- Choose Surah --")}</option>
        {SURAHS.map(s => <option key={s.n} value={s.n}>{s.n}. {s.en} · {s.ar}</option>)}
      </select>
      <div className="flex items-center gap-2">
        <input
          type="number" inputMode="numeric" min="1" max={info?.ayahs || 286} disabled={disabled || !info}
          value={value.ayahStart ?? ''} placeholder={t("From")}
          onChange={(e) => emit({ ayahStart: e.target.value })}
          className={cls} aria-label={t("Ayah from")}
        />
        <span className="text-gray-400">–</span>
        <input
          type="number" inputMode="numeric" min="1" max={info?.ayahs || 286} disabled={disabled || !info}
          value={value.ayahEnd ?? ''} placeholder={info ? `To (of ${info.ayahs})` : t("To")}
          onChange={(e) => emit({ ayahEnd: e.target.value })}
          className={cls} aria-label={t("Ayah to")}
        />
      </div>
      {!compact && info && (
        <p className="text-xs text-slate-500 max-w-none text-left">
          {t('{name} has {n} ayahs', { name: info.en, n: info.ayahs })}{value.juz ? ` · ${t('Juz')} ${value.juz}` : ''}
        </p>
      )}
    </div>
  );
}
