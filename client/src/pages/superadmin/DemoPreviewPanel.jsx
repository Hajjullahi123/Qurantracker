import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiCall } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../utils/toast';

const STATES = [
  { key: 'auto', label: 'Auto', note: "Legacy behaviour: access follows Qur'an subjects, departments and class teachers." },
  { key: 'on', label: 'On', note: "The module is open to the whole school." },
  { key: 'off', label: 'Off', note: "Hidden and blocked for everyone except you." },
  { key: 'only', label: "Qur'an-only", note: "The reduced app: only Qur'an pages and basic setup." }
];
const ROLE_LABEL = { admin: 'Administrator', teacher: 'Teacher', parent: 'Parent', student: 'Student' };
const stateOf = s => (s?.quranOnly ? 'only' : s?.quranModule === true ? 'on' : s?.quranModule === false ? 'off' : 'auto');

// Super admin only: open the demo school as a student, teacher, parent or admin, with the Qur'an module in any state.
const DemoPreviewPanel = () => {
  const { impersonateUser } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { setData((await apiCall('/api/superadmin/demo-preview')).data); setError(''); }
    catch (e) { setError('The demo preview could not be loaded.'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const setup = async () => {
    setBusy('setup');
    try { setData((await apiCall('/api/superadmin/demo-preview/setup', { method: 'POST' })).data); toast.success('Preview accounts are ready'); }
    catch (e) { toast.error(e.response?.data?.error || 'Setup failed'); }
    finally { setBusy(''); }
  };

  const setState = async key => {
    const school = data?.school;
    if (!school || stateOf(school) === key) return;
    setBusy(key);
    try {
      if (key === 'only') {
        await apiCall(`/api/superadmin/schools/${school.id}/quran-only`, { method: 'PUT', body: JSON.stringify({ enabled: true }) });
        setData(d => ({ ...d, school: { ...d.school, quranOnly: true, quranModule: true } }));
      } else {
        if (school.quranOnly) await apiCall(`/api/superadmin/schools/${school.id}/quran-only`, { method: 'PUT', body: JSON.stringify({ enabled: false }) });
        const enabled = key === 'on' ? true : key === 'off' ? false : null;
        await apiCall(`/api/superadmin/schools/${school.id}/quran-module`, { method: 'PUT', body: JSON.stringify({ enabled }) });
        setData(d => ({ ...d, school: { ...d.school, quranOnly: false, quranModule: enabled } }));
      }
      toast.success(`Demo school: Qur'an ${STATES.find(s => s.key === key).label}`);
    } catch (e) { toast.error('Could not change the setting'); }
    finally { setBusy(''); }
  };

  const loginAs = async account => {
    setBusy(`as-${account.id}`);
    const res = await impersonateUser(account.id);
    setBusy('');
    if (res.success) { sessionStorage.setItem('dashboardUnlocked', 'true'); navigate('/dashboard'); }
    else toast.error(res.error || 'Could not log in as this account');
  };

  if (error) return <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{error} <button onClick={load} className="font-bold underline">Try again</button></div>;
  if (!data) return <div className="h-40 rounded-2xl bg-gray-100 animate-pulse" />;
  if (!data.school) return <div className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-600">There is no demo school on this server, so there is nothing to preview.</div>;

  const current = stateOf(data.school);
  return (
    <div className="space-y-5 animate-in slide-in-from-bottom-5 duration-500">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <h2 className="text-sm font-black uppercase tracking-widest text-gray-500 text-left mb-1">Qur'an module for {data.school.name}</h2>
        <p className="text-xs text-gray-500 max-w-none text-left mb-4">Pick a state, then log in as each account below to see exactly what that person gets. A new state shows up the next time you log in as someone.</p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {STATES.map(s => (
            <button key={s.key} onClick={() => setState(s.key)} disabled={!!busy}
              className={`text-left rounded-xl border p-3 transition ${current === s.key ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200 bg-white hover:border-emerald-300'} disabled:opacity-60`}>
              <span className={`block text-sm font-black ${current === s.key ? 'text-emerald-700' : 'text-gray-800'}`}>{s.label}{current === s.key ? ' (now)' : ''}</span>
              <span className="block text-[11px] text-gray-500 mt-1 leading-snug">{s.note}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
          <h2 className="text-sm font-black uppercase tracking-widest text-gray-500 text-left mb-0">Accounts to preview</h2>
          <button onClick={setup} disabled={!!busy} className="px-4 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 text-xs font-bold hover:bg-indigo-100 disabled:opacity-60">
            {busy === 'setup' ? 'Working…' : data.ready ? 'Refresh sample data' : 'Set up preview accounts'}
          </button>
        </div>
        {!data.ready && <p className="text-xs text-amber-700 max-w-none text-left mb-3">The demo teacher, parent and student do not exist yet. Press "Set up preview accounts" once. It adds a "Hifz Preview" class with sample Qur'an records and homework, and leaves the rest of the demo untouched.</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {data.accounts.map(a => (
            <div key={a.id} className="rounded-xl border border-gray-100 p-4">
              <span className="block text-[10px] font-black uppercase tracking-widest text-gray-400">{ROLE_LABEL[a.role] || a.role}</span>
              <span className="block text-sm font-bold text-gray-900 mt-0.5">{a.name || a.username}</span>
              <span className="block text-[11px] text-gray-400 mb-3">{a.username}</span>
              <button onClick={() => loginAs(a)} disabled={!!busy} className="w-full px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-60">
                {busy === `as-${a.id}` ? 'Opening…' : 'Log in as'}
              </button>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-gray-400 max-w-none text-left mt-4">These preview accounts have no password anyone knows. They can only be opened from here, and the session lasts an hour. Use "Return to admin" in the banner to come back.</p>
      </div>
    </div>
  );
};

export default DemoPreviewPanel;
