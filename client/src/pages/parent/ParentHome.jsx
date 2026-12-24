import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { t } from '../../i18n';
import QuranHomeBody from '../../components/home/QuranHomeBody';

// A parent's home: pick a child, then the same page the child sees.
const ParentHome = () => {
  const [wards, setWards] = useState(null);
  const [pick, setPick] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let off = false;
    api.get('/api/parents/my-wards')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('x'))))
      .then(d => { if (off) return; const list = Array.isArray(d) ? d : []; setWards(list); setPick(list[0]?.id ?? null); })
      .catch(() => { if (!off) setFailed(true); });
    return () => { off = true; };
  }, []);

  const child = wards?.find(w => w.id === pick);
  return (
    <div className="space-y-5">
      <header className="text-left">
        <p className="max-w-none text-left m-0 text-[11px] font-bold uppercase tracking-[.2em] text-gold-600">{t('Assalamu alaikum')}</p>
        <h1 className="m-0 text-left font-heading text-3xl sm:text-4xl text-lapis-800 font-medium leading-tight">
          {child ? t("{name}'s Qur'an", { name: child.user?.firstName }) : t("Your children's Qur'an")}
        </h1>
      </header>

      {failed && <div className="bg-white border-t-2 border-gold-400 p-6 text-sm text-slate-600 max-w-none">Your children could not be loaded. Please try again in a moment.</div>}
      {wards && wards.length === 0 && <div className="bg-white border-t-2 border-lapis-700 p-6 text-sm text-slate-600 max-w-none">No child is linked to your account yet. Ask the school to link your children.</div>}

      {wards && wards.length > 1 && (
        <div role="tablist" aria-label="Children" className="flex flex-wrap gap-2">
          {wards.map(w => (
            <button key={w.id} role="tab" aria-selected={w.id === pick} onClick={() => setPick(w.id)}
              className={`px-4 py-2 text-sm font-semibold border ${w.id === pick ? 'bg-lapis-700 text-white border-lapis-700' : 'bg-white text-lapis-700 border-lapis-200 hover:border-lapis-500'}`}>
              {w.user?.firstName} {w.user?.lastName}
            </button>
          ))}
        </div>
      )}

      {child && <QuranHomeBody key={child.id} studentId={child.id} ledgerTo="/dashboard/parent/quran/ledger" />}
    </div>
  );
};

export default ParentHome;
