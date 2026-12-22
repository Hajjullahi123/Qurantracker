/**
 * Print parent login slips.
 *
 * Builds a self-contained HTML document and prints it from a hidden iframe,
 * so the app's own page (sidebar, tables, modal overlay) never ends up on paper
 * and no pop-up window is needed.
 *
 * Two layouts:
 *   - 'single' : one large card at the top of an A4 page
 *   - 'sheet'  : 8 slips per A4 page (2 columns x 4 rows) with dashed cut lines
 *
 * slip = {
 *   parentName: string,
 *   wards: string[],            // student names (may be empty)
 *   username: string,
 *   password: string,           // shown as-is
 *   isNewAccount: boolean       // false => "use your existing password"
 * }
 */

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const safeColor = (c) => (/^#[0-9a-fA-F]{3,8}$/.test(c || '') ? c : '#0f766e');

export const resolveLogoUrl = (logoUrl, apiBase) => {
  if (!logoUrl) return '';
  if (/^(https?:|data:)/i.test(logoUrl)) return logoUrl;
  const base = (apiBase || window.location.origin).replace(/\/$/, '');
  return `${base}${logoUrl.startsWith('/') ? logoUrl : '/' + logoUrl}`;
};

export const buildLoginUrl = (schoolSlug) => {
  const origin = window.location.origin;
  return schoolSlug ? `${origin}/${schoolSlug}/login` : `${origin}/login`;
};

/** Short address to type by hand: the host only, e.g. "example.com". */
export const buildShortLoginHost = () => window.location.host.replace(/^www\./, '');

/** QR code (inline SVG string) for the full school login link. Loaded lazily. */
export const makeQrSvg = async (url, size = 160) => {
  try {
    const [{ createElement }, { renderToStaticMarkup }, { QRCodeSVG }] = await Promise.all([
      import('react'),
      import('react-dom/server'),
      import('qrcode.react')
    ]);
    return renderToStaticMarkup(
      createElement(QRCodeSVG, { value: url, size, level: 'M', marginSize: 0, bgColor: '#ffffff', fgColor: '#000000' })
    );
  } catch (e) {
    console.error('QR generation failed:', e);
    return '';
  }
};

/** QR code as a PNG data URL (for PDFs). Returns '' if anything fails. */
export const makeQrPng = async (url, px = 400) => {
  try {
    const svg = await makeQrSvg(url, px);
    if (!svg) return '';
    const withNs = svg.includes('xmlns') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    const img = new Image();
    const loaded = new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(withNs);
    await loaded;
    const canvas = document.createElement('canvas');
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, px, px);
    const pad = Math.round(px * 0.08); // white quiet zone so scanners can find the code
    ctx.drawImage(img, pad, pad, px - pad * 2, px - pad * 2);
    return canvas.toDataURL('image/png');
  } catch (e) {
    console.error('QR PNG failed:', e);
    return '';
  }
};

/**
 * Plain-text install instructions, for copy/WhatsApp messages and PDFs.
 * Points users to the green "Install App" button beside the username box on
 * the login page. On Android Chrome it opens the install prompt; on iPhone it
 * opens a short guide (Share, then Add to Home Screen).
 */
export const pwaInstallLines = {
  android: 'Android (Chrome): open the link, tap the green "Install App" button beside the username box, then tap Install.',
  iphone: 'iPhone (Safari): open the link, tap "Install App" and follow the steps shown (Share, then Add to Home Screen).',
  after: 'After that, open the school icon on your home screen to log in.'
};

export const pwaInstallMessage = (host) =>
  `Install the app on your phone (free, no app store)\n1. ${pwaInstallLines.android}\n2. ${pwaInstallLines.iphone}\n3. ${pwaInstallLines.after}\nWebsite: ${host}`;

const slipHtml = (slip, school, link, compact) => {
  const wards = (slip.wards || []).filter(Boolean);
  const passwordText = slip.isNewAccount ? slip.password : 'Your existing password';
  const note = slip.isNewAccount
    ? 'You will be asked to change this password after your first login.'
    : 'Your ward is now linked to your existing parent account.';

  return `
  <div class="slip ${compact ? 'compact' : 'full'}">
    <div class="head">
      ${school.logo ? `<img class="logo" src="${esc(school.logo)}" alt="" />` : ''}
      <div class="head-text">
        <div class="school">${esc(school.name)}</div>
        <div class="title">Parent Portal Login</div>
      </div>
    </div>
    <table class="rows">
      <tr><td class="k">Parent</td><td class="v">${esc(slip.parentName)}</td></tr>
      ${wards.length ? `<tr><td class="k">${wards.length > 1 ? 'Wards' : 'Ward'}</td><td class="v">${wards.map(esc).join(', ')}</td></tr>` : ''}
      <tr><td class="k">Username</td><td class="v mono">${esc(slip.username)}</td></tr>
      <tr><td class="k">Password</td><td class="v mono">${esc(passwordText)}</td></tr>
    </table>
    <div class="how">
      <div class="how-flex">
        <div class="how-text">
          <div class="how-title">How to log in</div>
          <div>1. Open <b>${esc(link.short)}</b>${link.qrSvg ? ' or scan the QR code' : ''}</div>
          <div>2. Enter the username and password above.</div>
          <div>3. ${esc(note)}</div>
        </div>
        ${link.qrSvg ? `<div class="qr">${link.qrSvg}<div class="qr-cap">Scan to open</div></div>` : ''}
      </div>
    </div>
    <div class="install">
      <div class="how-title">Install the app on your phone</div>
      <div><b>Android (Chrome):</b> open the link, tap the green <b>Install App</b> button beside the username box, then tap <b>Install</b>.</div>
      <div><b>iPhone (Safari):</b> open the link, tap <b>Install App</b> and follow the steps shown (<b>Share</b>, then <b>Add to Home Screen</b>).</div>
      ${compact ? '' : '<div>Then open the school icon on your home screen to log in.</div>'}
    </div>
    ${school.phone ? `<div class="foot">Need help? Contact the school office: ${esc(school.phone)}</div>` : ''}
  </div>`;
};

const buildDocument = ({ school, link, slips, layout }) => {
  const color = safeColor(school.color);
  const compact = layout === 'sheet';
  const body = compact
    ? `<div class="grid">${slips.map((s) => slipHtml(s, school, link, true)).join('')}</div>`
    : slips.map((s) => `<div class="page">${slipHtml(s, school, link, false)}</div>`).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>Parent login slips</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #111827;
    font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .page { page-break-after: always; }
  .page:last-child { page-break-after: auto; }
  .slip { border: 1.5px solid ${color}; border-radius: 8px; overflow: hidden; background: #fff; display: flex; flex-direction: column; }
  .foot { margin-top: auto; }
  .head { display: flex; align-items: center; gap: 10px; background: ${color}12; border-bottom: 1.5px solid ${color}; }
  .logo { object-fit: contain; flex: none; }
  .head-text { min-width: 0; }
  .school { font-weight: 700; color: #111827; }
  .title { color: ${color}; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; }
  .rows { width: 100%; border-collapse: collapse; }
  .rows td { vertical-align: top; }
  .k { color: #6b7280; width: 26%; }
  .v { font-weight: 600; word-break: break-word; }
  .mono { font-family: "Courier New", monospace; font-weight: 700; }
  .how { background: #f9fafb; border-top: 1px dashed #d1d5db; }
  .how-title { font-weight: 700; color: ${color}; margin-bottom: 2px; }
  .how-flex { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .how-text { min-width: 0; }
  .qr { flex: none; text-align: center; color: #374151; }
  .qr svg { display: block; margin: 0 auto; }
  .install { background: ${color}0d; border-top: 1px dashed #d1d5db; }
  .foot { color: #6b7280; border-top: 1px dashed #d1d5db; }

  .full { width: 150mm; margin: 0 auto; }
  .full .head { padding: 14px 18px; }
  .full .logo { width: 56px; height: 56px; }
  .full .school { font-size: 18px; }
  .full .title { font-size: 13px; margin-top: 2px; }
  .full .rows { margin: 14px 18px; width: calc(100% - 36px); font-size: 14px; }
  .full .rows td { padding: 6px 0; }
  .full .mono { font-size: 16px; }
  .full .how { padding: 12px 18px; font-size: 12.5px; line-height: 1.6; }
  .full .qr svg { width: 30mm; height: 30mm; }
  .full .qr-cap { font-size: 10px; margin-top: 3px; }
  .full .install { padding: 10px 18px; font-size: 12px; line-height: 1.55; }
  .full .foot { padding: 8px 18px; font-size: 11px; }

  .grid { display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: 66mm; gap: 0; }
  .grid .slip { border: 1px dashed #6b7280; border-radius: 0; height: 66mm; margin: 0; page-break-inside: avoid; break-inside: avoid; position: relative; }
  .grid .head { padding: 5px 8px; gap: 6px; border-bottom-width: 1px; }
  .grid .logo { width: 26px; height: 26px; }
  .grid .school { font-size: 10.5px; line-height: 1.15; }
  .grid .title { font-size: 8px; }
  .grid .rows { margin: 4px 8px; width: calc(100% - 16px); font-size: 9.5px; }
  .grid .rows td { padding: 1px 0; }
  .grid .mono { font-size: 10.5px; }
  .grid .how { padding: 3px 8px; font-size: 8px; line-height: 1.3; }
  .grid .how-title { font-size: 8.5px; }
  .grid .qr svg { width: 16mm; height: 16mm; }
  .grid .qr-cap { font-size: 6.5px; margin-top: 1px; }
  .grid .install { padding: 2px 8px; font-size: 7.4px; line-height: 1.25; }
  .grid .foot { padding: 3px 8px; font-size: 7.5px; }
</style></head><body>${body}</body></html>`;
};

/**
 * @param {object} opts
 * @param {{schoolName?:string, logoUrl?:string, primaryColor?:string, schoolPhone?:string, schoolSlug?:string}} opts.settings
 * @param {string} [opts.apiBase]
 * @param {Array} opts.slips
 * @param {'single'|'sheet'} [opts.layout]
 * @returns {Promise<void>} resolves once the print dialog has been requested
 */
export const printParentSlips = async ({ settings = {}, apiBase, slips, layout = 'single' }) => {
  const qrSvg = slips && slips.length ? await makeQrSvg(buildLoginUrl(settings.schoolSlug)) : '';
  return new Promise((resolve, reject) => {
    if (!slips || slips.length === 0) {
      reject(new Error('Nothing to print'));
      return;
    }

    const school = {
      name: settings.schoolName || 'School',
      logo: resolveLogoUrl(settings.logoUrl, apiBase),
      color: settings.primaryColor,
      phone: settings.schoolPhone || ''
    };
    const html = buildDocument({ school, link: { short: buildShortLoginHost(), qrSvg }, slips, layout });

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
    document.body.appendChild(iframe);

    const cleanup = () => setTimeout(() => iframe.remove(), 1000);

    iframe.onload = () => {
      const win = iframe.contentWindow;
      const doc = iframe.contentDocument;
      const imgs = Array.from(doc.images || []);
      const ready = Promise.all(
        imgs.map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = r; img.onerror = r; })))
      );
      // Never wait more than 3s for a slow logo.
      Promise.race([ready, new Promise((r) => setTimeout(r, 3000))]).then(() => {
        try {
          win.focus();
          win.print();
          resolve();
        } catch (e) {
          reject(e);
        } finally {
          cleanup();
        }
      });
    };

    iframe.srcdoc = html;
  });
};

/**
 * Turn the server's bulk-create results into one slip per parent.
 * Several students can share one parent username in a single run: those are merged
 * into one slip with all wards. A parent counts as "new" if any of their rows was created.
 * Rows that failed, or parents who only had existing accounts, are returned separately.
 */
export const groupBulkResultsToSlips = (results = []) => {
  const byUser = new Map();
  let failed = 0;
  for (const r of results) {
    if (r.status === 'failed' || !r.parentUsername) {
      if (r.status === 'failed') failed++;
      continue;
    }
    const g = byUser.get(r.parentUsername) || { username: r.parentUsername, parentName: r.parentName || '', wards: [], created: false, password: '' };
    g.wards.push(r.studentName);
    if (r.status === 'created') {
      g.created = true;
      g.password = r.password;
    }
    byUser.set(r.parentUsername, g);
  }
  const slips = [];
  let existingOnly = 0;
  for (const g of byUser.values()) {
    if (!g.created) {
      existingOnly++;
      continue;
    }
    slips.push({
      parentName: g.parentName || 'Parent / Guardian',
      wards: g.wards,
      username: g.username,
      password: g.password,
      isNewAccount: true
    });
  }
  return { slips, existingOnly, failed };
};
