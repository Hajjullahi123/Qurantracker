// Mushaf data: the Uthmani text of the Qur'an (Hafs) split into the 604 pages of the Madinah mushaf.
// The data file is loaded on demand so it never slows the rest of the app. See data/QURAN-TEXT-LICENSE.md.
export const TOTAL_PAGES = 604;
let cache = null;

const upperBound = (arr, x) => { let lo = 0, hi = arr.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] <= x) lo = mid + 1; else hi = mid; } return lo; };

export const loadMushaf = () => {
  if (!cache) {
    cache = import('../data/quran-uthmani.json').then(mod => {
      const d = mod.default;
      const off = [0];
      for (const surah of d.s) off.push(off[off.length - 1] + surah.length);
      return { s: d.s, p: d.p, j: d.j, off, total: off[off.length - 1] };
    }).catch(err => { cache = null; throw err; });
  }
  return cache;
};

export const clampPage = n => { const v = parseInt(n, 10); return Number.isInteger(v) ? Math.min(TOTAL_PAGES, Math.max(1, v)) : 1; };

// Page that holds surah:ayah, or 1 when the reference is not valid.
export const pageOfAyah = (m, surah, ayah = 1) => {
  const s = parseInt(surah, 10), a = parseInt(ayah, 10) || 1;
  if (!Number.isInteger(s) || s < 1 || s > 114 || a < 1 || a > m.s[s - 1].length) return 1;
  return upperBound(m.p, m.off[s - 1] + a - 1);
};

export const juzOfPage = (m, page) => upperBound(m.j, m.p[page - 1]);
export const firstPageOfJuz = (m, juz) => upperBound(m.p, m.j[juz - 1]);

// What one page shows: blocks per surah, each with its ayahs. `opens` is true when the surah begins on this page.
export const pageContent = (m, page) => {
  const start = m.p[page - 1];
  const end = page < TOTAL_PAGES ? m.p[page] : m.total;
  const blocks = [];
  let si = upperBound(m.off, start) - 1;
  for (let g = start; g < end; g++) {
    while (g >= m.off[si + 1]) si++;
    const n = g - m.off[si] + 1;
    let block = blocks[blocks.length - 1];
    if (!block || block.surah !== si + 1) { block = { surah: si + 1, opens: n === 1, ayahs: [] }; blocks.push(block); }
    block.ayahs.push({ n, text: m.s[si][n - 1] });
  }
  return { page, juz: juzOfPage(m, page), blocks };
};

export const toArabicDigits = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
