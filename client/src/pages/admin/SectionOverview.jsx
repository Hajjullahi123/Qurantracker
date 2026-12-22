import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../api';
import { toast } from '../../utils/toast';

// Admin monitoring: one card per section, plus the things that need attention
const Bar = ({ value, tone }) => {
  const colour = tone || (value >= 80 ? 'bg-green-500' : value >= 40 ? 'bg-amber-500' : 'bg-red-500');
  return (
    <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
      <div className={`h-full rounded-full ${colour}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
};

const ATTENTION_STYLE = {
  SUB_ADMIN_NO_SECTION: 'bg-red-50 border-red-200 text-red-800',
  CLASSES_UNLINKED: 'bg-red-50 border-red-200 text-red-800',
  SECTION_NO_CLASSES: 'bg-amber-50 border-amber-200 text-amber-800',
  SECTION_NO_ADMIN: 'bg-amber-50 border-amber-200 text-amber-800',
};

const SectionOverview = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/api/sections/overview');
      const body = await res.json().catch(() => null);
      if (res.ok && body && Array.isArray(body.sections)) setData(body);
      else setError((body && (body.error || body.message)) || 'Could not load the section overview.');
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const assignClass = async (classId, sectionId) => {
    if (!sectionId) return;
    try {
      const res = await api.post('/api/sections/assign-classes', { sectionId: parseInt(sectionId), classIds: [classId] });
      if (res.ok) {
        toast.success('Class assigned to the section.');
        load();
      } else {
        const b = await res.json().catch(() => ({}));
        toast.error(b.error || 'Could not assign the class.');
      }
    } catch {
      toast.error('Could not assign the class.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="max-w-none text-left text-2xl font-black text-gray-900">Section Overview</h1>
          <p className="max-w-none text-left text-sm text-gray-500 mt-1">
            How each section is doing today{data?.term ? `, ${data.term.name}` : ''}, and what needs your attention.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="px-4 py-2 rounded-xl border border-gray-300 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>
      )}

      {loading && !data && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map(i => <div key={i} className="h-56 rounded-2xl bg-gray-100 animate-pulse" />)}
        </div>
      )}

      {data && (
        <>
          <div className="rounded-2xl border border-gray-200 bg-white p-4">
            <h2 className="max-w-none text-left text-sm font-black text-gray-900 uppercase tracking-wide">Needs attention</h2>
            {data.attention.length === 0 ? (
              <p className="max-w-none text-left text-sm text-green-700 mt-2">Nothing needs attention. Every section has classes and a sub-admin.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {data.attention.map((a, i) => (
                  <li key={i} className={`rounded-xl border px-3 py-2 text-sm ${ATTENTION_STYLE[a.type] || 'bg-gray-50 border-gray-200 text-gray-700'}`}>
                    {a.message}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {data.unlinkedClasses.length > 0 && (
            <div className="rounded-2xl border border-red-200 bg-white p-4">
              <h2 className="max-w-none text-left text-sm font-black text-gray-900 uppercase tracking-wide">Classes with no section</h2>
              <p className="max-w-none text-left text-xs text-gray-500 mt-1">
                Sub-admins cannot see these classes. Choose a section for each one.
              </p>
              <ul className="mt-3 divide-y divide-gray-100">
                {data.unlinkedClasses.map(c => (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="text-sm font-semibold text-gray-800">{c.name}{c.arm ? ` ${c.arm}` : ''}</span>
                    <select
                      defaultValue=""
                      onChange={e => assignClass(c.id, e.target.value)}
                      className="rounded-lg border-gray-300 text-sm"
                    >
                      <option value="">Assign to section…</option>
                      {data.sections.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {data.sections.map(s => {
              const attPct = s.attendance.classesTotal ? Math.round((s.attendance.classesMarkedToday / s.attendance.classesTotal) * 100) : 0;
              return (
                <div key={s.id} className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="max-w-none text-left text-lg font-black text-gray-900 truncate">{s.name}</h3>
                      {s.code && <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">{s.code}</span>}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="max-w-none text-right text-xl font-black text-gray-900 leading-none">{s.students}</p>
                      <p className="max-w-none text-right text-[10px] font-bold text-gray-500 uppercase">students</p>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="font-semibold text-gray-600">Attendance marked today</span>
                      <span className="font-bold text-gray-800">{s.attendance.classesMarkedToday} of {s.attendance.classesTotal} classes</span>
                    </div>
                    <Bar value={attPct} />
                  </div>

                  {s.results && (
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-semibold text-gray-600">Results entered</span>
                        <span className="font-bold text-gray-800">{s.results.studentsWithResults} of {s.results.studentsTotal} students</span>
                      </div>
                      <Bar value={s.results.percent} />
                    </div>
                  )}

                  {s.fees && s.fees.expected > 0 && (
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-semibold text-gray-600">Fees collected</span>
                        <span className="font-bold text-gray-800">₦{Math.round(s.fees.paid).toLocaleString()} of ₦{Math.round(s.fees.expected).toLocaleString()}</span>
                      </div>
                      <Bar value={s.fees.percentCollected} />
                      <p className="max-w-none text-left text-[11px] text-gray-500 mt-1">Outstanding: ₦{Math.round(s.fees.outstanding).toLocaleString()}</p>
                    </div>
                  )}

                  <div className="pt-2 border-t border-gray-100">
                    <p className="max-w-none text-left text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1">Sub-admins</p>
                    {s.subAdmins.length === 0 ? (
                      <p className="max-w-none text-left text-xs font-semibold text-amber-700">None assigned</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {s.subAdmins.map(a => (
                          <span key={a.id} className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${a.isActive ? 'bg-indigo-50 border-indigo-100 text-indigo-800' : 'bg-gray-100 border-gray-200 text-gray-500 line-through'}`}>
                            {a.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

export default SectionOverview;
