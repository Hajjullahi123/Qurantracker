// Keeps the daily sheet usable with a poor connection:
//  - drafts: what a teacher has typed is kept on the device until it is saved;
//  - cache: the last class list and sheet are kept so the page still opens offline;
//  - outbox: a sheet that could not be sent is kept and sent when the connection returns.
// Everything is stored under the signed-in user's id and removed once sent. No passwords or tokens are stored.
const P = 'ha:';
const MAX_OUTBOX = 20;

const read = (key, fallback) => { try { const v = localStorage.getItem(P + key); return v ? JSON.parse(v) : fallback; } catch { return fallback; } };
const write = (key, val) => { try { localStorage.setItem(P + key, JSON.stringify(val)); return true; } catch { return false; } };
const drop = key => { try { localStorage.removeItem(P + key); } catch { /* ignore */ } };

export const isNetworkError = e => e instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false);

// kind: 'sheet' (daily Hifz sheet) or 'attendance'.
export const draftKey = (userId, classId, date, kind = 'sheet') => `draft:${userId}:${kind}:${classId}:${date}`;
export const saveDraft = (userId, classId, date, rows, kind = 'sheet') => write(draftKey(userId, classId, date, kind), { rows, at: Date.now() });
export const loadDraft = (userId, classId, date, kind = 'sheet') => read(draftKey(userId, classId, date, kind), null);
export const clearDraft = (userId, classId, date, kind = 'sheet') => drop(draftKey(userId, classId, date, kind));

export const cacheSet = (userId, name, value) => write(`cache:${userId}:${name}`, value);
export const cacheGet = (userId, name) => read(`cache:${userId}:${name}`, null);

const outKey = userId => `outbox:${userId}`;
export const outboxList = userId => read(outKey(userId), []);
// Where each kind of waiting item is sent. Only these addresses are ever used, whatever is stored.
const ENDPOINTS = { sheet: '/api/quran-tracker/records/sheet', attendance: '/api/quran-tracker/attendance/sheet' };
const kindOf = i => (i.kind === 'attendance' ? 'attendance' : 'sheet');
const same = (a, b) => kindOf(a) === kindOf(b) && a.classId === b.classId && a.date === b.date;

// A newer sheet of the same kind for the same class and day replaces the older one.
export const outboxAdd = (userId, item) => {
  const rest = outboxList(userId).filter(i => !same(i, item));
  rest.push({ ...item, kind: kindOf(item), at: Date.now() });
  return write(outKey(userId), rest.slice(-MAX_OUTBOX));
};

// Sends every waiting sheet. Returns { sent, rejected, left }.
// Network problems and server errors keep the sheet for later; a refusal (bad data, no access) drops it.
export async function flushOutbox(userId, post) {
  let items = outboxList(userId);
  let sent = 0, rejected = 0;
  for (const item of [...items]) {
    let res;
    try { res = await post(ENDPOINTS[kindOf(item)], { classId: item.classId, date: item.date, rows: item.rows }); } catch { break; }
    if (res.ok) { sent++; items = items.filter(i => !same(i, item)); }
    else if ([400, 403, 404, 422].includes(res.status)) { rejected++; items = items.filter(i => !same(i, item)); }
    else break;
    write(outKey(userId), items);
  }
  write(outKey(userId), items);
  return { sent, rejected, left: items.length };
}
