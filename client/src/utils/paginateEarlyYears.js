// Early years progressive report: split the learning areas over as many A4 pages as they need,
// instead of shrinking everything onto one page (which made the text tiny and pushed the
// footer onto a blank sheet).
//
// Heights are in CSS px, measured on the real report at A4 width (794px). They are estimates,
// so the limits keep some spare room; the print step still shrinks a page slightly if one runs over.
export const EY_LIMITS = {
  PAGE: 1000,        // usable content height of one A4 sheet (the print fit limit is 1040)
  FIRST_HEADER: 279, // school header + student details box
  CONT_HEADER: 62,   // slim header on the following pages
  BANNER: 33,        // black "Milestone check" bar
  FOOTER: 160,       // attendance, signatures and verification block
  PAGE_NO: 16,       // "Page x of y" line
  GAP: 8,            // space between two rows of learning areas
  HEAD: 32,          // learning area title bar and padding
  HEAD_WRAPPED: 44,  // same, when the title needs two lines
  ROW: 26.5,         // one skill line
  WRAP_AT: 50,       // title length that starts to wrap in a half-width box
};

export const estimateDomainHeight = (domain, L = EY_LIMITS) => {
  const skills = (domain.skills || []).length;
  const head = (domain.name || '').length > L.WRAP_AT ? L.HEAD_WRAPPED : L.HEAD;
  return head + L.ROW * skills;
};

// Returns an array of pages; each page is an array of learning areas (shown two to a row).
export function paginateEarlyYearsDomains(domains, L = EY_LIMITS) {
  const list = Array.isArray(domains) ? domains : [];
  if (list.length === 0) return [[]];

  // two learning areas to a row; a row is as tall as its taller area
  const rows = [];
  for (let i = 0; i < list.length; i += 2) {
    const items = list.slice(i, i + 2);
    rows.push({ items, h: Math.max(...items.map(d => estimateDomainHeight(d, L))) });
  }
  const heightOf = rs => rs.reduce((n, r, i) => n + r.h + (i ? L.GAP : 0), 0);

  // everything on one page, footer included?
  if (heightOf(rows) <= L.PAGE - L.FIRST_HEADER - L.BANNER - L.FOOTER) return [list];

  const capFor = pageIndex => L.PAGE - (pageIndex === 0 ? L.FIRST_HEADER : L.CONT_HEADER) - L.BANNER - L.PAGE_NO;
  const pages = [[]];
  rows.forEach(row => {
    const cur = pages[pages.length - 1];
    const idx = pages.length - 1;
    if (cur.length && heightOf([...cur, row]) > capFor(idx)) pages.push([row]);
    else cur.push(row);
  });

  // the footer must fit under the last page's rows; if not, the last row moves to a page of its own with the footer
  const lastIdx = pages.length - 1;
  const last = pages[lastIdx];
  if (heightOf(last) > capFor(lastIdx) - L.FOOTER) {
    if (last.length > 1) pages[lastIdx] = last.slice(0, -1), pages.push([last[last.length - 1]]);
    else pages.push([]); // a single oversized row: footer alone on a closing page
  }
  return pages.map(rs => rs.flatMap(r => r.items));
}
