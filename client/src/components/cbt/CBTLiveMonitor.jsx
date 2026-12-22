import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { toast } from '../../utils/toast';

const STATUS = {
  not_started: { label: 'Not started', cls: 'bg-gray-100 text-gray-600 border-gray-200' },
  writing: { label: 'Writing', cls: 'bg-blue-100 text-blue-700 border-blue-200' },
  submitted: { label: 'Handed in', cls: 'bg-green-100 text-green-700 border-green-200' }
};

const formatTime = (seconds) => {
  const s = Math.max(0, Number(seconds) || 0);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const ago = (iso, now) => {
  if (!iso) return '-';
  const secs = Math.max(0, Math.round((new Date(now).getTime() - new Date(iso).getTime()) / 1000));
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  return `${Math.floor(secs / 3600)} h ago`;
};

// Who is writing right now: for the invigilator in the hall or lab
const CBTLiveMonitor = ({ examId, onClose, onChanged }) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const timerRef = useRef(null);

  const load = async (quiet = false) => {
    try {
      const response = await api.get(`/api/cbt/${examId}/live`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not load the live view');
      setData(body);
    } catch (error) {
      if (!quiet) toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    timerRef.current = setInterval(() => load(true), 15000);
    return () => clearInterval(timerRef.current);
  }, [examId]);

  const reset = async (row) => {
    const ok = window.confirm(
      `Reset ${row.name}'s attempt?\n\nTheir saved answers are deleted and they can start the exam again with a fresh clock.`
    );
    if (!ok) return;
    try {
      const response = await api.delete(`/api/cbt/results/${row.resultId}`);
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || 'Could not reset');
      }
      toast.success('Attempt reset');
      await load(true);
      if (onChanged) onChanged();
    } catch (error) {
      toast.error(error.message);
    }
  };

  const rows = (data?.students || []).filter(r => {
    if (filter === 'all') return true;
    if (filter === 'left') return r.leaves > 0;
    return r.status === filter;
  });
  const summary = data?.summary;

  const Chip = ({ id, label, count }) => (
    <button
      onClick={() => setFilter(id)}
      className={`px-3 py-1.5 rounded-full text-xs font-bold border transition ${filter === id ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-200 hover:border-blue-300'}`}
    >
      {label} <span className="opacity-80">{count ?? 0}</span>
    </button>
  );

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-gray-100">
        <div>
          <h3 className="text-base font-bold text-gray-900">Live monitor{data?.exam ? ` - ${data.exam.title}` : ''}</h3>
          <p className="text-xs text-gray-500">Refreshes every 15 seconds. "Left tab" counts how often a student switched away from the exam screen.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => load()} className="px-3 py-1.5 text-xs font-bold border border-gray-200 rounded-lg hover:bg-gray-50">Refresh</button>
          <button onClick={onClose} className="px-3 py-1.5 text-xs font-bold border border-gray-200 rounded-lg hover:bg-gray-50">Close</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 p-4">
        <Chip id="all" label="Everyone" count={summary?.total} />
        <Chip id="not_started" label="Not started" count={summary?.notStarted} />
        <Chip id="writing" label="Writing" count={summary?.writing} />
        <Chip id="submitted" label="Handed in" count={summary?.submitted} />
        <Chip id="left" label="Left tab" count={summary?.leftTab} />
      </div>

      {loading ? (
        <div className="p-8 text-center text-gray-500 text-sm">Loading...</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-100 text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-2 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Student</th>
                <th className="px-4 py-2 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Status</th>
                <th className="px-4 py-2 text-center text-[10px] font-black text-gray-400 uppercase tracking-widest">Answered</th>
                <th className="px-4 py-2 text-center text-[10px] font-black text-gray-400 uppercase tracking-widest">Time left</th>
                <th className="px-4 py-2 text-center text-[10px] font-black text-gray-400 uppercase tracking-widest">Left tab</th>
                <th className="px-4 py-2 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Last saved</th>
                <th className="px-4 py-2 text-right text-[10px] font-black text-gray-400 uppercase tracking-widest">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map(r => {
                const st = STATUS[r.status] || STATUS.not_started;
                return (
                  <tr key={r.studentId}>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-gray-900">{r.name}</div>
                      {r.admissionNumber && <div className="text-[11px] text-gray-400">{r.admissionNumber}</div>}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className={`px-2 py-0.5 text-[11px] font-bold rounded-full border ${st.cls}`}>{st.label}</span>
                      {r.status === 'submitted' && r.autoClosed && <span className="ml-1 text-[10px] text-amber-600">time ran out</span>}
                      {r.status === 'submitted' && r.essayPending && <span className="ml-1 text-[10px] text-purple-600">essay to mark</span>}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      {r.status === 'writing' ? `${r.answered} / ${data.exam.totalQuestions}` : '-'}
                    </td>
                    <td className="px-4 py-2.5 text-center font-mono">
                      {r.status === 'writing' ? formatTime(r.remainingSeconds) : (r.status === 'submitted' ? `Score ${r.score}` : '-')}
                    </td>
                    <td className={`px-4 py-2.5 text-center font-bold ${r.leaves > 2 ? 'text-red-600' : r.leaves > 0 ? 'text-amber-600' : 'text-gray-400'}`}>
                      {r.status === 'not_started' ? '-' : r.leaves}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">
                      {r.status === 'writing' ? ago(r.lastSavedAt, data.now) : '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {r.status === 'writing' && (
                        <button
                          onClick={() => reset(r)}
                          className="px-2.5 py-1 text-xs font-bold text-red-600 border border-red-200 rounded-md hover:bg-red-50"
                        >
                          Reset
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr><td colSpan="7" className="px-4 py-8 text-center text-gray-500">No students in this view.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default CBTLiveMonitor;
