import React from 'react';
import { tagKeys, tagLabel } from '../../utils/tajweedTags';
import { t } from '../../i18n';

// Read-only list of the tajweed notes saved on an entry (comma separated keys from the server).
const TajweedChips = ({ csv, className = '' }) => {
  const keys = tagKeys(csv);
  if (!keys.length) return null;
  return (
    <div className={`flex flex-wrap gap-1 ${className}`} aria-label="Tajweed notes">
      {keys.map(k => <span key={k} className="px-2 py-0.5 rounded-full bg-gold-50 text-gold-800 border border-gold-200 text-[10px] font-bold">{t(tagLabel(k))}</span>)}
    </div>
  );
};

export default TajweedChips;
