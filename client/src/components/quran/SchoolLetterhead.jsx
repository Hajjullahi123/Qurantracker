import React from 'react';
import { API_BASE_URL } from '../../api';

export const logoSrc = url => (!url ? null : (url.startsWith('data:') || url.startsWith('http') ? url : `${API_BASE_URL}${url.startsWith('/') ? url : '/' + url}`));

// School name, logo, motto and contact line for printed Qur'an documents.
const SchoolLetterhead = ({ settings, color, title, compact = false }) => (
  <div className={`flex items-center gap-4 ${compact ? 'pb-3' : 'pb-4'} border-b-2`} style={{ borderColor: color }}>
    <div className={`${compact ? 'w-14 h-14' : 'w-20 h-20'} flex-shrink-0`}>
      {settings?.logoUrl && <img src={logoSrc(settings.logoUrl)} alt="" className="w-full h-full object-contain" />}
    </div>
    <div className="flex-1 text-center min-w-0">
      <div className={`${compact ? 'text-lg' : 'text-2xl'} font-black uppercase tracking-wider leading-tight`} style={{ color }}>{settings?.schoolName || 'School'}</div>
      {settings?.schoolMotto && <div className="text-[11px] font-bold italic text-gray-700 mt-0.5">{settings.schoolMotto}</div>}
      <div className="text-[9px] font-bold text-gray-600 mt-0.5">
        {[settings?.schoolAddress || settings?.address, (settings?.schoolPhone || settings?.phone) && `Tel: ${settings?.schoolPhone || settings?.phone}`, settings?.schoolEmail || settings?.email].filter(Boolean).join(' | ')}
      </div>
      {title && <div className="mt-2 inline-block border-b-2 px-4 text-sm font-black uppercase tracking-widest italic" style={{ borderColor: color }}>{title}</div>}
    </div>
    <div className={`${compact ? 'w-14' : 'w-20'} flex-shrink-0`} />
  </div>
);

export default SchoolLetterhead;
