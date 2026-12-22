import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import { parseQuestionContent } from '../../utils/cbtUtils';

// Mark the written answers of an exam, one question at a time
const CBTEssayMarking = ({ examId, onClose, onChanged }) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [qIndex, setQIndex] = useState(0);
  const [draft, setDraft] = useState({});   // `${resultId}:${questionId}` -> text typed in the mark box
  const [saving, setSaving] = useState(null);
  const [onlyPending, setOnlyPending] = useState(false);

  const load = async () => {
    try {
      setLoading(true);
      const response = await api.get(`/api/cbt/${examId}/essays`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not load the essays');
      setData(body);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [examId]);

  if (loading) return <div className="bg-white rounded-xl border p-8 text-center text-gray-500 text-sm">Loading essays...</div>;
  if (!data) return null;

  const questions = data.questions;
  if (questions.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-6 text-sm text-gray-600">
        This exam has no essay questions.
        <button onClick={onClose} className="ml-3 px-3 py-1.5 text-xs font-bold border border-gray-200 rounded-lg hover:bg-gray-50">Close</button>
      </div>
    );
  }

  const q = questions[Math.min(qIndex, questions.length - 1)];
  const { cleanText } = parseQuestionContent(q.questionText, null);
  const waiting = data.attempts.filter(a => a.pending).length;
  const list = data.attempts.filter(a => !onlyPending || typeof a.marks[q.id] !== 'number');

  const save = async (attempt) => {
    const key = `${attempt.resultId}:${q.id}`;
    const typed = draft[key] !== undefined ? draft[key] : (typeof attempt.marks[q.id] === 'number' ? String(attempt.marks[q.id]) : '');
    const value = typed === '' ? null : Number(typed);
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > q.points)) {
      toast.error(`Enter a mark from 0 to ${q.points}`);
      return;
    }
    try {
      setSaving(key);
      const response = await api.put(`/api/cbt/results/${attempt.resultId}/essay-marks`, { marks: { [q.id]: value } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not save the mark');
      setData(prev => ({
        ...prev,
        attempts: prev.attempts.map(a => a.resultId === attempt.resultId
          ? { ...a, marks: body.marks, score: body.score, pending: body.essayPending }
          : a)
      }));
      setDraft(prev => { const n = { ...prev }; delete n[key]; return n; });
      if (onChanged) onChanged();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-gray-100">
        <div>
          <h3 className="text-base font-bold text-gray-900">Mark essays - {data.exam.title}</h3>
          <p className="text-xs text-gray-500">
            {waiting === 0 ? 'Every paper is fully marked. You can import the scores now.' : `${waiting} paper(s) still have unmarked essays. They are not imported into the report until they are marked.`}
          </p>
        </div>
        <button onClick={onClose} className="px-3 py-1.5 text-xs font-bold border border-gray-200 rounded-lg hover:bg-gray-50">Close</button>
      </div>

      <div className="p-4 space-y-4">
        {questions.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {questions.map((x, i) => (
              <button
                key={x.id}
                onClick={() => setQIndex(i)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border ${i === qIndex ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-600 border-gray-200'}`}
              >
                Essay {i + 1}
              </button>
            ))}
          </div>
        )}

        <div className="bg-purple-50 border border-purple-100 rounded-lg p-3">
          <div className="text-[11px] font-black text-purple-700 uppercase tracking-widest mb-1">Question - {q.points} mark{q.points === 1 ? '' : 's'}</div>
          <div className="text-sm text-gray-800 whitespace-pre-wrap">{cleanText}</div>
        </div>

        <label className="flex items-center gap-2 text-xs text-gray-600">
          <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} />
          Show only answers not marked yet
        </label>

        <div className="space-y-3">
          {list.map(a => {
            const key = `${a.resultId}:${q.id}`;
            const value = draft[key] !== undefined ? draft[key] : (typeof a.marks[q.id] === 'number' ? String(a.marks[q.id]) : '');
            const marked = typeof a.marks[q.id] === 'number';
            return (
              <div key={a.resultId} className="border border-gray-200 rounded-lg p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="font-semibold text-sm text-gray-900">
                    {a.name} {a.admissionNumber && <span className="text-xs text-gray-400 font-normal">{a.admissionNumber}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      max={q.points}
                      step="0.5"
                      value={value}
                      onChange={(e) => setDraft(prev => ({ ...prev, [key]: e.target.value }))}
                      className="w-20 px-2 py-1 border border-gray-300 rounded-md text-sm text-center"
                      placeholder={`/ ${q.points}`}
                    />
                    <button
                      onClick={() => save(a)}
                      disabled={saving === key}
                      className="px-3 py-1.5 text-xs font-bold bg-purple-600 text-white rounded-md hover:bg-purple-700 disabled:opacity-50"
                    >
                      {saving === key ? 'Saving...' : marked ? 'Update' : 'Save mark'}
                    </button>
                  </div>
                </div>
                <div className={`text-sm whitespace-pre-wrap rounded-md p-3 ${a.answers[q.id] ? 'bg-gray-50 text-gray-800' : 'bg-red-50 text-red-600 italic'}`}>
                  {a.answers[q.id] || 'No answer written'}
                </div>
              </div>
            );
          })}
          {list.length === 0 && <div className="text-center text-sm text-gray-500 py-6">Nothing to mark here.</div>}
        </div>
      </div>
    </div>
  );
};

export default CBTEssayMarking;
