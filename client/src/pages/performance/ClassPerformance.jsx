import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api';
import {
  Card, StatTile, BarRow, Delta, PositionBadge, Empty, Loading, ErrorBox, Definitions, fmt, tone
} from '../../components/performance/PerformanceKit';

const ClassPerformance = () => {
  const { classId } = useParams();
  const [terms, setTerms] = useState([]);
  const [termId, setTermId] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [onlyRisk, setOnlyRisk] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await api.get('/api/terms');
        const list = res.ok ? await res.json() : [];
        setTerms(Array.isArray(list) ? list : []);
      } catch { /* optional */ }
    })();
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); setError('');
      try {
        const res = await api.get(`/api/performance/class/${classId}${termId ? `?termId=${termId}` : ''}`);
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.message || body.error || 'Could not load class performance');
        if (alive) setData(body);
      } catch (e) {
        if (alive) { setError(e.message); setData(null); }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [classId, termId]);

  const th = data?.thresholds;
  const students = (data?.students || []).filter(s => !onlyRisk || s.atRisk);
  const maxGrade = Math.max(1, ...(data?.gradeDistribution || []).map(g => g.count));

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <Link to="/dashboard/performance" className="text-xs font-bold text-blue-600 hover:underline">← School performance</Link>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mt-1">{data?.class?.name || 'Class performance'}</h1>
          <p className="text-sm text-slate-500 mt-1">{data?.term ? `${data.term.name}${data.term.session ? ` · ${data.term.session}` : ''}` : ''}</p>
        </div>
        <label className="text-xs font-bold uppercase tracking-wide text-slate-500">Term
          <select value={termId} onChange={e => setTermId(e.target.value)} className="mt-1 block w-full sm:w-56 border border-slate-300 rounded-lg px-3 py-2 text-sm font-normal normal-case text-slate-900 bg-white">
            <option value="">Current term</option>
            {terms.map(t => <option key={t.id} value={t.id}>{t.name}{t.academicSession?.name ? ` · ${t.academicSession.name}` : ''}</option>)}
          </select>
        </label>
      </div>

      {error && <ErrorBox>{error}</ErrorBox>}
      {loading && <Loading>Working out the numbers…</Loading>}
      {!loading && data && !data.class && <Empty>{data.message}</Empty>}
      {!loading && data?.class && !data.term && <Empty>{data.message}</Empty>}
      {!loading && data?.term && data.summary.students === 0 && <Empty>No scores have been recorded for this class this term.</Empty>}

      {!loading && data?.term && data.summary.students > 0 && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <StatTile label="Class average" value={fmt(data.summary.average)} unit="%" delta={data.summary.deltaAverage} color={tone(data.summary.average, th.atRiskBelow, th.passMark)} />
            <StatTile label="Pass rate" value={fmt(data.summary.passRate)} unit="%" color={data.summary.passRate >= 70 ? 'emerald' : data.summary.passRate >= 50 ? 'amber' : 'rose'} />
            <StatTile label="Highest / lowest" value={`${fmt(data.summary.highest)} / ${fmt(data.summary.lowest)}`} />
            <StatTile label="At risk" value={data.summary.atRisk} note={`of ${data.summary.students}`} color={data.summary.atRisk ? 'rose' : 'emerald'} />
            <StatTile label="Attendance" value={fmt(data.summary.attendanceRate)} unit="%" color={data.summary.attendanceRate >= 90 ? 'emerald' : data.summary.attendanceRate >= 75 ? 'amber' : data.summary.attendanceRate === null ? 'slate' : 'rose'} />
          </div>

          <Card
            title="Students"
            subtitle="Ranked by average. Tap a student for the full picture."
            right={<button onClick={() => setOnlyRisk(v => !v)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${onlyRisk ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-700 border-slate-300'}`}>{onlyRisk ? 'Showing at risk' : 'Show at risk only'}</button>}
          >
            {students.length === 0 ? <Empty>No student matches.</Empty> : (
              <ul className="divide-y divide-slate-100">
                {students.map(s => (
                  <li key={s.studentId}>
                    <Link to={`/dashboard/performance/student/${s.studentId}`} className="flex items-center gap-3 py-3 hover:bg-slate-50 -mx-2 px-2 rounded-lg">
                      <PositionBadge position={s.position} of={data.summary.students} />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-slate-900 truncate">{s.name}</p>
                        <p className="text-xs text-slate-500 truncate">
                          {s.admissionNumber}{s.attendanceRate !== null ? ` · attendance ${fmt(s.attendanceRate)}%` : ''}{s.weakest ? ` · weakest: ${s.weakest.subject} (${fmt(s.weakest.score)})` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`text-lg font-black ${s.atRisk ? 'text-rose-600' : 'text-slate-900'}`}>{fmt(s.average)}<span className="text-xs font-bold">%</span></p>
                        <Delta value={s.deltaAverage} />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card title="Subjects" subtitle="Average score and pass rate">
              {data.subjects.map(s => (
                <BarRow key={s.subjectId} label={s.name} value={s.average} color={tone(s.average, th.atRiskBelow, th.passMark)} right={`${fmt(s.average)}%`} sub={`pass ${fmt(s.passRate)}%`} />
              ))}
            </Card>
            <Card title="Grades" subtitle="Share of all subject scores">
              {data.gradeDistribution.map(g => (
                <BarRow key={g.grade} label={`Grade ${g.grade}`} value={g.count} max={maxGrade} right={g.count} />
              ))}
            </Card>
          </div>

          <Definitions thresholds={th} />
        </>
      )}
    </div>
  );
};

export default ClassPerformance;
