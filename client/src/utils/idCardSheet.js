// Builds the printable A4 sheet of QR ID cards.
//
// Everything that comes from the database (names, class, school, admission numbers) is escaped before it is put
// into the page, and no data is ever placed inside a script. The QR codes are drawn by the caller as inline SVG,
// so the sheet needs no download from the internet and is complete the moment it is written.

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * @param {object} options
 * @param {string} options.schoolName
 * @param {{name: string, className: string, admNo: string}[]} options.cards
 * @param {(value: string) => string} options.renderQr returns the SVG markup of a QR code for the value
 * @returns {string} complete HTML document
 */
export function buildQrCardSheet({ schoolName, cards, renderQr }) {
  const school = escapeHtml(schoolName);
  const cardHtml = cards.map(c => `
  <div class="card">
    <div class="school">${school}</div>
    <div class="qr">${renderQr(String(c.admNo ?? ''))}</div>
    <div class="divider"></div>
    <div class="name">${escapeHtml(c.name)}</div>
    <div class="class">${escapeHtml(c.className)}</div>
    <div class="adm">${escapeHtml(c.admNo)}</div>
  </div>`).join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<title>QR ID Cards - ${school}</title>
<style>
  @page { size: A4; margin: 10mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Segoe UI', Arial, sans-serif; }
  body { background: #fff; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; padding: 4mm; }
  .card { border: 1.5px solid #6366f1; border-radius: 8px; padding: 5mm 4mm; display: flex; flex-direction: column; align-items: center; gap: 2.5mm; page-break-inside: avoid; break-inside: avoid; background: linear-gradient(135deg,#f0f0ff 0%,#fff 100%); }
  .school { font-size: 7pt; font-weight: 700; color: #6366f1; text-align: center; text-transform: uppercase; letter-spacing: 0.5px; }
  .qr { width: 24mm; height: 24mm; display: flex; align-items: center; justify-content: center; background: #fff; }
  .qr svg { width: 100%; height: 100%; display: block; }
  .name { font-size: 8.5pt; font-weight: 800; color: #1e1b4b; text-align: center; line-height: 1.2; overflow-wrap: anywhere; }
  .class { font-size: 7pt; color: #4f46e5; font-weight: 600; text-align: center; }
  .adm { font-size: 6.5pt; color: #6b7280; font-family: monospace; letter-spacing: 0.5px; text-align: center; overflow-wrap: anywhere; }
  .divider { width: 80%; height: 0.5px; background: #e0e7ff; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style></head><body>
<div class="grid">${cardHtml}
</div>
<script>window.onload = function () { setTimeout(function () { window.print(); }, 300); };</script>
</body></html>`;
}
