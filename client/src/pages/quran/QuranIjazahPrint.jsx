import React, { useRef } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useReactToPrint } from 'react-to-print';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../../api';
import useSchoolSettings from '../../hooks/useSchoolSettings';
import SchoolLetterhead from '../../components/quran/SchoolLetterhead';
import { formatDateVerbose } from '../../utils/formatters';
import { t } from '../../i18n';

// The printed ijazah is bilingual and fixed in layout, like the other printed documents (it does not follow the app language).
const QuranIjazahPrint = () => {
  const { id } = useParams();
  const { settings } = useSchoolSettings();
  const ref = useRef(null);
  const print = useReactToPrint({ contentRef: ref, documentTitle: `Quran_${id}`, pageStyle: '@page { size: A4 portrait; margin: 0 }' });
  const color = settings?.reportColorScheme || settings?.primaryColor || '#064e3b';
  const { data, isLoading, isError } = useQuery({
    queryKey: ['quranIjazah', id], retry: false,
    queryFn: async () => { const r = await api.get(`/api/quran-tracker/ijazah/${id}`); if (!r.ok) throw new Error('x'); return r.json(); }
  });
  const isCert = data?.kind === 'certificate';
  const withdrawn = data?.status === 'withdrawn';
  // waiting or rejected: staff may look, but it is not a valid ijazah and cannot be printed
  const notValid = data && ['pending', 'rejected'].includes(data.status);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 print:hidden flex-wrap">
        <h1 className="text-2xl font-black text-slate-900 text-left mb-0">{isCert ? t('Memorization certificate') : t('Ijazah')}</h1>
        <div className="flex gap-2">
          <button onClick={() => window.history.back()} className="px-4 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-black uppercase tracking-widest">{t('Back')}</button>
          <button onClick={() => print()} disabled={!data || notValid} className="px-6 py-2.5 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-emerald-700 disabled:opacity-40">{t('Print / Save PDF')}</button>
        </div>
      </div>
      {isLoading && <div className="h-64 rounded-2xl bg-slate-100 animate-pulse print:hidden" />}
      {isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800 print:hidden">{t('This ijazah could not be opened. It may belong to another student.')}</div>}
      {withdrawn && <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 print:hidden">{t('Withdrawn')}: {data.withdrawnReason}</div>}
      {data?.status === 'pending' && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 print:hidden"><b>{t('Under review')}</b> · {t('Waiting for the administrator to approve it.')} {t('It can be printed once it is approved.')}</div>}
      {data?.status === 'rejected' && <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 print:hidden"><b>{t('Rejected')}</b>{data.rejectedReason ? <> · {t('Reason')}: {data.rejectedReason}</> : null}</div>}
      {data && (
        <div className="overflow-x-auto">
          <div ref={ref} dir="ltr">
            <div className="relative bg-white text-black mx-auto w-[210mm] min-h-[296mm] p-[9mm] flex">
              <div className="flex-1 border-[3mm] flex" style={{ borderColor: color }}>
                <div className="flex-1 m-[2mm] border flex flex-col px-[12mm] py-[9mm]" style={{ borderColor: color }}>
                  <SchoolLetterhead settings={settings} color={color} compact />
                  <div className="mt-6 text-center">
                    <div className="text-4xl font-black" style={{ color, fontFamily: "'Amiri','Noto Naskh Arabic',serif" }} dir="rtl" lang="ar">{isCert ? 'شهادة حفظ' : 'إجازة'}</div>
                    <div className="mt-1 text-[11px] font-black uppercase tracking-[0.4em] text-gray-500">{isCert ? 'Certificate of Memorization' : 'Ijazah · Licence of transmission'}</div>
                  </div>
                  <div className="mt-6 text-center text-sm text-gray-700 leading-relaxed">
                    <p className="m-0 max-w-none">This is to record that</p>
                    <div className="mt-2 text-3xl font-black" style={{ color, fontFamily: 'Georgia, serif' }}>{data.studentName}</div>
                    <div className="mt-1 text-xs text-gray-500">{[data.className, data.admissionNumber && `Adm. No. ${data.admissionNumber}`].filter(Boolean).join(' · ')}</div>
                    <p className="mt-4 max-w-none">has {isCert ? 'memorized' : 'recited'} {data.scope === 'part' ? <>the following part of the Qur'an: <b>{data.scopeDetail}</b></> : <>the whole Qur'an</>}, in the riwayah of</p>
                    <div className="mt-1 text-xl font-black text-gray-900">{data.riwayahLabel}</div>
                    {isCert
                      ? <p className="mt-4 max-w-none">under the teaching of <b>{data.grantor}</b>, who certifies this memorization.</p>
                      : <p className="mt-4 max-w-none">before <b>{data.grantor}</b>, who has granted this ijazah to recite and to teach it.</p>}
                  </div>
                  {isCert ? (
                    <div className="mt-6 flex-1">
                      {data.note && <p className="mt-4 max-w-none text-center text-xs italic text-gray-600">{data.note}</p>}
                      <p className="mt-8 max-w-none text-center text-[11px] text-gray-500 leading-relaxed">This certificate records memorization of the Qur'an. It is not an ijazah and carries no chain of narration (sanad).</p>
                    </div>
                  ) : (
                  <div className="mt-6 flex-1">
                    <div className="text-center text-[11px] font-black uppercase tracking-[0.3em] text-gray-500">Chain of narration (sanad)</div>
                    <ol className="list-none m-0 mt-3 p-0 text-sm text-gray-800 space-y-1 text-center">
                      <li className="font-bold">{data.grantor}</li>
                      {data.sanad.map((n, i) => <li key={i}><span className="text-gray-400 text-xs">from</span> {n}</li>)}
                      <li><span className="text-gray-400 text-xs">from</span> the Messenger of Allah ﷺ</li>
                      <li><span className="text-gray-400 text-xs">from</span> Jibril (peace be upon him)</li>
                      <li><span className="text-gray-400 text-xs">from</span> Allah, the Exalted</li>
                    </ol>
                    {data.note && <p className="mt-4 max-w-none text-center text-xs italic text-gray-600">{data.note}</p>}
                  </div>
                  )}
                  <div className="flex items-end justify-between text-[11px] text-gray-700 mt-6">
                    <div className="w-52 border-t border-gray-500 pt-1 text-center">{data.grantor}{isCert ? <div className="text-gray-500">Teacher</div> : null}</div>
                    <div className="text-center">
                      <QRCodeSVG value={`${data.serial}`} size={52} />
                      <div className="mt-1 font-bold tracking-wider">{data.serial}</div>
                      <div className="text-gray-500">{formatDateVerbose(data.grantedAt)}</div>
                    </div>
                    <div className="w-52 border-t border-gray-500 pt-1 text-center">Head of school</div>
                  </div>
                </div>
              </div>
              {(withdrawn || notValid) && <div className="absolute inset-0 flex items-center justify-center pointer-events-none"><div className={`rotate-[-25deg] border-4 text-6xl font-black tracking-widest px-8 py-2 opacity-60 ${data.status === 'pending' ? 'border-amber-600 text-amber-600' : 'border-rose-600 text-rose-600'}`}>{data.status === 'pending' ? 'UNDER REVIEW' : data.status === 'rejected' ? 'REJECTED' : 'WITHDRAWN'}</div></div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default QuranIjazahPrint;
