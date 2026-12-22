import React, { useEffect, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { API_BASE_URL } from '../../api';
import { formatDateVerbose } from '../../utils/formatters';
import { getCardCode } from '../../utils/cardCodes';

// One card face is drawn at 360 x 580 px (the shape of a credit-card-size ID, portrait).
// ScaledFace shrinks it for the screen or for printing without changing the design.
export const FACE_W = 360;
export const FACE_H = 580;
export const PRINT_SCALE = 0.5578; // 360px -> 53.1mm wide, 580px -> 85.6mm tall (standard ID card size)

export const ScaledFace = ({ scale = 1, className = '', children }) => (
  <div
    className={`idc-face ${className}`}
    style={{ width: FACE_W * scale, height: FACE_H * scale, overflow: 'hidden', borderRadius: `${2.5 * 16 * scale}px` }}
  >
    <div className="idc-inner" style={{ width: FACE_W, height: FACE_H, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
      {children}
    </div>
  </div>
);

const resolvePhoto = (u) => (u ? (u.startsWith('data:') || u.startsWith('http') ? u : `${API_BASE_URL}${u}`) : null);

const DEFAULT_MOTTO = 'In Pursuit of Knowledge and Excellence'; // the settings hook's stand-in when a school has none

const mottoOf = (schoolSettings) => {
  const m = schoolSettings?.schoolMotto;
  return m && m !== DEFAULT_MOTTO && m !== 'System' ? m : '';
};

// person: { kind, firstName, middleName, lastName, photoUrl, idNumber, className, roleLabel, bloodGroup, expires }
export const CardFront = ({ person, schoolSettings }) => {
  const photoSrc = resolvePhoto(person.photoUrl);
  const statusColor = person.kind === 'student' ? 'bg-green-500' : 'bg-blue-500';
  return (
        <div className="w-[360px] h-[580px] rounded-[2.5rem] overflow-hidden relative bg-slate-50 border border-gray-200 flex-shrink-0">

          {/* Top Decorative Header */}
          <div className="h-48 bg-primary relative overflow-hidden">
            {/* Abstract Background Patterns */}
            <div className="absolute inset-0 opacity-20">
              <svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" className="absolute -top-10 -right-10 w-48 h-48 text-white fill-current">
                <path d="M44.7,-76.4C58.1,-69.2,69.5,-57.4,77.4,-44C85.3,-30.6,89.7,-15.3,89.5,-0.1C89.3,15.1,84.5,30.2,76.3,43.3C68.1,56.4,56.5,67.5,43,75.4C29.5,83.3,14.7,88.1,-0.1,88.3C-15,88.5,-30,84.1,-43.5,76.1C-57.1,68.2,-69.2,56.7,-77.2,43.1C-85.2,29.5,-89,13.8,-88.7,-1.8C-88.4,-17.4,-84,-32.8,-75.4,-45.9C-66.8,-59,-54,-69.8,-40.1,-76.6C-26.2,-83.4,-13.1,-86.2,0.8,-87.6C14.7,-89,29.3,-89,44.7,-76.4Z" transform="translate(100 100)" />
              </svg>
              <svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" className="absolute -bottom-10 -left-10 w-32 h-32 text-white fill-current">
                <path d="M41.5,-73.4C54.1,-67.2,64.8,-56.3,72.4,-43.5C80,-30.7,84.5,-16.1,84.1,-1.5C83.7,13.1,78.4,27.7,70,40C61.6,52.3,50,62.3,37,69.3C24,76.3,11.6,80.3,-0.6,81.4C-12.8,82.5,-25.6,80.7,-37.8,74.5C-50,68.3,-61.6,57.7,-69.6,44.9C-77.5,32.1,-81.9,17.1,-81.6,2.1C-81.2,-12.9,-76.2,-27.9,-67.5,-40.4C-58.8,-52.9,-46.4,-62.9,-33.2,-69.1C-20,-75.3,-6,-77.7,8.3,-79.1C22.6,-80.5,35.2,-79.6,41.5,-73.4Z" transform="translate(100 100)" />
              </svg>
            </div>
            
            <div className="absolute inset-0 bg-gradient-to-b from-black/20 to-transparent"></div>
            
            <div className="relative z-10 p-6 flex flex-col items-center">
              <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md px-4 py-2 rounded-full border border-white/20">
                {schoolSettings?.logoUrl && (
                  <img src={schoolSettings.logoUrl} alt="" className="h-6 w-6 object-contain brightness-110" />
                )}
                <span className="text-white text-[10px] font-bold tracking-widest uppercase">
                  {schoolSettings?.schoolName || 'ACADEMY PORTAL'}
                </span>
              </div>
            </div>
          </div>

          {/* Photo Section */}
          <div className="flex justify-center -mt-20 relative z-20">
            <div className="relative">
              <div className="w-40 h-40 rounded-full border-[6px] border-white shadow-xl overflow-hidden bg-gray-100">
                {photoSrc ? (
                  <img src={photoSrc} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gray-200">
                    <span className="text-4xl font-black text-gray-400">{person.firstName?.[0]}{person.lastName?.[0]}</span>
                  </div>
                )}
              </div>
              {/* Verified Badge */}
              <div className={`absolute bottom-2 right-2 ${statusColor} text-white p-1.5 rounded-full border-4 border-white shadow-lg`}>
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                </svg>
              </div>
            </div>
          </div>

          {/* Identity Section */}
          <div className="p-6 text-center">
            <h1 className="text-2xl font-black text-gray-900 tracking-tight leading-tight">
              {person.firstName} {person.middleName || ''} <br /> {person.lastName}
            </h1>
            <div className="mt-2 inline-block px-4 py-1 bg-primary/10 rounded-full">
              <span className="text-xs font-black text-primary uppercase tracking-widest">{person.roleLabel}</span>
            </div>
          </div>

          {/* Details Table */}
          <div className="px-8 mt-2 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">ID NUMBER</p>
                <p className="text-sm font-bold text-gray-800">{person.idNumber}</p>
              </div>
              {person.kind === 'student' ? (
                <div>
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">CLASS</p>
                  <p className="text-sm font-bold text-gray-800">{person.className || '---'}</p>
                </div>
              ) : (
                <div>
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">{person.bloodGroup ? 'BLOOD GROUP' : 'CARD TYPE'}</p>
                  <p className={`text-sm font-bold ${person.bloodGroup ? 'text-red-600' : 'text-gray-800'}`}>{person.bloodGroup || 'Staff'}</p>
                </div>
              )}
            </div>

            <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100">
              <div className="flex items-center justify-between">
                <div className="flex flex-col">
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">EXPIRES ON</p>
                  <p className="text-sm font-black text-primary">
                    {person.expires}
                  </p>
                </div>
                <div className="flex flex-col items-center">
                  <p className="text-[8px] font-bold text-gray-300 uppercase tracking-widest mb-1">SCAN BACK ↓</p>
                  <div className="w-6 h-6 flex items-center justify-center">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5 text-gray-400">
                      <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/>
                      <rect x="3" y="14" width="7" height="7" rx="1"/>
                      <path d="M14 14h2v2h-2zM18 14h3v2h-3zM14 18h2v3h-2zM18 18h3v3h-3z"/>
                    </svg>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Footer Bar */}
          <div className="absolute bottom-0 left-0 right-0 h-2 bg-primary"></div>
        </div>

  );
};

export const CardBack = ({ person, schoolSettings }) => {
  // The QR holds the number plus a security code from the server. Until it arrives the plain number is used.
  const [qrValue, setQrValue] = useState(null);
  useEffect(() => {
    let live = true;
    setQrValue(null);
    if (person.idNumber) getCardCode(person.idNumber).then(code => { if (live) setQrValue(code || person.idNumber); });
    return () => { live = false; };
  }, [person.idNumber]);
  const motto = mottoOf(schoolSettings);
  return (
        <div className="w-[360px] h-[580px] rounded-[2.5rem] bg-white border-2 border-primary/20 overflow-hidden relative flex-shrink-0">
          {/* Top Branding Section */}
          <div className="bg-slate-50 p-8 border-b border-gray-100">
            <div className="flex items-center gap-4 mb-4">
              <div className="h-10 w-10 bg-primary/10 rounded-xl flex items-center justify-center p-2">
                {schoolSettings?.logoUrl ? (
                  <img src={schoolSettings.logoUrl} alt="" className="object-contain" />
                ) : (
                  <svg className="text-primary" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M10.394 2.827a1 1 0 00-.788 0l-7 3a1 1 0 000 1.848l7 3a1 1 0 00.788 0l7-3a1 1 0 000-1.848l-7-3zM14 9.528v2.708l-3.147 1.35a1 1 0 01-.853 0L6.714 12.031l-.224-.096a1 1 0 11.758-1.848L10 11.512l2.224-.953 1.776-.731z" />
                  </svg>
                )}
              </div>
              <div>
                <h3 className="text-xs font-black text-primary leading-tight uppercase tracking-tight">
                  {schoolSettings?.schoolName || 'INSTITUTION IDENTITY'}
                </h3>
              </div>
            </div>
            {motto && (
              <p className="text-[11px] text-gray-500 font-medium italic">
                "{motto}"
              </p>
            )}
          </div>

          <div className="p-6 space-y-4">
            {/* ── Gate-Scannable QR Code ── */}
            <div className="flex flex-col items-center bg-gradient-to-b from-primary/5 to-primary/10 rounded-2xl p-5 border border-primary/20">
              <p className="text-[9px] font-black text-primary uppercase tracking-[0.2em] mb-3">⬡ Scan to Verify / Gate Access</p>
              <div className="bg-white p-3 rounded-xl shadow-md border border-primary/10">
                <QRCodeCanvas
                  value={qrValue || person.idNumber || 'UNKNOWN'}
                  size={130}
                  bgColor="#ffffff"
                  fgColor="#1a1a2e"
                  level="H"
                />
              </div>
              <p className="text-[11px] font-black text-gray-800 mt-3 tracking-widest">{person.idNumber}</p>
              <p className="text-[8px] text-gray-400 font-medium mt-0.5">{person.roleLabel} · {schoolSettings?.schoolName || 'School'}</p>
            </div>

            {/* Contact + Legal compact row */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                <p className="text-[8px] font-black text-gray-400 uppercase mb-1.5">Contact</p>
                <p className="text-[9px] text-gray-600 font-bold leading-snug">{schoolSettings?.schoolAddress || ''}</p>
                <p className="text-[9px] text-primary font-black mt-1">{schoolSettings?.schoolPhone || ''}</p>
              </div>
              <div className="bg-red-50 rounded-xl p-3 border border-red-100">
                <p className="text-[8px] font-black text-red-500 uppercase mb-1.5">⚠ If Found</p>
                <p className="text-[8px] text-gray-600 leading-snug">Return to nearest police station or call the school immediately.</p>
              </div>
            </div>

            {/* Signature Area */}
            <div className="pt-3 border-t border-dashed border-gray-200">
              <div className="flex justify-between items-end">
                <div className="text-center">
                  <div className="h-8 flex items-center justify-center">
                    {schoolSettings?.principalSignatureUrl && (
                      <img src={schoolSettings.principalSignatureUrl} alt="" className="max-h-8 object-contain" />
                    )}
                  </div>
                  <div className="w-24 border-t border-gray-900 mx-auto mt-1"></div>
                  <p className="text-[7px] font-bold text-gray-400 mt-0.5 uppercase">Principal / Head</p>
                </div>
                <div className="text-right">
                  <p className="text-[7px] font-bold text-gray-400 uppercase">Issued</p>
                  <p className="text-[9px] font-black text-gray-900">{formatDateVerbose(new Date())}</p>
                  <p className="text-[7px] font-bold text-gray-300 mt-0.5">Property of {schoolSettings?.schoolName || 'Institution'}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
  );
};

export const expiryText = (kind, schoolSettings) => {
  if (kind !== 'student') return 'PERMANENT';
  const name = schoolSettings?.currentSession?.name || '';
  const year = name.split('/')[1] || name.split('-')[1] || String(new Date().getFullYear() + 1);
  return `SEPT ${year}`;
};
