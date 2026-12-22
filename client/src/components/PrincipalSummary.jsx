import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiCalendar, FiDollarSign, FiAlertCircle, FiInbox } from 'react-icons/fi';
import { api } from '../api';

const naira = (n) => `₦${Number(n || 0).toLocaleString('en-NG', { maximumFractionDigits: 0 })}`;

const Card = ({ to, icon: Icon, tone, title, value, sub }) => (
  <Link
    to={to}
    className="group block bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5 hover:shadow-md hover:-translate-y-0.5 transition-all focus:outline-none focus:ring-2 focus:ring-primary"
  >
    <div className="flex items-center justify-between">
      <p className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-gray-500">{title}</p>
      <span className={`p-2 rounded-xl ${tone}`}><Icon className="w-4 h-4" /></span>
    </div>
    <p className={`mt-3 font-black text-gray-900 leading-tight ${String(value).length > 7 ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-3xl'}`}>{value}</p>
    <p className="mt-1 text-xs text-gray-500">{sub}</p>
  </Link>
);

// Four clickable headline cards for the principal and admin home page.
const PrincipalSummary = () => {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await api.get('/api/dashboard/summary');
        if (!alive) return;
        if (!res.ok) { setFailed(true); return; }
        setData(await res.json());
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => { alive = false; };
  }, []);

  if (failed) return null; // the rest of the dashboard still works without these cards

  if (!data) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 animate-pulse" aria-hidden="true">
        {[1, 2, 3, 4].map(i => <div key={i} className="h-32 bg-gray-100 rounded-2xl" />)}
      </div>
    );
  }

  const { attendance, fees, approvals } = data;

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <Card
        to="/dashboard/attendance-tracker"
        icon={FiCalendar}
        tone="bg-emerald-50 text-emerald-600"
        title="Attendance today"
        value={attendance.open === false && attendance.marked === 0 ? 'No school' : (attendance.percent === null ? 'Not marked' : `${attendance.percent}%`)}
        sub={attendance.open === false && attendance.marked === 0
          ? (attendance.closedReason === 'weekend' ? 'Weekend' : attendance.closedReason === 'break' ? 'School is on break' : `Holiday${attendance.closedName ? `: ${attendance.closedName}` : ''}`)
          : attendance.marked > 0
          ? `${attendance.present} present, ${attendance.absent} absent${attendance.notMarked > 0 ? `, ${attendance.notMarked} not marked` : ''}`
          : `${attendance.activeStudents} students, none marked yet`}
      />
      <Card
        to="/dashboard/fees"
        icon={FiDollarSign}
        tone="bg-blue-50 text-blue-600"
        title={fees ? `Fees, ${fees.termName}` : 'Fees'}
        value={fees ? (fees.percentCollected === null ? 'No fees set' : `${fees.percentCollected}%`) : 'No term'}
        sub={fees ? `${naira(fees.collected)} of ${naira(fees.expected)} collected` : 'Set a current term'}
      />
      <Card
        to="/dashboard/fees"
        icon={FiAlertCircle}
        tone="bg-amber-50 text-amber-600"
        title="Fee defaulters"
        value={fees ? fees.defaulters : '-'}
        sub={fees ? `${naira(fees.outstanding)} outstanding` : 'Set a current term'}
      />
      <Card
        to={approvals.admissions > 0 && approvals.total === approvals.admissions ? '/dashboard/admissions' : '/dashboard/hr-admin?tab=requests'}
        icon={FiInbox}
        tone="bg-purple-50 text-purple-600"
        title="Waiting for approval"
        value={approvals.total}
        sub={approvals.total === 0
          ? 'Nothing pending'
          : [
              approvals.leaves && `${approvals.leaves} leave`,
              approvals.loans && `${approvals.loans} loan`,
              approvals.materials && `${approvals.materials} materials`,
              approvals.messages && `${approvals.messages} messages`,
              approvals.admissions && `${approvals.admissions} admissions`
            ].filter(Boolean).join(', ')}
      />
    </div>
  );
};

export default PrincipalSummary;
