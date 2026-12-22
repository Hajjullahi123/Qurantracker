import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import {
  Card, StatTile, BarRow, TrendChart, Delta, PositionBadge, Empty, Loading, ErrorBox, Definitions, fmt, tone
} from './PerformanceKit';

/**
 * One student's performance: trend, position, subjects against the class, strengths and gaps.
 * Used on the student page, the student dashboard and (through the page) from the parent view.
 * Students and parents only receive published terms from the server.
 */
const StudentPerformancePanel = ({ studentId, compact = false }) => {
  const [termId, setTermId] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!studentId) return undefined;
    let alive = true;
    (async () => {
      setLoading(true); setError('');
      try {
        const res = await api.get(`/api/performance/student/${studentId}${termId ? `?termId=${termId}` : ''}`);
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.message || body.error || 'Could not load performance');
        if (alive) setData(body);
      } catch (e) {
        if (alive) { setError(e.message); setData(null); }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [studentId, termId]);

  if (loading) return <Loading>Loading performance…</Loading>;
  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (!data) return null;
  if (!data.selected) return <Empty>{data.message || 'No results to show yet.'}</Empty>;

  const th = data.thresholds;
  const sel = data.selected;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {!compact && <h2 className="text-xl font-black text-slate-900">{data.student.name}</h2>}
          <p className="text-sm text-slate-500">{data.student.class}{data.student.admissionNumber ? ` · ${data.student.admissionNumber}` : ''}</p>
        </div>
        {data.terms.length > 1 && (
          <select value={termId || sel.termId} onChange={e => setTermId(e.target.value)} className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white text-slate-900">
            {[...data.terms].reverse().map(t => <option key={t.termId} value={t.termId}>{t.label}</option>)}
          </select>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label="Term average" value={fmt(sel.average)} unit="%" delta={sel.deltaAverage} color={tone(sel.average, th.atRiskBelow, th.passMark)} />
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Position in class</p>
          <div className="mt-2"><PositionBadge position={sel.position} of={sel.classSize} /></div>
          <p className="text-[11px] text-slate-400 mt-2">Class average {fmt(sel.classAverage)}%</p>
        </div>
        <StatTile label="Against class" value={`${sel.average - sel.classAverage >= 0 ? '+' : ''}${fmt(sel.average - sel.classAverage)}`} unit=" pts" color={sel.average >= sel.classAverage ? 'emerald' : 'amber'} />
        <StatTile label="Attendance" value={fmt(sel.attendanceRate)} unit="%" color={sel.attendanceRate >= 90 ? 'emerald' : sel.attendanceRate >= 75 ? 'amber' : sel.attendanceRate === null ? 'slate' : 'rose'} />
      </div>

      {sel.atRisk && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-sm p-3">
          The term average is below {th.atRiskBelow}%. Extra support in the weaker subjects below would help most.
        </div>
      )}

      <div className={`grid grid-cols-1 ${compact ? '' : 'lg:grid-cols-3'} gap-5`}>
        <Card title="Average by term" className={compact ? '' : 'lg:col-span-1'}>
          <TrendChart points={data.trend.map(t => ({ label: t.label, value: t.average }))} passMark={th.passMark} />
        </Card>
        <Card title="Subjects against the class" subtitle="Bar is this student's score. Class average beside it." className={compact ? '' : 'lg:col-span-2'}>
          {sel.subjects.map(s => (
            <BarRow
              key={s.subjectId}
              label={s.name}
              value={s.score}
              color={tone(s.score, th.atRiskBelow, th.passMark)}
              right={`${fmt(s.score)}${s.grade ? ` · ${s.grade}` : ''}`}
              sub={`class ${fmt(s.classAverage)} ${s.vsClass === null ? '' : s.vsClass >= 0 ? `(+${fmt(s.vsClass)})` : `(${fmt(s.vsClass)})`}`}
            />
          ))}
        </Card>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <Card title="Strongest subjects">
          {sel.strengths.length === 0 ? <p className="text-sm text-slate-400">No subject at 70 or above yet.</p> : sel.strengths.map(s => (
            <p key={s.subjectId} className="flex justify-between text-sm py-1"><span className="font-semibold text-slate-800">{s.name}</span><span className="font-black text-emerald-600">{fmt(s.score)}</span></p>
          ))}
        </Card>
        <Card title="Needs work">
          {sel.needsWork.length === 0 ? <p className="text-sm text-slate-400">No weak subject this term.</p> : sel.needsWork.map(s => (
            <p key={s.subjectId} className="flex justify-between items-center text-sm py-1"><span className="font-semibold text-slate-800">{s.name}</span><span className="flex items-center gap-2"><Delta value={s.vsClass} /><span className="font-black text-rose-600">{fmt(s.score)}</span></span></p>
          ))}
        </Card>
      </div>

      {!compact && <Definitions thresholds={th} />}
    </div>
  );
};

export default StudentPerformancePanel;
