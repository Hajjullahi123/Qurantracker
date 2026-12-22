import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import {
  Card, StatTile, BarRow, TrendChart, Delta, PositionBadge, Empty, Loading, ErrorBox, Definitions, fmt, tone
} from '../../components/performance/PerformanceKit';

const SchoolPerformance = () => {
  const [terms, setTerms] = useState([]);
  const [termId, setTermId] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const res = await api.get('/api/terms');
        const list = res.ok ? await res.json() : [];
        setTerms(Array.isArray(list) ? list : []);
      } catch { /* the page still works with the current term */ }
    })();
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); setError('');
      try {
        const res = await api.get(`/api/performance/school${termId ? `?termId=${termId}` : ''}`);
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'Could not load performance');
        if (alive) setData(body);
      } catch (e) {
        if (alive) { setError(e.message); setData(null); }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [termId]);

  const th = data?.thresholds;
  const weakest = useMemo(() => (data?.subjects || []).slice(-3).reverse().filter(s => s.average < (th?.atRiskBelow ?? 50) + 10), [data, th]);
  const maxGrade = Math.max(1, ...(data?.gradeDistribution || []).map(g => g.count));

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">School Performance</h1>
          <p className="text-sm text-slate-500 mt-1">
            {data?.term ? `${data.term.name}${data.term.session ? ` · ${data.term.session}` : ''}` : 'Results, trends and who needs help'}
          </p>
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

      {!loading && data && !data.term && <Empty>{data.message || 'No term has been set up yet.'}</Empty>}

      {!loading && data?.term && data.summary.students === 0 && (
        <Empty>No scores have been recorded for this term yet.</Empty>
      )}

      {!loading && data?.term && data.summary.students > 0 && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <StatTile label="School average" value={fmt(data.summary.average)} unit="%" delta={data.summary.deltaAverage} color={tone(data.summary.average, th.atRiskBelow, th.passMark)} />
            <StatTile label="Subject pass rate" value={fmt(data.summary.passRate)} unit="%" delta={data.summary.deltaPassRate} deltaSuffix="%" color={data.summary.passRate >= 70 ? 'emerald' : data.summary.passRate >= 50 ? 'amber' : 'rose'} />
            <StatTile label="Students at risk" value={data.summary.atRisk} note={`of ${data.summary.students}`} color={data.summary.atRisk ? 'rose' : 'emerald'} />
            <StatTile label="Attendance" value={fmt(data.summary.attendanceRate)} unit="%" color={data.summary.attendanceRate >= 90 ? 'emerald' : data.summary.attendanceRate >= 75 ? 'amber' : data.summary.attendanceRate === null ? 'slate' : 'rose'} />
            <StatTile label="Students assessed" value={data.summary.students} note={`median ${fmt(data.summary.median)}%`} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <Card title="Average by term" subtitle="Is the school improving?" className="lg:col-span-1">
              <TrendChart points={data.trend.map(t => ({ label: t.label, value: t.average }))} passMark={th.passMark} />
            </Card>
            <Card title="Grades this term" subtitle="Share of all subject scores" className="lg:col-span-2">
              {data.gradeDistribution.map(g => (
                <BarRow key={g.grade} label={`Grade ${g.grade}`} value={g.count} max={maxGrade} right={g.count} color="blue" />
              ))}
            </Card>
          </div>

          <Card title="Classes" subtitle="Ranked by average. Tap a class for its students.">
            <div className="divide-y divide-slate-100">
              {data.classes.map(c => (
                <Link key={c.classId} to={`/dashboard/performance/class/${c.classId}`} className="flex items-center gap-3 py-3 hover:bg-slate-50 -mx-2 px-2 rounded-lg">
                  <PositionBadge position={c.position} />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-slate-900 truncate">{c.name}</p>
                    <p className="text-xs text-slate-500">{c.students} students · pass rate {fmt(c.passRate)}%{c.atRisk ? ` · ${c.atRisk} at risk` : ''}</p>
                    <div className="h-1.5 bg-slate-100 rounded-full mt-1.5 overflow-hidden"><div className={`h-full rounded-full ${tone(c.average, th.atRiskBelow, th.passMark) === 'rose' ? 'bg-rose-500' : tone(c.average, th.atRiskBelow, th.passMark) === 'amber' ? 'bg-amber-500' : 'bg-blue-500'}`} style={{ width: `${Math.min(100, c.average || 0)}%` }} /></div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-lg font-black text-slate-900">{fmt(c.average)}<span className="text-xs font-bold">%</span></p>
                    <Delta value={c.deltaAverage} />
                  </div>
                </Link>
              ))}
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card title="Subjects" subtitle={weakest.length ? `Needs attention: ${weakest.map(s => s.name).join(', ')}` : 'Average score and pass rate'}>
              {data.subjects.map(s => (
                <BarRow key={s.subjectId} label={s.name} value={s.average} color={tone(s.average, th.atRiskBelow, th.passMark)} right={`${fmt(s.average)}%`} sub={`pass ${fmt(s.passRate)}%`} />
              ))}
            </Card>

            <div className="space-y-5">
              <Card title="Top 10 students" subtitle="Highest averages this term">
                <ol className="divide-y divide-slate-100">
                  {data.topStudents.map(s => (
                    <li key={s.studentId}>
                      <Link to={`/dashboard/performance/student/${s.studentId}`} className="flex items-center gap-3 py-2 hover:bg-slate-50 -mx-2 px-2 rounded-lg">
                        <PositionBadge position={s.position} />
                        <span className="min-w-0 flex-1"><span className="block font-semibold text-slate-900 truncate">{s.name}</span><span className="block text-xs text-slate-500">{s.class}</span></span>
                        <span className="font-black text-emerald-600">{fmt(s.average)}%</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </Card>
            </div>
          </div>

          <Card title="Students who need help" subtitle={`Average below ${th.atRiskBelow}%. Lowest first.`}>
            {data.atRiskStudents.length === 0 ? <Empty>No student is below {th.atRiskBelow}% this term.</Empty> : (
              <ul className="divide-y divide-slate-100">
                {data.atRiskStudents.map(s => (
                  <li key={s.studentId}>
                    <Link to={`/dashboard/performance/student/${s.studentId}`} className="flex items-center gap-3 py-2.5 hover:bg-slate-50 -mx-2 px-2 rounded-lg">
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-slate-900 truncate">{s.name}</span>
                        <span className="block text-xs text-slate-500">{s.class}{s.weakest ? ` · weakest: ${s.weakest.subject} (${fmt(s.weakest.score)})` : ''}</span>
                      </span>
                      <span className="font-black text-rose-600">{fmt(s.average)}%</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Definitions thresholds={th} />
        </>
      )}
    </div>
  );
};

export default SchoolPerformance;
