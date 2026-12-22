import React from 'react';
import { SURAHS, surahByName } from '../../utils/quranData';

// "Al-Mulk" with the Arabic name beside it. Falls back to the stored text, then to the juz.
const SurahName = ({ record }) => {
  const info = (record.surahNumber && SURAHS[record.surahNumber - 1]) || (record.surah ? surahByName(record.surah) : null);
  const label = info?.en || record.surah || (record.juz ? `Juz ${record.juz}` : '');
  return (
    <>
      {label}
      {info?.ar && <span lang="ar" dir="rtl" className="ml-2 text-emerald-700 font-bold" style={{ fontFamily: "'Amiri','Scheherazade New','Noto Naskh Arabic',serif" }}>{info.ar}</span>}
    </>
  );
};

export default SurahName;
