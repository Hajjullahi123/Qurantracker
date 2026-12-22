// Early years reports: shrink any sheet that is too tall for one A4 page.
// Sheets that already fit are stretched to full height. Returns a function
// that restores the on-screen styles after printing.
const SHEET_HEIGHT = 1043; // 276mm in CSS pixels (leaves room for the card padding)

// Restore function of the fit that is currently applied, or null.
let activeRestore = null;

export default function fitEarlyYearsSheets(root) {
  if (!root) return () => {};
  // Already fitted (for example by the Print button, and now again by the
  // browser's own beforeprint event). Fitting twice would save the fitted
  // styles as the originals, so the first caller keeps ownership.
  if (activeRestore) return () => {};

  const restore = [];
  root.querySelectorAll('.emerald-print-A4[data-early-years]').forEach(card => {
    const sheets = Array.from(card.querySelectorAll('[data-ey-sheet]'));
    const saved = [card, ...sheets].map(el => [el, el.getAttribute('style')]);
    restore.push(...saved);

    // Measure at the printed width (A4 with the 6mm print padding), so text
    // wraps the same way here as on paper, even on a narrow phone screen.
    card.style.boxSizing = 'border-box';
    card.style.width = '210mm';
    card.style.minWidth = '210mm';
    card.style.padding = '6mm';
    sheets.forEach(sheet => {
      sheet.style.minHeight = '0px';
      // Shrinking also widens the text area, so lines wrap less. Search for the
      // largest zoom that fits instead of calculating it from one measurement.
      const fits = zoom => {
        sheet.style.zoom = String(zoom);
        return sheet.offsetHeight * zoom <= SHEET_HEIGHT;
      };
      let zoom = 1;
      if (!fits(zoom)) {
        let low = 0.4, high = 1;
        for (let i = 0; i < 8; i++) {
          const mid = (low + high) / 2;
          if (fits(mid)) low = mid;
          else high = mid;
        }
        zoom = low;
      }
      sheet.style.zoom = String(zoom);
      sheet.style.minHeight = `${Math.floor(SHEET_HEIGHT / zoom)}px`;
    });
  });

  let done = false;
  const restoreAll = () => {
    if (done) return;
    done = true;
    restore.forEach(([el, style]) => {
      if (style === null) el.removeAttribute('style');
      else el.setAttribute('style', style);
    });
    if (activeRestore === restoreAll) activeRestore = null;
  };
  activeRestore = restoreAll;
  return restoreAll;
}

// Fit early years sheets whenever the browser prints, not only when the page's
// own Print button is used (Ctrl+P, the browser menu, print preview, a phone's
// share sheet). getRoot returns the element that holds the report cards.
// Returns a function that removes the listeners.
export function fitEarlyYearsOnBrowserPrint(getRoot) {
  const before = () => { fitEarlyYearsSheets(getRoot()); };
  const after = () => { if (activeRestore) activeRestore(); };
  window.addEventListener('beforeprint', before);
  window.addEventListener('afterprint', after);
  return () => {
    window.removeEventListener('beforeprint', before);
    window.removeEventListener('afterprint', after);
  };
}
