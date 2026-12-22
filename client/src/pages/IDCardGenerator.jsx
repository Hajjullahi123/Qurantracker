import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { api } from '../api';
import { toast } from '../utils/toast';
import useSchoolSettings from '../hooks/useSchoolSettings';
import { getCardCodes } from '../utils/cardCodes';
import { CardFront, CardBack, ScaledFace, PRINT_SCALE, expiryText } from '../components/idcards/CardFaces';

// Who may find and print cards for other people. Everyone else only sees their own card.
// (The same list is used by the server: students.js CARD_ROLES and attendance.js CARD_ADMIN_ROLES.)
const TOOL_ROLES = ['admin', 'sub_admin', 'principal', 'attendance_admin'];
const STAFF_ROLES = ['teacher', 'principal', 'admin', 'sub_admin', 'accountant', 'attendance_admin', 'examination_officer'];
const ROLE_LABELS = {
  teacher: 'Teacher', principal: 'Principal', admin: 'Administrator', sub_admin: 'Sub Admin', accountant: 'Accountant',
  attendance_admin: 'Attendance Officer', examination_officer: 'Exam Officer', superadmin: 'Platform Administrator'
};
const MAX_SELECTED = 300;
const PREVIEW_SCALE = 0.62;

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const initials = (p) => `${p.firstName?.[0] || ''}${p.lastName?.[0] || ''}`.toUpperCase();

// ---- turning database rows into the one shape the card faces draw ----
const studentPerson = (row, schoolSettings) => {
  const parts = (row.name || '').trim().split(/\s+/).filter(Boolean);
  return {
    key: `s:${row.id}`,
    kind: 'student',
    firstName: row.user?.firstName || parts[0] || 'Student',
    middleName: row.middleName || row.user?.middleName || '',
    lastName: row.user?.lastName || parts.slice(1).join(' ') || '',
    photoUrl: row.user?.photoUrl || row.photoUrl || null,
    hasPhoto: row.hasPhoto !== undefined ? row.hasPhoto : !!(row.user?.photoUrl || row.photoUrl),
    idNumber: row.admissionNumber,
    className: row.classModel ? `${row.classModel.name} ${row.classModel.arm || ''}`.trim() : '',
    classId: row.classId || row.classModel?.id || null,
    roleLabel: 'STUDENT',
    bloodGroup: row.bloodGroup || '',
    expires: expiryText('student', schoolSettings),
    status: row.status
  };
};

const staffPerson = (u) => {
  const photoUrl = u.photoUrl || u.teacher?.photoUrl || null;
  return {
    key: `u:${u.id}`,
    kind: 'staff',
    firstName: u.firstName || '',
    middleName: u.middleName || '',
    lastName: u.lastName || '',
    photoUrl,
    hasPhoto: !!photoUrl,
    idNumber: u.teacher?.staffId || u.username,
    className: '',
    role: u.role,
    roleLabel: (ROLE_LABELS[u.role] || String(u.role || 'Staff').replace(/_/g, ' ')).toUpperCase(),
    bloodGroup: u.bloodGroup || u.teacher?.bloodGroup || '',
    expires: 'PERMANENT'
  };
};

// ---- small pieces ----
const Avatar = ({ person }) => (
  <div className="h-10 w-10 rounded-full bg-primary/10 text-primary font-black text-sm flex items-center justify-center flex-shrink-0">
    {initials(person) || '?'}
  </div>
);

const PersonRow = ({ person, checked, active, onToggle, onOpen }) => (
  <div className={`flex items-center gap-3 px-3 py-2.5 border-b border-gray-100 last:border-0 ${active ? 'bg-primary/5' : 'bg-white'}`}>
    <input
      type="checkbox"
      checked={checked}
      onChange={onToggle}
      aria-label={`Select ${person.firstName} ${person.lastName}`}
      className="h-5 w-5 rounded border-gray-300 text-primary focus:ring-primary flex-shrink-0"
    />
    <button type="button" onClick={onOpen} className="flex-1 min-w-0 flex items-center gap-3 text-left">
      <Avatar person={person} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-gray-900 truncate">
          {person.firstName} {person.middleName} {person.lastName}
        </span>
        <span className="block text-xs text-gray-500 truncate">
          {person.idNumber}{person.kind === 'student' ? ` · ${person.className || 'No class'}` : ` · ${person.roleLabel}`}
          {person.status && !['active', 'ACTIVE'].includes(person.status) ? ` · ${person.status}` : ''}
        </span>
      </span>
      {!person.hasPhoto && (
        <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 flex-shrink-0">No photo</span>
      )}
    </button>
  </div>
);

const IDCardGenerator = () => {
  const { user } = useAuth();
  const { settings: schoolSettings } = useSchoolSettings();
  const isSuper = user?.role === 'superadmin';
  const canUseTools = TOOL_ROLES.includes(user?.role);
  const isDemo = user?.username === 'demo_admin';
  const demoOwnCard = (p) => isDemo && p?.idNumber === 'demo_admin'; // the shared demo login's own card is never printed

  const [tab, setTab] = useState(canUseTools ? 'students' : 'mine');
  const [layout, setLayout] = useState('side'); // side = front and back together, landscape; double = fronts page then backs page
  const [selected, setSelected] = useState(() => new Map()); // key -> person (without photo for students)
  const [activeKey, setActiveKey] = useState(null);
  const [full, setFull] = useState({});          // key -> person with photo, for preview and printing
  const [sheet, setSheet] = useState(null);      // people being printed right now
  const [preparing, setPreparing] = useState(false);
  const previewRef = useRef(null);

  // students tab
  const [classes, setClasses] = useState([]);
  const [q, setQ] = useState('');
  const [classId, setClassId] = useState('');
  const [includeFormer, setIncludeFormer] = useState(false);
  const [results, setResults] = useState([]);
  const [more, setMore] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchSeq = useRef(0);

  // staff tab
  const [staff, setStaff] = useState(null);
  const [staffQ, setStaffQ] = useState('');
  const [staffRole, setStaffRole] = useState('all');

  // my card
  const [mine, setMine] = useState(null);

  // ---------- my card (every role) ----------
  useEffect(() => {
    if (!user) return;
    if (isSuper) {
      setMine({
        key: 'me', kind: 'staff', firstName: user.firstName || 'Platform', middleName: '', lastName: user.lastName || 'Administrator',
        photoUrl: user.photoUrl || null, hasPhoto: !!user.photoUrl, idNumber: user.username, className: '',
        roleLabel: 'PLATFORM ADMINISTRATOR', bloodGroup: '', expires: 'PERMANENT'
      });
      return;
    }
    if (user.role === 'student' && user.student?.id) {
      api.get(`/api/students/${user.student.id}`).then(async (r) => {
        if (r.ok) setMine({ ...studentPerson(await r.json(), schoolSettings), key: 'me' });
      }).catch(() => toast.error('Failed to load your ID card'));
    } else {
      setMine({ ...staffPerson(user), key: 'me' });
    }
  }, [user, isSuper, schoolSettings?.currentSession]);

  // the super admin's card is the platform's, not a school's
  const cardSettings = useMemo(() => (isSuper ? {
    ...schoolSettings, schoolName: 'Hirzul Amani', schoolMotto: 'Global Management Console',
    logoUrl: null, schoolAddress: '', schoolPhone: '', principalSignatureUrl: null
  } : schoolSettings), [isSuper, schoolSettings]);

  // ---------- classes ----------
  useEffect(() => {
    if (!canUseTools) return;
    api.get('/api/classes').then(async (r) => {
      if (r.ok) {
        const list = await r.json();
        setClasses(Array.isArray(list) ? list : []);
      }
    }).catch(() => {});
  }, [canUseTools]);

  // ---------- live student search ----------
  useEffect(() => {
    if (tab !== 'students' || !canUseTools) return;
    if (!q.trim() && !classId) { setResults([]); setMore(false); setSearching(false); return; }
    const seq = ++searchSeq.current;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (q.trim()) params.set('q', q.trim());
        if (classId) params.set('classId', classId);
        if (includeFormer) params.set('includeFormer', 'true');
        params.set('limit', classId ? '300' : '30');
        const r = await api.get(`/api/students/card-search?${params.toString()}`);
        if (seq !== searchSeq.current) return;
        if (r.ok) {
          const body = await r.json();
          setResults((body.students || []).map(s => studentPerson(s, schoolSettings)));
          setMore(!!body.more);
        } else {
          setResults([]);
          toast.error('Could not search students');
        }
      } catch {
        if (seq === searchSeq.current) toast.error('Connection problem while searching');
      } finally {
        if (seq === searchSeq.current) setSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [q, classId, includeFormer, tab, canUseTools, schoolSettings?.currentSession]);

  // ---------- staff list (loaded the first time the tab opens) ----------
  useEffect(() => {
    if (tab !== 'staff' || staff !== null || !canUseTools) return;
    (async () => {
      const lists = await Promise.allSettled(STAFF_ROLES.map(async (role) => {
        const r = await api.get(`/api/users?role=${role}`);
        return r.ok ? r.json() : [];
      }));
      const merged = [];
      const seen = new Set();
      lists.forEach(l => {
        if (l.status !== 'fulfilled' || !Array.isArray(l.value)) return;
        l.value.forEach(u => {
          if (seen.has(u.id) || u.isActive === false) return;
          seen.add(u.id);
          merged.push(staffPerson(u));
        });
      });
      merged.sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`));
      setStaff(merged);
      setFull(prev => {
        const next = { ...prev };
        merged.forEach(p => { next[p.key] = p; });
        return next;
      });
    })();
  }, [tab, staff, canUseTools]);

  const shownStaff = useMemo(() => {
    if (!staff) return [];
    const words = staffQ.toLowerCase().split(/\s+/).filter(Boolean);
    return staff.filter(p => (staffRole === 'all' || p.role === staffRole) &&
      words.every(w => `${p.firstName} ${p.middleName} ${p.lastName} ${p.idNumber}`.toLowerCase().includes(w)));
  }, [staff, staffQ, staffRole]);

  // ---------- photos for the students shown or printed ----------
  const ensureFull = useCallback(async (keys) => {
    const need = keys.filter(k => k.startsWith('s:') && !full[k]);
    if (need.length === 0) return {};
    const got = {};
    for (let i = 0; i < need.length; i += 60) {
      const ids = need.slice(i, i + 60).map(k => parseInt(k.slice(2), 10));
      const r = await api.post('/api/students/card-data', { ids });
      if (!r.ok) throw new Error('card data');
      (await r.json()).forEach(row => {
        const p = studentPerson({ ...row, hasPhoto: undefined }, schoolSettings);
        got[p.key] = p;
      });
    }
    setFull(prev => ({ ...prev, ...got }));
    return got;
  }, [full, schoolSettings]);

  const activePerson = useMemo(() => {
    if (tab === 'mine') return mine;
    if (!activeKey) return null;
    return full[activeKey] || null;
  }, [tab, mine, activeKey, full]);

  useEffect(() => {
    if (tab === 'mine' || !activeKey || full[activeKey]) return;
    ensureFull([activeKey]).catch(() => toast.error('Could not load that card'));
  }, [tab, activeKey, full, ensureFull]);

  // ---------- selecting ----------
  const toggle = (person) => {
    setSelected(prev => {
      const next = new Map(prev);
      if (next.has(person.key)) next.delete(person.key);
      else if (next.size >= MAX_SELECTED) toast.error(`You can select up to ${MAX_SELECTED} cards at once`);
      else next.set(person.key, person);
      return next;
    });
    if (!activeKey) setActiveKey(person.key);
  };

  const open = (person) => {
    setActiveKey(person.key);
    if (window.matchMedia && window.matchMedia('(max-width: 1023px)').matches) {
      setTimeout(() => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    }
  };

  const visibleList = tab === 'students' ? results : shownStaff;
  const allShownSelected = visibleList.length > 0 && visibleList.every(p => selected.has(p.key));
  const toggleAllShown = () => {
    setSelected(prev => {
      const next = new Map(prev);
      if (allShownSelected) visibleList.forEach(p => next.delete(p.key));
      else visibleList.forEach(p => { if (next.size < MAX_SELECTED) next.set(p.key, p); });
      return next;
    });
  };

  // ---------- printing ----------
  const printPeople = async (allPeople) => {
    const people = allPeople.filter(p => !demoOwnCard(p));
    if (people.length < allPeople.length) toast.error('Printing the demo administrator card is disabled in the demo.');
    if (people.length === 0) return;
    setPreparing(true);
    try {
      const keys = people.map(p => p.key);
      const got = await ensureFull(keys);
      const ready = people.map(p => got[p.key] || full[p.key] || p);
      await getCardCodes(ready.map(p => p.idNumber));
      setSheet(ready);
    } catch {
      toast.error('Could not prepare the cards. Check your connection and try again.');
    } finally {
      setPreparing(false);
    }
  };

  useEffect(() => {
    if (!sheet) return;
    let cancelled = false;
    const finish = () => { setSheet(null); window.removeEventListener('afterprint', finish); };
    (async () => {
      await wait(300 + sheet.length * 8);
      const imgs = Array.from(document.querySelectorAll('#idc-print img'));
      await Promise.race([
        Promise.all(imgs.map(i => (i.complete ? null : new Promise(res => { i.onload = res; i.onerror = res; })))),
        wait(4000)
      ]);
      if (cancelled) return;
      window.addEventListener('afterprint', finish);
      window.print();
      setTimeout(finish, 120000);
    })();
    return () => { cancelled = true; window.removeEventListener('afterprint', finish); };
  }, [sheet]);

  const missingPhotos = [...selected.values()].filter(p => !p.hasPhoto).length;
  const printList = tab === 'mine' ? (mine ? [mine] : []) : [...selected.values()];

  // pages for the printed sheet
  const sheetPages = useMemo(() => {
    if (!sheet) return [];
    if (layout === 'side') return [{ type: 'pairs', people: sheet }];
    const pages = [];
    for (let i = 0; i < sheet.length; i += 9) {
      const chunk = sheet.slice(i, i + 9);
      const padded = [...chunk, ...Array(9 - chunk.length).fill(null)];
      pages.push({ type: 'fronts', cells: padded });
      // Backs: each row of three is mirrored so the back lines up behind its front when the paper is flipped on the long edge
      const backs = [];
      for (let r = 0; r < 3; r++) backs.push(...padded.slice(r * 3, r * 3 + 3).reverse());
      pages.push({ type: 'backs', cells: backs });
    }
    return pages;
  }, [sheet, layout]);

  if (!user) return null;

  const tabs = canUseTools
    ? [['students', 'Students'], ['staff', 'Staff'], ['mine', 'My card']]
    : [['mine', 'My card']];

  const PrintPanel = (
    <div className="bg-white rounded-2xl border border-gray-200 p-3 lg:p-4 space-y-2 lg:space-y-3 shadow-lg lg:shadow-none">
      <div>
        <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wide mb-1">Print layout</label>
        <select value={layout} onChange={e => setLayout(e.target.value)} className="w-full rounded-xl border-gray-300 text-sm">
          <option value="side">Front and back together (landscape)</option>
          <option value="double">Double-sided sheet (9 per page)</option>
        </select>
        <p className="hidden lg:block text-[11px] text-gray-500 mt-1.5">
          {layout === 'side'
            ? 'Each card prints at real ID card size (85.6 × 54 mm). Cut along the dashed lines.'
            : 'Print the fronts page, then put the same sheet back and print the backs page, flipping on the long edge.'}
        </p>
      </div>
      {tab !== 'mine' && missingPhotos > 0 && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          {missingPhotos} selected without a photo. Cards will show initials.
        </p>
      )}
      <button
        type="button"
        disabled={printList.length === 0 || preparing || !!sheet || (tab === 'mine' && isDemo)}
        onClick={() => printPeople(printList)}
        className="w-full py-3 rounded-xl bg-primary text-white font-bold text-sm disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {preparing || sheet ? 'Preparing…' : tab === 'mine' ? (isDemo ? 'Printing disabled in demo' : 'Print my card') : `Print ${printList.length} card${printList.length === 1 ? '' : 's'}`}
      </button>
    </div>
  );

  const Preview = (
    <div ref={previewRef} className="scroll-mt-24">
      {activePerson ? (
        <div className="bg-slate-100 rounded-2xl p-4">
          <div className="flex flex-wrap justify-center gap-4">
            <ScaledFace scale={PREVIEW_SCALE} className="shadow-xl bg-white">
              <CardFront person={activePerson} schoolSettings={cardSettings} />
            </ScaledFace>
            <ScaledFace scale={PREVIEW_SCALE} className="shadow-xl bg-white">
              <CardBack person={activePerson} schoolSettings={cardSettings} />
            </ScaledFace>
          </div>
          <p className="text-center text-xs text-gray-500 mt-3">
            {activePerson.firstName} {activePerson.lastName} · {activePerson.idNumber}
          </p>
        </div>
      ) : (
        <div className="bg-slate-50 border-2 border-dashed border-gray-200 rounded-2xl p-8 text-center text-sm text-gray-500">
          {tab === 'mine'
            ? 'Loading your card…'
            : activeKey ? 'Loading the card…' : 'Tap a name to see the card here.'}
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
      <div className="idc-screen">
        <div className="mb-4">
          <h1 className="text-xl sm:text-2xl font-black text-gray-900">ID Cards</h1>
          <p className="text-sm text-gray-500">
            {canUseTools ? 'Find a person, check the card, print one or many.' : isSuper ? 'Your platform ID card.' : 'Your school ID card.'}
          </p>
        </div>

        {isSuper && (
          <p className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 mb-4">
            This is the platform card. To print cards for a school's students and staff, open that school with "Login as" and use ID Cards there.
          </p>
        )}

        {tabs.length > 1 && (
          <div className="flex gap-1 bg-gray-100 rounded-xl p-1 mb-4 w-full sm:w-fit" role="tablist">
            {tabs.map(([id, label]) => (
              <button
                key={id} type="button" role="tab" aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`flex-1 sm:flex-none px-5 py-2 rounded-lg text-sm font-bold transition ${tab === id ? 'bg-white text-primary shadow-sm' : 'text-gray-500'}`}
              >
                {label}{id !== 'mine' && selected.size > 0 && tab !== id ? '' : ''}
              </button>
            ))}
          </div>
        )}

        {tab === 'mine' ? (
          <div className="grid lg:grid-cols-[1fr_20rem] gap-4 items-start">
            {Preview}
            {PrintPanel}
          </div>
        ) : (
          <div className="grid lg:grid-cols-[24rem_1fr] gap-4 items-start">
            {/* Left: find people */}
            <div className="space-y-3">
              {tab === 'students' ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-3 space-y-2">
                  <input
                    type="search" value={q} onChange={e => setQ(e.target.value)}
                    placeholder="Name or admission number"
                    className="w-full rounded-xl border-gray-300 text-sm" autoFocus
                  />
                  <select value={classId} onChange={e => setClassId(e.target.value)} className="w-full rounded-xl border-gray-300 text-sm">
                    <option value="">Any class</option>
                    {classes.map(c => <option key={c.id} value={c.id}>{c.name} {c.arm || ''}</option>)}
                  </select>
                  <label className="flex items-center gap-2 text-xs text-gray-600">
                    <input type="checkbox" checked={includeFormer} onChange={e => setIncludeFormer(e.target.checked)} className="rounded border-gray-300 text-primary" />
                    Include graduated and withdrawn students
                  </label>
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-gray-200 p-3 space-y-2">
                  <input
                    type="search" value={staffQ} onChange={e => setStaffQ(e.target.value)}
                    placeholder="Name or staff ID" className="w-full rounded-xl border-gray-300 text-sm" autoFocus
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[['all', 'All'], ...STAFF_ROLES.map(r => [r, ROLE_LABELS[r]])].map(([r, label]) => (
                      <button
                        key={r} type="button" onClick={() => setStaffRole(r)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${staffRole === r ? 'bg-primary text-white border-primary' : 'bg-white text-gray-600 border-gray-200'}`}
                      >{label}</button>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 bg-gray-50 border-b border-gray-100 text-xs">
                  <label className="flex items-center gap-2 font-bold text-gray-600">
                    <input type="checkbox" checked={allShownSelected} onChange={toggleAllShown} disabled={visibleList.length === 0} className="h-4 w-4 rounded border-gray-300 text-primary" />
                    {tab === 'students' && classId ? 'Select the whole class' : 'Select all shown'}
                  </label>
                  <span className="text-gray-500">
                    {searching || (tab === 'staff' && staff === null) ? 'Loading…' : `${visibleList.length}${more ? '+' : ''} found`}
                  </span>
                </div>
                <div className="max-h-[26rem] overflow-y-auto">
                  {visibleList.map(p => (
                    <PersonRow
                      key={p.key} person={p} checked={selected.has(p.key)} active={activeKey === p.key}
                      onToggle={() => toggle(p)} onOpen={() => open(p)}
                    />
                  ))}
                  {visibleList.length === 0 && !searching && (
                    <p className="p-6 text-center text-sm text-gray-500">
                      {tab === 'students' && !q.trim() && !classId
                        ? 'Type a name or admission number, or choose a class.'
                        : tab === 'staff' && staff === null ? '' : 'No one matches.'}
                    </p>
                  )}
                  {more && <p className="p-3 text-center text-xs text-gray-500">More students match. Type more of the name to narrow the list.</p>}
                </div>
              </div>

              {selected.size > 0 && (
                <div className="flex items-center justify-between bg-primary/5 border border-primary/20 rounded-xl px-3 py-2 text-sm">
                  <span className="font-bold text-primary">{selected.size} selected</span>
                  <button type="button" onClick={() => setSelected(new Map())} className="text-xs font-bold text-gray-500 underline">Clear</button>
                </div>
              )}
            </div>

            {/* Right: preview and print */}
            <div className="space-y-3 lg:sticky lg:top-20">
              {Preview}
              <div className="sticky bottom-2 z-10 lg:static">{PrintPanel}</div>
            </div>
          </div>
        )}
      </div>

      {/* What the printer sees: only this is printed */}
      {sheet && (
        <div id="idc-print">
          {sheetPages.map((page, i) => (
            <div key={i} className={`idc-page ${page.type === 'pairs' ? 'idc-pairs' : 'idc-grid'}`}>
              {page.type === 'pairs' && page.people.map(p => (
                <div key={p.key} className="idc-pair">
                  <div className="idc-cut"><ScaledFace scale={PRINT_SCALE}><CardFront person={p} schoolSettings={cardSettings} /></ScaledFace></div>
                  <div className="idc-cut"><ScaledFace scale={PRINT_SCALE}><CardBack person={p} schoolSettings={cardSettings} /></ScaledFace></div>
                </div>
              ))}
              {page.type === 'fronts' && page.cells.map((p, n) => (
                <div key={n} className={p ? 'idc-cut' : 'idc-empty'}>
                  {p && <ScaledFace scale={PRINT_SCALE}><CardFront person={p} schoolSettings={cardSettings} /></ScaledFace>}
                </div>
              ))}
              {page.type === 'backs' && page.cells.map((p, n) => (
                <div key={n} className={p ? 'idc-cut' : 'idc-empty'}>
                  {p && <ScaledFace scale={PRINT_SCALE}><CardBack person={p} schoolSettings={cardSettings} /></ScaledFace>}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      <style>{`
        #idc-print { display: none; }
        @media print {
          @page { size: ${layout === 'side' ? 'A4 landscape' : 'A4 portrait'}; margin: 8mm; }
          body * { visibility: hidden; }
          .idc-screen { display: none !important; }
          #idc-print, #idc-print * { visibility: visible; }
          #idc-print { display: block; position: absolute; left: 0; top: 0; width: 100%; background: #fff; }
          .idc-page { break-after: page; page-break-after: always; margin: 0 auto; }
          .idc-page:last-child { break-after: auto; page-break-after: auto; }
          .idc-pairs { width: 100%; display: grid; grid-template-columns: repeat(2, max-content); gap: 5mm 8mm; justify-content: center; align-content: start; }
          .idc-pair { display: flex; gap: 3mm; break-inside: avoid; page-break-inside: avoid; }
          .idc-grid { width: 169.3mm; display: grid; grid-template-columns: repeat(3, 53.1mm); gap: 4mm 5mm; justify-content: center; align-content: start; }
          .idc-cut { outline: 0.25mm dashed #9ca3af; outline-offset: 0.6mm; width: 53.1mm; height: 85.6mm; }
          .idc-empty { width: 53.1mm; height: 85.6mm; }
          .idc-face { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .idc-face * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
    </div>
  );
};

export default IDCardGenerator;
