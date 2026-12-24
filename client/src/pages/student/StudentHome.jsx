import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { t } from '../../i18n';
import QuranHomeBody from '../../components/home/QuranHomeBody';

// A student's home: their own memorisation map, lanes, revision and homework.
const StudentHome = () => {
  const { user } = useAuth();
  const first = user?.firstName || 'student';
  return (
    <div className="space-y-5">
      <header className="text-left">
        <p className="max-w-none text-left m-0 text-[11px] font-bold uppercase tracking-[.2em] text-gold-600">{t('Assalamu alaikum')}</p>
        <h1 className="m-0 text-left font-heading text-3xl sm:text-4xl text-lapis-800 font-medium leading-tight">{t("{name}, here is your Qur'an", { name: first })}</h1>
      </header>
      <QuranHomeBody studentId={user?.student?.id} ledgerTo="/dashboard/quran-progress" />
    </div>
  );
};

export default StudentHome;
