import { API_BASE_URL } from '../config';

// Contact details for the Hirzul Amani marketing pages. Set them when the site is built
// (VITE_CONTACT_EMAIL, VITE_CONTACT_PHONE, VITE_CONTACT_WHATSAPP, VITE_CONTACT_ADDRESS); a detail that is not set is simply not shown.
export const CONTACT = {
  email: (import.meta.env.VITE_CONTACT_EMAIL || '').trim(),
  phone: (import.meta.env.VITE_CONTACT_PHONE || '').trim(),
  whatsapp: (import.meta.env.VITE_CONTACT_WHATSAPP || '').replace(/\D/g, ''),
  address: (import.meta.env.VITE_CONTACT_ADDRESS || '').trim()
};

// Sends a quote request or a quick message. Resolves { ok: true } or { ok: false, error } with a message for the visitor.
export async function sendInquiry(payload) {
  try {
    const base = API_BASE_URL.endsWith('/') ? API_BASE_URL.slice(0, -1) : API_BASE_URL;
    const res = await fetch(`${base}/api/public-inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    let data = {};
    try { data = await res.json(); } catch (e) { /* no body */ }
    if (res.ok && data.success) return { ok: true };
    return { ok: false, error: data.error || 'We could not send your message. Please try again.' };
  } catch (e) {
    return { ok: false, error: 'No connection. Please check your internet and try again.' };
  }
}
