import React from 'react';
import { getLang, setLang } from '../i18n';

// One button that switches between English and Arabic. It shows the language you can switch to.
const LanguageToggle = ({ className = '' }) => {
  const arabic = getLang() === 'ar';
  return (
    <button
      type="button"
      onClick={() => setLang(arabic ? 'en' : 'ar')}
      lang={arabic ? 'en' : 'ar'}
      aria-label={arabic ? 'Switch to English' : 'التبديل إلى العربية'}
      className={`px-2.5 py-1.5 rounded-lg text-xs font-black border border-slate-200 bg-white text-slate-700 hover:border-slate-300 ${className}`}
    >
      {arabic ? 'English' : 'العربية'}
    </button>
  );
};

export default LanguageToggle;
