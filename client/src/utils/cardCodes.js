// Security codes for card QR codes. The server makes them (see server/utils/scanCode.js); this file asks for them,
// in batches, and remembers the answers so a page full of cards makes one request.
import { api } from '../api';

const cache = new Map();   // number -> code to put in the QR
let waiting = new Map();   // number -> [resolve, ...]
let timer = null;

async function flush() {
  const batch = waiting;
  waiting = new Map();
  timer = null;
  const ids = [...batch.keys()];
  let codes = {};
  try {
    const response = await api.post('/api/attendance/card-codes', { ids });
    if (response.ok) codes = (await response.json()).codes || {};
  } catch { /* handled below: the plain number is used */ }
  ids.forEach(id => {
    const code = codes[id] || null;
    if (code) cache.set(id, code);
    batch.get(id).forEach(resolve => resolve(code));
  });
}

// Resolves to the code for the QR, or null if the server could not give one
export function getCardCode(id) {
  const key = String(id || '').trim();
  if (!key) return Promise.resolve(null);
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  return new Promise(resolve => {
    if (!waiting.has(key)) waiting.set(key, []);
    waiting.get(key).push(resolve);
    if (!timer) timer = setTimeout(flush, 40);
  });
}

// Many numbers at once (printing a class): { number: code }. A number without a code is left out.
export async function getCardCodes(ids) {
  const unique = [...new Set(ids.map(i => String(i || '').trim()).filter(Boolean))];
  const result = {};
  const missing = unique.filter(id => !cache.has(id));
  for (let i = 0; i < missing.length; i += 1000) {
    const part = missing.slice(i, i + 1000);
    try {
      const response = await api.post('/api/attendance/card-codes', { ids: part });
      if (response.ok) {
        const codes = (await response.json()).codes || {};
        Object.entries(codes).forEach(([id, code]) => cache.set(id, code));
      }
    } catch { /* those numbers get no code */ }
  }
  unique.forEach(id => { if (cache.has(id)) result[id] = cache.get(id); });
  return result;
}
