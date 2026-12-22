import React, { useState, useEffect } from 'react';
import { api } from '../../api';
import { toast } from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import { generatePayslip } from '../../utils/payslipGenerator';
import { useSchoolSettings } from '../../hooks/useSchoolSettings';

const StaffHRDashboard = () => {
  const [data, setData] = useState({ salaries: [], loans: [], leaves: [], materials: [], messages: [] });
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('payroll'); // payroll, loans, requests
  const [showLoanModal, setShowLoanModal] = useState(false);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [showMaterialModal, setShowMaterialModal] = useState(false);
  const [showMessageModal, setShowMessageModal] = useState(false);

  const [loanForm, setLoanForm] = useState({ amount: '', reason: '', repaymentMonths: '1' });
  const [leaveForm, setLeaveForm] = useState({ type: 'ANNUAL', startDate: '', endDate: '', reason: '' });
  const [materialForm, setMaterialForm] = useState({ items: '', priority: 'NORMAL' });
  const [messageForm, setMessageForm] = useState({ subject: '', message: '' });
  const { settings: schoolSettings } = useSchoolSettings();

  useEffect(() => {
    fetchRecords();
  }, []);

  const fetchRecords = async () => {
    try {
      setLoading(true);
      const res = await api.get('/api/hr/my-records');
      if (res.ok) setData(await res.json());
    } catch (e) { toast.error('Connection to HR hub interrupted'); }
    finally { setLoading(false); }
  };

  // Shows the reason the server gave (for example "You already have a loan request waiting") instead of failing silently
  const showServerError = async (res, fallback) => {
    let message = fallback;
    try { const data = await res.json(); if (data && data.error) message = data.error; } catch (e) { /* keep fallback */ }
    toast.error(message);
  };

  const handleLoanRequest = async () => {
    if (!loanForm.amount || !loanForm.reason) return toast.error('Amount and reason required');
    try {
      const res = await api.post('/api/hr/loan-request', loanForm);
      if (res.ok) {
        toast.success('Loan application submitted for review');
        setShowLoanModal(false);
        fetchRecords();
      } else {
        await showServerError(res, 'Application failed');
      }
    } catch (e) { toast.error('Application failed'); }
  };

  const handleLeaveRequest = async () => {
    if (!leaveForm.startDate || !leaveForm.endDate || !leaveForm.reason) return toast.error('All fields required');
    try {
      const res = await api.post('/api/hr/leave-request', leaveForm);
      if (res.ok) {
        toast.success('Leave request submitted');
        setShowLeaveModal(false);
        fetchRecords();
      } else {
        await showServerError(res, 'Submission failed');
      }
    } catch (e) { toast.error('Submission failed'); }
  };

  const handleMaterialRequest = async () => {
    if (!materialForm.items) return toast.error('Items list required');
    try {
      const res = await api.post('/api/hr/material-request', { 
        items: materialForm.items.split(',').map(i => i.trim()),
        priority: materialForm.priority
      });
      if (res.ok) {
        toast.success('Material requisition synchronized');
        setShowMaterialModal(false);
        fetchRecords();
      } else {
        await showServerError(res, 'Sync failed');
      }
    } catch (e) { toast.error('Sync failed'); }
  };

  const handleMessageSubmit = async () => {
    if (!messageForm.subject || !messageForm.message) return toast.error('Subject and message required');
    try {
      const res = await api.post('/api/hr/message', messageForm);
      if (res.ok) {
        toast.success('Message sent to HR successfully');
        setShowMessageModal(false);
        setMessageForm({ subject: '', message: '' });
        fetchRecords();
      } else {
        await showServerError(res, 'Submission failed');
      }
    } catch (e) { toast.error('Submission failed'); }
  };

  if (loading) return <div className="p-20 text-center animate-pulse font-bold text-gray-300 uppercase tracking-wider">Accessing Personnel Files...</div>;

  return (
    <div className="space-y-8 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-700">
      {/* Header Card */}
      <div className="bg-gradient-to-br from-slate-900 to-indigo-900 p-8 sm:p-12 rounded-[3rem] shadow-2xl relative overflow-hidden text-white border-4 border-white/5">
         <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full -mr-32 -mt-32"></div>
         <div className="relative z-10 flex flex-col md:flex-row justify-between items-start md:items-center gap-8">
            <div>
               <div className="flex items-center gap-3 mb-4">
                  <span className="px-4 py-1.5 bg-indigo-500/20 backdrop-blur-md rounded-full text-xs font-bold uppercase tracking-[0.2em] border border-white/20 text-indigo-100">Personnel Financial Hub</span>
               </div>
               <h1 className="text-4xl sm:text-6xl font-bold tracking-tight leading-none mb-6 uppercase text-white drop-shadow-2xl">HR Dashboard</h1>
               
               <div className="flex flex-wrap gap-3">
                  <button onClick={() => setActiveTab('payroll')} className={`px-6 py-3 rounded-2xl text-xs font-bold uppercase tracking-wider transition-all ${activeTab === 'payroll' ? 'bg-primary text-white shadow-lg' : 'bg-white/10 text-white/90 hover:bg-white/20'}`}>Payroll History</button>
                  <button onClick={() => setActiveTab('loans')} className={`px-6 py-3 rounded-2xl text-xs font-bold uppercase tracking-wider transition-all ${activeTab === 'loans' ? 'bg-primary text-white shadow-lg' : 'bg-white/10 text-white/90 hover:bg-white/20'}`}>Loan Center</button>
                  <button onClick={() => setActiveTab('requests')} className={`px-6 py-3 rounded-2xl text-xs font-bold uppercase tracking-wider transition-all ${activeTab === 'requests' ? 'bg-primary text-white shadow-lg' : 'bg-white/10 text-white/90 hover:bg-white/20'}`}>Requisitions</button>
                  <button onClick={() => setActiveTab('messages')} className={`px-6 py-3 rounded-2xl text-xs font-bold uppercase tracking-wider transition-all ${activeTab === 'messages' ? 'bg-primary text-white shadow-lg' : 'bg-white/10 text-white/90 hover:bg-white/20'}`}>HR Messages</button>
                  <button onClick={() => setActiveTab('analytics')} className={`px-6 py-3 rounded-2xl text-xs font-bold uppercase tracking-wider transition-all ${activeTab === 'analytics' ? 'bg-primary text-white shadow-lg' : 'bg-white/10 text-white/90 hover:bg-white/20'}`}>Analytics</button>
               </div>
            </div>

            <div className="flex gap-4">
               <div className="bg-white/10 backdrop-blur-xl p-6 rounded-[2.5rem] border border-white/20 text-center shadow-inner">
                  <p className="text-xs font-bold uppercase tracking-wider text-indigo-100 mb-1">Last Net Pay</p>
                  <p className="text-3xl font-bold leading-none text-white drop-shadow-md">₦{data.salaries[0]?.netPay?.toLocaleString() || '0'}</p>
               </div>
            </div>
         </div>
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'payroll' && (
          <motion.div key="payroll" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="space-y-6">
             <div className="bg-white p-8 rounded-[3rem] shadow-xl border border-gray-100">
                <h3 className="text-2xl font-bold text-gray-900 uppercase tracking-tight mb-8">Monthly Salary Records</h3>
                 <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full">
                       <thead>
                          <tr className="text-left border-b border-gray-50">
                             <th className="pb-4 text-xs font-bold text-slate-600 uppercase tracking-wider">Period</th>
                             <th className="pb-4 text-xs font-bold text-slate-600 uppercase tracking-wider">Base Salary</th>
                             <th className="pb-4 text-xs font-bold text-emerald-700 uppercase tracking-wider">Allowances</th>
                             <th className="pb-4 text-xs font-bold text-rose-700 uppercase tracking-wider">Deductions</th>
                             <th className="pb-4 text-xs font-bold text-slate-600 uppercase tracking-wider">Net Pay</th>
                             <th className="pb-4 text-xs font-bold text-slate-600 uppercase tracking-wider text-right">Status</th>
                          </tr>
                       </thead>
                       <tbody className="divide-y divide-gray-50">
                          {data.salaries.length === 0 ? (
                             <tr><td colSpan="6" className="py-20 text-center font-bold text-gray-300 uppercase tracking-wider">No payroll data generated yet</td></tr>
                          ) : data.salaries.map(s => (
                             <tr key={s.id} className="group hover:bg-gray-50/50 transition-all">
                                <td className="py-6 font-bold text-gray-900 uppercase tracking-tight">
                                   {new Date(0, s.voucher.month - 1).toLocaleString('default', { month: 'long' })} {s.voucher.year}
                                </td>
                                <td className="py-6 font-bold text-gray-600">₦{s.baseSalary.toLocaleString()}</td>
                                <td className="py-6">
                                   <div className="flex flex-col gap-1">
                                      <span className="font-bold text-emerald-600">₦{s.totalAllowances.toLocaleString()}</span>
                                      {s.allowances.map((a, i) => (
                                         <span key={i} className="text-xs font-bold text-emerald-400 uppercase tracking-wider">{a.type}: {a.description}</span>
                                      ))}
                                   </div>
                                </td>
                                <td className="py-6">
                                   <div className="flex flex-col gap-1">
                                      <span className="font-bold text-rose-600">₦{s.totalDeductions.toLocaleString()}</span>
                                      {s.deductions.map((d, i) => (
                                         <span key={i} className="text-xs font-bold text-rose-400 uppercase tracking-wider">{d.reason}: -₦{d.amount}</span>
                                      ))}
                                   </div>
                                </td>
                                <td className="py-6 font-bold text-indigo-600">₦{s.netPay.toLocaleString()}</td>
                                <td className="py-6 text-right flex items-center justify-end gap-3">
                                   <button onClick={() => generatePayslip(s, schoolSettings)} className="p-2 bg-gray-50 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all" title="Download Payslip">
                                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                                   </button>
                                   <span className={`px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider ${s.status === 'PAID' ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}`}>
                                      {s.status}
                                   </span>
                                </td>
                             </tr>
                          ))}
                       </tbody>
                    </table>
                 </div>

                 {/* Mobile Cards */}
                 <div className="sm:hidden space-y-4">
                    {data.salaries.length === 0 ? (
                       <div className="py-20 text-center font-bold text-gray-300 uppercase tracking-wider">No payroll data generated yet</div>
                    ) : data.salaries.map(s => (
                       <div key={s.id} className="bg-gray-50 p-6 rounded-[2.5rem] border border-gray-100 space-y-4">
                          <div className="flex justify-between items-start">
                             <div>
                                <h4 className="font-bold text-gray-900 uppercase">{new Date(0, s.voucher.month - 1).toLocaleString('default', { month: 'long' })} {s.voucher.year}</h4>
                                <span className={`inline-block mt-1 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${s.status === 'PAID' ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}`}>
                                   {s.status}
                                </span>
                             </div>
                             <button onClick={() => generatePayslip(s, schoolSettings)} className="p-3 bg-white text-indigo-600 rounded-xl shadow-sm">
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                             </button>
                          </div>
                          <div className="grid grid-cols-2 gap-4 pt-2">
                             <div>
                                <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Net Pay</p>
                                <p className="text-xl font-bold text-indigo-600 leading-none">₦{s.netPay.toLocaleString()}</p>
                             </div>
                             <div>
                                <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Base Salary</p>
                                <p className="text-sm font-bold text-gray-600 leading-none">₦{s.baseSalary.toLocaleString()}</p>
                             </div>
                          </div>
                          {(s.totalAllowances > 0 || s.totalDeductions > 0) && (
                             <div className="pt-2 border-t border-gray-200/50 space-y-2">
                                {s.totalAllowances > 0 && <p className="text-xs font-bold text-emerald-600 uppercase tracking-wider">+₦{s.totalAllowances.toLocaleString()} Allowances</p>}
                                {s.totalDeductions > 0 && <p className="text-xs font-bold text-rose-600 uppercase tracking-wider">-₦{s.totalDeductions.toLocaleString()} Deductions</p>}
                             </div>
                          )}
                       </div>
                    ))}
                 </div>
             </div>
          </motion.div>
        )}

        {activeTab === 'loans' && (
          <motion.div key="loans" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="space-y-6">
             <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="md:col-span-2 bg-white p-8 rounded-[3rem] shadow-xl border border-gray-100">
                   <h3 className="text-2xl font-bold text-gray-900 uppercase tracking-tight mb-8">Loan History</h3>
                   <div className="space-y-4">
                      {data.loans.length === 0 ? (
                         <div className="py-20 text-center font-bold text-gray-300 uppercase tracking-wider border-2 border-dashed border-gray-50 rounded-[2rem]">No credit history identified</div>
                      ) : data.loans.map(loan => (
                         <div key={loan.id} className="flex items-center justify-between p-6 bg-gray-50 rounded-2xl border border-gray-100 group hover:bg-white transition-all">
                            <div>
                               <p className="text-lg font-bold text-gray-900">₦{loan.amount.toLocaleString()}</p>
                               <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">{loan.reason}</p>
                               <p className="text-xs font-bold text-indigo-500 uppercase">Repayment: {loan.repaymentMonths} Months</p>
                               {loan.processedAt && loan.status !== 'PENDING' && (
                                  <p className="mt-1 text-xs font-medium text-gray-500">
                                     {loan.status === 'APPROVED' || loan.status === 'COMPLETED'
                                        ? `Approved ${new Date(loan.processedAt).toLocaleDateString()} · repaid ${loan.repaidMonths}/${loan.repaymentMonths} months. Repayments come out of your pay automatically.`
                                        : `Decided ${new Date(loan.processedAt).toLocaleDateString()}`}
                                  </p>
                               )}
                               {loan.rejectionReason && <p className="mt-2 text-xs font-bold text-rose-500 bg-rose-50 p-2 rounded-lg border border-rose-100">Reason: {loan.rejectionReason}</p>}
                            </div>
                            <span className={`px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider ${
                               loan.status === 'APPROVED' ? 'bg-emerald-500 text-white' : 
                               loan.status === 'PENDING' ? 'bg-amber-500 text-white' : 'bg-gray-200 text-gray-500'
                            }`}>{loan.status}</span>
                         </div>
                      ))}
                   </div>
                </div>

                <div className="bg-indigo-600 text-white p-8 rounded-[3rem] shadow-2xl flex flex-col justify-between">
                   <div>
                      <h3 className="text-2xl font-bold uppercase tracking-tight mb-2">Loan Request</h3>
                      <p className="text-xs font-bold text-indigo-200 uppercase tracking-wider leading-relaxed mb-8">Apply for institutional credit facilities with streamlined approvals</p>
                   </div>
                   <button onClick={() => setShowLoanModal(true)} className="w-full bg-white text-indigo-600 py-4 rounded-2xl font-bold text-xs uppercase tracking-wider shadow-xl hover:scale-105 transition-all">Start Application</button>
                </div>
             </div>
          </motion.div>
        )}

        {activeTab === 'requests' && (
          <motion.div key="requests" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="grid grid-cols-1 md:grid-cols-2 gap-8">
             <div className="bg-white p-8 rounded-[3rem] shadow-xl border border-gray-100">
                <div className="flex justify-between items-center mb-8">
                   <h3 className="text-2xl font-bold text-gray-900 uppercase tracking-tight">Leave Center</h3>
                   <button onClick={() => setShowLeaveModal(true)} className="bg-indigo-50 text-indigo-600 p-3 rounded-xl hover:bg-indigo-600 hover:text-white transition-all shadow-sm">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                   </button>
                </div>
                <div className="space-y-4">
                   {data.leaves.map(l => (
                      <div key={l.id} className="p-4 bg-gray-50 rounded-2xl border border-gray-100">
                         <div className="flex justify-between items-start mb-2">
                            <span className="text-xs font-bold text-indigo-600 uppercase tracking-wider px-2 py-1 bg-indigo-50 rounded-lg">{l.type}</span>
                            <span className={`text-xs font-bold uppercase ${l.status === 'APPROVED' ? 'text-emerald-600' : 'text-amber-600'}`}>{l.status}</span>
                         </div>
                         <p className="text-sm font-bold text-gray-800 mb-1">{l.reason}</p>
                         <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">{new Date(l.startDate).toLocaleDateString()} - {new Date(l.endDate).toLocaleDateString()}</p>
                         {l.rejectionReason && <p className="text-xs font-bold text-rose-500 bg-rose-50 p-2 rounded-lg border border-rose-100">Reason: {l.rejectionReason}</p>}
                      </div>
                   ))}
                </div>
             </div>

             <div className="bg-white p-8 rounded-[3rem] shadow-xl border border-gray-100">
                <div className="flex justify-between items-center mb-8">
                   <h3 className="text-2xl font-bold text-gray-900 uppercase tracking-tight">Material Requisition</h3>
                   <button onClick={() => setShowMaterialModal(true)} className="bg-emerald-50 text-emerald-600 p-3 rounded-xl hover:bg-emerald-600 hover:text-white transition-all shadow-sm">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                   </button>
                </div>
                <div className="space-y-4">
                   {data.materials.map(m => (
                      <div key={m.id} className="p-4 bg-gray-50 rounded-2xl border border-gray-100">
                         <div className="flex justify-between items-start mb-3">
                            <span className={`text-xs font-bold uppercase tracking-wider px-2 py-1 rounded-lg ${m.priority === 'URGENT' ? 'bg-rose-50 text-rose-600' : 'bg-gray-100 text-gray-500'}`}>{m.priority}</span>
                            <span className="text-xs font-bold uppercase text-indigo-600">{m.status}</span>
                         </div>
                         <div className="flex flex-wrap gap-2">
                            {(() => {
                               try {
                                  return JSON.parse(m.items).map((item, i) => (
                                     <span key={i} className="text-xs font-bold bg-white px-3 py-1 rounded-full border border-gray-100 shadow-sm">{item}</span>
                                  ));
                               } catch (e) { return <span className="text-xs text-gray-500">Invalid Data</span>; }
                            })()}
                         </div>
                         <p className="text-xs font-bold text-gray-500 uppercase mt-3 mb-2">Requested on {new Date(m.createdAt).toLocaleDateString()}</p>
                         {m.rejectionReason && <p className="text-xs font-bold text-rose-500 bg-rose-50 p-2 rounded-lg border border-rose-100">Reason: {m.rejectionReason}</p>}
                      </div>
                   ))}
                </div>
             </div>
          </motion.div>
        )}

        {activeTab === 'messages' && (
          <motion.div key="messages" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="space-y-6">
             <div className="bg-white p-8 rounded-[3rem] shadow-xl border border-gray-100">
                <div className="flex justify-between items-center mb-8">
                   <div>
                      <h3 className="text-2xl font-bold text-gray-900 uppercase tracking-tight mb-1">Direct HR Comms</h3>
                      <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">General inquiries, complaints, and direct lines to administration</p>
                   </div>
                   <button onClick={() => setShowMessageModal(true)} className="bg-indigo-600 text-white px-6 py-3 rounded-2xl font-bold text-xs uppercase tracking-wider shadow-xl shadow-indigo-600/20 hover:scale-105 transition-all">Send Message</button>
                </div>
                <div className="space-y-4">
                   {data.messages?.length === 0 ? (
                      <div className="py-20 text-center font-bold text-gray-300 uppercase tracking-wider border-2 border-dashed border-gray-50 rounded-[2rem]">No communication history</div>
                   ) : data.messages?.map(msg => (
                      <div key={msg.id} className="p-6 bg-gray-50 rounded-2xl border border-gray-100">
                         <div className="flex justify-between items-start mb-4">
                            <div>
                               <h4 className="font-bold text-gray-900 uppercase">{msg.subject}</h4>
                               <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mt-1">{new Date(msg.createdAt).toLocaleString()}</p>
                            </div>
                            <span className={`px-3 py-1 rounded-lg text-xs font-bold uppercase tracking-wider ${
                               msg.status === 'RESPONDED' ? 'bg-emerald-50 text-emerald-600' : 
                               msg.status === 'PENDING' ? 'bg-amber-50 text-amber-600' : 'bg-gray-200 text-gray-500'
                            }`}>{msg.status}</span>
                         </div>
                         <p className="text-sm font-medium text-gray-700 mb-4 whitespace-pre-wrap">{msg.message}</p>
                         
                         {msg.response && (
                            <div className="mt-4 p-4 bg-indigo-50/50 rounded-xl border border-indigo-100 relative">
                               <div className="absolute -top-2 left-4 px-2 bg-indigo-100 text-indigo-600 text-xs font-bold uppercase tracking-wider rounded-full">Admin Response</div>
                               <p className="text-sm font-medium text-indigo-900 whitespace-pre-wrap">{msg.response}</p>
                               {msg.processedAt && <p className="text-xs font-bold text-indigo-400 uppercase tracking-wider mt-2">{new Date(msg.processedAt).toLocaleString()}</p>}
                            </div>
                         )}
                      </div>
                   ))}
                </div>
             </div>
          </motion.div>
        )}
          {activeTab === 'analytics' && (
            <motion.div key="analytics" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                 <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex flex-col justify-center items-center text-center">
                    <p className="text-gray-500 text-xs uppercase font-bold tracking-wider mb-2">Total Salary Received</p>
                    <h3 className="text-3xl font-bold text-emerald-600">
                       {schoolSettings?.currencySymbol || '₦'}
                       {data.salaries.reduce((sum, s) => sum + (s.netPay || 0), 0).toLocaleString()}
                    </h3>
                 </div>
                 <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex flex-col justify-center items-center text-center">
                    <p className="text-gray-500 text-xs uppercase font-bold tracking-wider mb-2">Active Loans</p>
                    <h3 className="text-4xl font-bold text-rose-500">{data.loans.filter(l => l.status === 'APPROVED' && l.amountRemaining > 0).length}</h3>
                 </div>
                 <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex flex-col justify-center items-center text-center">
                    <p className="text-gray-500 text-xs uppercase font-bold tracking-wider mb-2">Leave Requests (YTD)</p>
                    <h3 className="text-4xl font-bold text-blue-500">{data.leaves.length}</h3>
                 </div>
                 <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex flex-col justify-center items-center text-center">
                    <p className="text-gray-500 text-xs uppercase font-bold tracking-wider mb-2">Pending Requisitions</p>
                    <h3 className="text-4xl font-bold text-amber-500">{data.materials.filter(m => m.status === 'PENDING').length}</h3>
                 </div>
              </div>

              <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 mt-6">
                 <h3 className="text-lg font-bold uppercase tracking-tight mb-4 text-slate-800">Income Overview (Last 6 Months)</h3>
                 <div className="h-64 flex items-end gap-2 px-4 pb-4 border-b border-gray-100 relative">
                    {data.salaries.slice(0, 6).reverse().map((s, idx) => {
                       const maxSalary = Math.max(...data.salaries.slice(0, 6).map(s => s.netPay || 0), 1);
                       const heightPercentage = Math.round(((s.netPay || 0) / maxSalary) * 100);
                       return (
                          <div key={idx} className="flex-1 flex flex-col justify-end items-center group relative">
                             <div className="w-full max-w-[40px] bg-indigo-500 rounded-t-lg transition-all duration-500 group-hover:bg-indigo-400" style={{ height: `${heightPercentage}%`, minHeight: '10%' }}></div>
                             <p className="text-xs font-bold text-gray-500 mt-2 origin-left whitespace-nowrap">
                                {new Date(0, s.voucher.month - 1).toLocaleString('default', { month: 'short' })} '{s.voucher.year.toString().slice(-2)}
                             </p>
                             <div className="absolute -top-10 opacity-0 group-hover:opacity-100 transition-opacity bg-slate-900 text-white text-xs font-bold px-2 py-1 rounded shadow-lg whitespace-nowrap z-10">
                                ₦{s.netPay?.toLocaleString()}
                             </div>
                          </div>
                       );
                    })}
                    {data.salaries.length === 0 && (
                       <div className="absolute inset-0 flex items-center justify-center text-gray-500 text-sm font-bold uppercase tracking-wider">
                          No Income Data Available
                       </div>
                    )}
                 </div>
              </div>
            </motion.div>
          )}
      </AnimatePresence>

      {/* Modals */}
      {showLoanModal && (
          <div className="fixed inset-0 bg-slate-900/40 z-[100] flex items-center justify-center p-4 overflow-y-auto">
             <div className="bg-white rounded-2xl w-full max-w-lg p-6 sm:p-6 sm:p-8 shadow-2xl my-auto max-h-[90vh] overflow-y-auto">
                <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-5">Loan Application</h2>
                <div className="space-y-4 sm:space-y-6">
                   <div>
                      <label className="text-sm font-semibold text-gray-700 mb-1.5 block">Requested Principal (₦)</label>
                      <input type="number" value={loanForm.amount} onChange={e => setLoanForm({...loanForm, amount: e.target.value})} className="w-full bg-white border border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 py-3 sm:py-4 px-5 sm:px-6 outline-none font-bold text-base focus:ring-4 focus:ring-primary/10 transition-all" placeholder="50000" />
                   </div>
                   <div>
                      <label className="text-sm font-semibold text-gray-700 mb-1.5 block">Repayment Tenure (Months)</label>
                      <select value={loanForm.repaymentMonths} onChange={e => setLoanForm({...loanForm, repaymentMonths: e.target.value})} className="w-full bg-white border border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 py-3 sm:py-4 px-5 sm:px-6 outline-none font-bold text-base focus:ring-4 focus:ring-primary/10 transition-all">
                         {[1,2,3,4,5,6,12].map(m => <option key={m} value={m}>{m} Months</option>)}
                      </select>
                   </div>
                   <div>
                      <label className="text-sm font-semibold text-gray-700 mb-1.5 block">Justification</label>
                      <textarea value={loanForm.reason} onChange={e => setLoanForm({...loanForm, reason: e.target.value})} className="w-full bg-white border border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 py-3 sm:py-4 px-5 sm:px-6 outline-none font-bold text-base focus:ring-4 focus:ring-primary/10 transition-all h-20 sm:h-24 resize-none" placeholder="Provide reason for credit request..."></textarea>
                   </div>
                   <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 pt-2 sm:pt-4">
                      <button onClick={() => setShowLoanModal(false)} className="order-2 sm:order-1 py-3 sm:py-4 font-semibold text-sm text-gray-600 hover:text-gray-900">Cancel</button>
                      <button onClick={handleLoanRequest} className="order-1 sm:order-2 bg-indigo-600 text-white py-3 sm:py-4 px-6 sm:px-8 rounded-xl font-semibold text-sm shadow-md hover:opacity-90 transition-all">Submit Application</button>
                   </div>
                </div>
             </div>
          </div>
      )}

      {showLeaveModal && (
         <div className="fixed inset-0 bg-slate-900/40 z-[100] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl w-full max-w-lg p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto">
               <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-8">Leave Requisition</h2>
               <div className="space-y-6">
                  <div>
                     <label className="text-sm font-semibold text-gray-700 mb-1.5 block">Classification</label>
                     <select value={leaveForm.type} onChange={e => setLeaveForm({...leaveForm, type: e.target.value})} className="w-full bg-white border border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 py-4 px-6 outline-none font-bold text-base transition-all">
                        <option value="ANNUAL">Annual Leave</option>
                        <option value="SICK">Sick / Medical Leave</option>
                        <option value="EXCUSE">Casual Excuse</option>
                        <option value="MATERNITY">Maternity / Paternity</option>
                     </select>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                     <div>
                        <label className="text-sm font-semibold text-gray-700 mb-1.5 block">Start Date</label>
                        <input type="date" value={leaveForm.startDate} onChange={e => setLeaveForm({...leaveForm, startDate: e.target.value})} className="w-full bg-white border border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 py-4 px-6 outline-none font-bold text-xs transition-all" />
                     </div>
                     <div>
                        <label className="text-sm font-semibold text-gray-700 mb-1.5 block">End Date</label>
                        <input type="date" value={leaveForm.endDate} onChange={e => setLeaveForm({...leaveForm, endDate: e.target.value})} className="w-full bg-white border border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 py-4 px-6 outline-none font-bold text-xs transition-all" />
                     </div>
                  </div>
                  <div>
                     <label className="text-sm font-semibold text-gray-700 mb-1.5 block">Reasoning</label>
                     <textarea value={leaveForm.reason} onChange={e => setLeaveForm({...leaveForm, reason: e.target.value})} className="w-full bg-white border border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 py-4 px-6 outline-none font-bold text-base h-24 resize-none" placeholder="Provide context for the request..."></textarea>
                  </div>
                  <div className="flex gap-4 pt-4">
                     <button onClick={() => setShowLeaveModal(false)} className="flex-1 py-4 font-semibold text-sm text-gray-600 hover:text-gray-900">Cancel</button>
                     <button onClick={handleLeaveRequest} className="flex-2 bg-indigo-600 text-white py-4 px-8 rounded-xl font-semibold text-sm shadow-md hover:opacity-90 transition-all">Submit Requisition</button>
                  </div>
               </div>
            </div>
         </div>
      )}

      {showMaterialModal && (
         <div className="fixed inset-0 bg-slate-900/40 z-[100] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl w-full max-w-lg p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto">
               <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-8">Supply Requisition</h2>
               <div className="space-y-6">
                  <div>
                     <label className="text-sm font-semibold text-gray-700 mb-1.5 block">Items (Comma separated)</label>
                     <textarea value={materialForm.items} onChange={e => setMaterialForm({...materialForm, items: e.target.value})} className="w-full bg-white border border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 py-4 px-6 outline-none font-bold text-base h-24 resize-none focus:ring-4 focus:ring-emerald-500/10 transition-all" placeholder="e.g. White Board Marker, Pens, Refiller..."></textarea>
                  </div>
                  <div>
                     <label className="text-sm font-semibold text-gray-700 mb-1.5 block">Priority Strategy</label>
                     <select value={materialForm.priority} onChange={e => setMaterialForm({...materialForm, priority: e.target.value})} className="w-full bg-white border border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 py-4 px-6 outline-none font-bold text-base transition-all">
                        <option value="NORMAL">Standard Deployment</option>
                        <option value="URGENT">Urgent Allocation</option>
                     </select>
                  </div>
                  <div className="flex gap-4 pt-4">
                     <button onClick={() => setShowMaterialModal(false)} className="flex-1 py-4 font-semibold text-sm text-gray-600 hover:text-gray-900">Cancel</button>
                     <button onClick={handleMaterialRequest} className="flex-2 bg-emerald-600 text-white py-4 px-8 rounded-xl font-semibold text-sm shadow-md hover:opacity-90 transition-all">Synchronize Requisition</button>
                  </div>
               </div>
            </div>
         </div>
      )}

      {showMessageModal && (
         <div className="fixed inset-0 bg-slate-900/40 z-[100] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl w-full max-w-lg p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto">
               <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-8">HR Communication</h2>
               <div className="space-y-6">
                  <div>
                     <label className="text-sm font-semibold text-gray-700 mb-1.5 block">Subject</label>
                     <input type="text" value={messageForm.subject} onChange={e => setMessageForm({...messageForm, subject: e.target.value})} className="w-full bg-white border border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 py-4 px-6 outline-none font-bold text-base focus:ring-4 focus:ring-indigo-500/10 transition-all" placeholder="e.g. Salary Discrepancy, General Inquiry..." />
                  </div>
                  <div>
                     <label className="text-sm font-semibold text-gray-700 mb-1.5 block">Message content</label>
                     <textarea value={messageForm.message} onChange={e => setMessageForm({...messageForm, message: e.target.value})} className="w-full bg-white border border-gray-300 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 py-4 px-6 outline-none font-medium text-base h-32 resize-none focus:ring-4 focus:ring-indigo-500/10 transition-all" placeholder="Write your message here..."></textarea>
                  </div>
                  <div className="flex gap-4 pt-4">
                     <button onClick={() => setShowMessageModal(false)} className="flex-1 py-4 font-semibold text-sm text-gray-600 hover:text-gray-900">Cancel</button>
                     <button onClick={handleMessageSubmit} className="flex-2 bg-indigo-600 text-white py-4 px-8 rounded-xl font-semibold text-sm shadow-md hover:opacity-90 transition-all">Transmit Message</button>
                  </div>
               </div>
            </div>
         </div>
      )}
    </div>
  );
};

export default StaffHRDashboard;
