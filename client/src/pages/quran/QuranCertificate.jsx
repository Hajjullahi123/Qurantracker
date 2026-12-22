import React, { useRef } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useReactToPrint } from 'react-to-print';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../../api';
import useSchoolSettings from '../../hooks/useSchoolSettings';
import SchoolLetterhead from '../../components/quran/SchoolLetterhead';
import { formatDateVerbose } from '../../utils/formatters';

const QuranCertificate = () => {
  const { id } = useParams();
  const { settings } = useSchoolSettings();
  const ref = useRef(null);
  const print = useReactToPrint({ contentRef: ref, documentTitle: `Quran_Certificate_${id}`, pageStyle: '@page { size: A4 landscape; margin: 0 }' });
  const color = settings?.reportColorScheme || settings?.primaryColor || '#064e3b';
  const { data, isLoading, isError } = useQuery({
    queryKey: ['quranCertificate', id], retry: false,
    queryFn: async () => { const r = await api.get(`/api/quran-tracker/certificates/${id}`); if (!r.ok) throw new Error('x'); return r.json(); }
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 print:hidden flex-wrap">
        <h1 className="text-2xl font-black text-slate-900 text-left mb-0">Certificate</h1>
        <div className="flex gap-2">
          <button onClick={() => window.history.back()} className="px-4 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-black uppercase tracking-widest">Back</button>
          <button onClick={() => print()} disabled={!data} className="px-6 py-2.5 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-emerald-700 disabled:opacity-40">Print / Save PDF</button>
        </div>
      </div>
      {isLoading && <div className="h-64 rounded-2xl bg-slate-100 animate-pulse print:hidden" />}
      {isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800 print:hidden">This certificate could not be opened. It may have been withdrawn, or it belongs to another student.</div>}
      {data && (
        <div className="overflow-x-auto">
          <div ref={ref}>
            <div className="bg-white text-black mx-auto w-[297mm] h-[209mm] p-[10mm] flex overflow-hidden">
              <div className="flex-1 border-[3mm] flex" style={{ borderColor: color }}>
                <div className="flex-1 m-[2mm] border flex flex-col px-[14mm] py-[8mm]" style={{ borderColor: color }}>
                  <SchoolLetterhead settings={settings} color={color} compact />
                  <div className="flex-1 flex flex-col items-center justify-center text-center">
                    <div className="text-[11px] font-black uppercase tracking-[0.4em] text-gray-500">Certificate of Achievement</div>
                    <div className="mt-4 text-sm text-gray-600">This is proudly presented to</div>
                    <div className="mt-2 text-5xl font-black" style={{ color, fontFamily: 'Georgia, serif' }}>{data.studentName}</div>
                    <div className="mt-1 text-xs text-gray-500">{[data.className, data.admissionNumber && `Adm. No. ${data.admissionNumber}`].filter(Boolean).join(' · ')}</div>
                    <div className="mt-6 text-sm text-gray-600">for</div>
                    <div className="mt-1 text-3xl font-black text-gray-900">{data.title}</div>
                    {data.detail && <div className="mt-2 text-sm text-gray-600 max-w-[170mm]">{data.detail}</div>}
                    <div className="mt-5 text-sm italic text-gray-600">May Allah accept it and grant continued success.</div>
                  </div>
                  <div className="flex items-end justify-between text-[11px] text-gray-700">
                    <div className="w-56 border-t border-gray-500 pt-1 text-center">{data.issuedBy || 'Teacher'}</div>
                    <div className="text-center">
                      <QRCodeSVG value={`${data.serial}`} size={52} />
                      <div className="mt-1 font-bold tracking-wider">{data.serial}</div>
                      <div className="text-gray-500">{formatDateVerbose(data.issuedAt)}</div>
                    </div>
                    <div className="w-56 border-t border-gray-500 pt-1 text-center">Head of school</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default QuranCertificate;
