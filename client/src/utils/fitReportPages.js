// Progressive report pages are printed as fixed A4 sheets that cut off anything
// taller than the sheet. This shrinks the content of any page that is too tall so
// that nothing is cut off. Pages that already fit are left at full size.
// Returns a function that restores the on-screen styles after printing.
const LIMIT = 1040; // printable height in CSS px: 297mm page minus 8mm padding top and bottom, with a small margin

// Restore function of the fit that is currently applied, or null.
let activeRestore = null;

export function fitReportPages(root) {
  if (!root) return () => {};
  if (activeRestore) return () => {}; // already fitted; the first caller restores

  const saved = [];
  root.querySelectorAll('.report-card-page').forEach(card => {
    const inner = card.querySelector('.print-safe-content');
    if (!inner) return;
    saved.push([card, card.getAttribute('style')], [inner, inner.getAttribute('style')]);

    // Let the page grow to its natural height so it can be measured.
    card.style.height = 'auto';
    card.style.minHeight = '0px';
    const natural = inner.offsetHeight;
    card.setAttribute('style', saved[saved.length - 2][1] ?? '');

    if (natural <= LIMIT) return;

    // Zooming also widens the text area, so lines wrap less. Correct the zoom
    // a few times until the measured height really fits.
    let zoom = LIMIT / natural;
    for (let i = 0; i < 5; i++) {
      inner.style.zoom = String(zoom);
      const actual = inner.getBoundingClientRect().height;
      if (actual <= LIMIT) break;
      zoom = Math.max(0.4, zoom * (LIMIT / actual) * 0.99);
    }
  });

  let done = false;
  const restoreAll = () => {
    if (done) return;
    done = true;
    saved.forEach(([el, style]) => {
      if (style === null) el.removeAttribute('style');
      else el.setAttribute('style', style);
    });
    if (activeRestore === restoreAll) activeRestore = null;
  };
  activeRestore = restoreAll;
  return restoreAll;
}

// Same fit when the browser prints the page itself (Ctrl+P, print preview).
export function fitReportPagesOnBrowserPrint(getRoot) {
  const before = () => { fitReportPages(getRoot()); };
  const after = () => { if (activeRestore) activeRestore(); };
  window.addEventListener('beforeprint', before);
  window.addEventListener('afterprint', after);
  return () => {
    window.removeEventListener('beforeprint', before);
    window.removeEventListener('afterprint', after);
  };
}
