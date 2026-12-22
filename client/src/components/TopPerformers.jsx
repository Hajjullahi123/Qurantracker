import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { API_BASE_URL } from '../api';

// Photos are stored either as full URLs / data URIs or as paths on the API server.
const photoSrc = (photo) => {
  if (!photo) return null;
  return photo.startsWith('data:') || photo.startsWith('http') ? photo : `${API_BASE_URL}${photo}`;
};

const initials = (name) => (name || '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const subjectList = (subjects) => (subjects || '').split(',').map(s => s.trim()).filter(Boolean);
const percent = (average) => Math.max(0, Math.min(100, parseFloat(average) || 0));

const Avatar = ({ student, size, onDark = false }) => {
  const src = photoSrc(student.photo);
  return (
    <div className={`${size} rounded-full overflow-hidden ${onDark ? 'bg-white' : 'bg-primary/10'} ring-4 ring-white shadow-md flex items-center justify-center shrink-0`}>
      {src ? (
        <img src={src} alt="" className="w-full h-full object-cover" loading="lazy" />
      ) : (
        <span className="font-bold text-primary text-xl">{initials(student.name)}</span>
      )}
    </div>
  );
};

const PerformerCard = ({ student, onSelect }) => {
  const subjects = subjectList(student.subjects).slice(0, 3);
  return (
    <button
      type="button"
      onClick={() => onSelect(student)}
      className="group text-left bg-white rounded-2xl border border-gray-200 shadow-sm p-5 sm:p-6 flex flex-col items-center shrink-0 w-[72%] snap-center sm:w-auto sm:shrink hover:shadow-lg hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary transition motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      aria-label={`${student.name}, top of ${student.class}, average ${student.average}. Open profile`}
    >
      <span className="mb-4 inline-block px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-semibold">
        Top of {student.class}
      </span>
      <Avatar student={student} size="w-24 h-24" />
      <h3 className="mt-4 text-lg font-bold text-gray-900 text-center leading-snug">{student.name}</h3>

      <div className="mt-4 w-full">
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-gray-600">Average</span>
          <span className="text-2xl font-bold text-primary">{student.average}</span>
        </div>
        <div className="mt-1.5 h-2 rounded-full bg-gray-200 overflow-hidden" aria-hidden="true">
          <div className="h-full rounded-full bg-primary" style={{ width: `${percent(student.average)}%` }}></div>
        </div>
      </div>

      {subjects.length > 0 && (
        <div className="mt-4 flex flex-wrap justify-center gap-1.5">
          {subjects.map(s => (
            <span key={s} className="px-2.5 py-1 rounded-full bg-gray-100 text-gray-700 text-xs font-medium">{s}</span>
          ))}
        </div>
      )}

      {student.isFallback && (
        <p className="mt-4 text-xs text-gray-500 text-center">From {student.fallbackTerm}</p>
      )}
    </button>
  );
};

const SkeletonCard = () => (
  <div className="bg-white rounded-2xl border border-gray-200 p-6 flex flex-col items-center shrink-0 w-[72%] sm:w-auto animate-pulse motion-reduce:animate-none" aria-hidden="true">
    <div className="h-6 w-28 rounded-full bg-gray-200 mb-4"></div>
    <div className="w-24 h-24 rounded-full bg-gray-200"></div>
    <div className="mt-4 h-5 w-40 rounded bg-gray-200"></div>
    <div className="mt-6 h-6 w-full rounded bg-gray-200"></div>
    <div className="mt-4 h-6 w-3/4 rounded bg-gray-200"></div>
  </div>
);

export const TopPerformersSection = ({ students, loading, onSelect }) => (
  <section id="top-performers" className="py-12 sm:py-16 scroll-mt-24 bg-gradient-to-br from-gray-50 to-primary/5" aria-labelledby="top-performers-title">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div className="text-center mb-12 max-w-2xl mx-auto">
        <span className="inline-block px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold mb-3">Academic excellence</span>
        <h2 id="top-performers-title" className="text-3xl sm:text-4xl font-bold text-gray-900 mb-3">Our Top Performers</h2>
        <p className="text-lg text-gray-600">The top student in each class, based on published results.</p>
      </div>

      {loading ? (
        <div className="flex gap-4 overflow-x-auto snap-x snap-mandatory -mx-4 px-4 pb-3 sm:mx-0 sm:px-0 sm:pb-0 sm:grid sm:grid-cols-2 lg:grid-cols-3 sm:gap-6 sm:overflow-visible">
          {[0, 1, 2].map(i => <SkeletonCard key={i} />)}
        </div>
      ) : students.length > 0 ? (
        <div className="flex gap-4 overflow-x-auto snap-x snap-mandatory -mx-4 px-4 pb-3 sm:mx-0 sm:px-0 sm:pb-0 sm:grid sm:grid-cols-2 lg:grid-cols-3 sm:gap-6 sm:overflow-visible">
          {students.map(student => (
            <PerformerCard key={student.id ?? `${student.class}-${student.name}`} student={student} onSelect={onSelect} />
          ))}
        </div>
      ) : (
        <div className="max-w-xl mx-auto text-center bg-white rounded-2xl border border-gray-200 p-10">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-amber-100 flex items-center justify-center text-3xl" aria-hidden="true">🏆</div>
          <h3 className="text-xl font-bold text-gray-900 mb-2">Top performers will appear here</h3>
          <p className="text-gray-600">They are shown once the school has published a class&apos;s results for a term.</p>
        </div>
      )}

      <div className="text-center mt-10">
        <Link
          to="/login"
          className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-primary text-white font-semibold shadow-md hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary transition"
        >
          Parent &amp; Student Portal
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
          </svg>
        </Link>
      </div>
    </div>
  </section>
);

export const StudentProfileModal = ({ student, onClose }) => {
  const closeRef = useRef(null);

  useEffect(() => {
    if (!student) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [student, onClose]);

  if (!student) return null;
  const subjects = subjectList(student.subjects);

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="performer-title">
      <div className="absolute inset-0 bg-gray-900/70" onClick={onClose} aria-hidden="true"></div>
      <div className="relative w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] overflow-y-auto">
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close profile"
          className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full bg-white/90 text-gray-800 shadow flex items-center justify-center hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        <div className="bg-primary px-6 pt-10 pb-12 flex flex-col items-center text-center">
          <Avatar student={student} size="w-28 h-28" onDark />
          <h2 id="performer-title" className="mt-4 text-2xl font-bold text-white leading-snug">{student.name}</h2>
          <p className="mt-1 text-white/90 text-sm">{student.class}</p>
        </div>

        <div className="px-6 pb-6 -mt-6">
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 text-center">
              <p className="text-2xl font-bold text-primary">{student.average}</p>
              <p className="text-xs text-gray-600">Average score</p>
            </div>
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 text-center">
              <p className="text-base font-bold text-gray-900 leading-tight pt-1.5">Top of class</p>
              <p className="text-xs text-gray-600 mt-1">{student.achievement}</p>
            </div>
          </div>

          {subjects.length > 0 && (
            <div className="mt-6">
              <h3 className="text-sm font-semibold text-gray-900 mb-2">Strongest subjects</h3>
              <div className="flex flex-wrap gap-2">
                {subjects.map(s => (
                  <span key={s} className="px-3 py-1.5 rounded-full bg-gray-100 text-gray-800 text-sm font-medium">{s}</span>
                ))}
              </div>
            </div>
          )}

          {student.isFallback && <p className="mt-5 text-xs text-gray-500">Results from {student.fallbackTerm}.</p>}
        </div>
      </div>
    </div>
  );
};
