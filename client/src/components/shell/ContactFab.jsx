import React, { useState, useEffect } from 'react';
import { FiMessageCircle, FiX, FiMail } from 'react-icons/fi';
import { FaWhatsapp } from 'react-icons/fa';

// Contact details shown on the sign-in page.
export const CONTACT = {
  whatsappDisplay: '0803 344 8567',
  whatsappUrl: 'https://wa.me/2348033448567?text=' + encodeURIComponent('Hello, I need help with Hirzul Amani.'),
  email: 'educatechportal12@gmail.com'
};

/** Floating, softly animated message button that opens a small contact panel. */
export default function ContactFab() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="fixed right-4 bottom-4 md:right-6 md:bottom-6 z-40 print:hidden">
      {open && (
        <div
          role="dialog"
          aria-label="Contact us"
          className="ha-pop absolute right-0 bottom-[68px] w-[290px] bg-white border border-lapis-200 border-t-[3px] border-t-gold-400 shadow-xl text-left"
        >
          <div className="bg-lapis-800 text-white px-4 py-3">
            <p className="m-0 max-w-none text-left font-heading text-lg leading-tight">Message us</p>
            <p className="m-0 max-w-none text-left text-xs text-lapis-200">We usually reply within the day.</p>
          </div>
          <div className="p-3 space-y-2">
            <a
              href={CONTACT.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 border border-lapis-100 px-3 py-2.5 hover:bg-lapis-50 transition-colors"
            >
              <span className="w-9 h-9 flex items-center justify-center bg-[#25D366] text-white"><FaWhatsapp className="w-5 h-5" /></span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-ink">WhatsApp</span>
                <span className="block text-xs text-slate-600">{CONTACT.whatsappDisplay}</span>
              </span>
            </a>
            <a
              href={`mailto:${CONTACT.email}?subject=${encodeURIComponent('Hirzul Amani enquiry')}`}
              className="flex items-center gap-3 border border-lapis-100 px-3 py-2.5 hover:bg-lapis-50 transition-colors"
            >
              <span className="w-9 h-9 flex items-center justify-center bg-lapis-700 text-white"><FiMail className="w-5 h-5" /></span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-ink">Email</span>
                <span className="block text-xs text-slate-600 break-all">{CONTACT.email}</span>
              </span>
            </a>
          </div>
          <p className="m-0 max-w-none text-left px-4 pb-3 text-[11px] uppercase tracking-[.16em] text-slate-500">
            Powered by <span className="font-bold text-lapis-700">EduTech</span>
          </p>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-label={open ? 'Close contact panel' : 'Open contact panel'}
        aria-expanded={open}
        className="relative w-14 h-14 flex items-center justify-center bg-lapis-700 text-white border-b-4 border-gold-400 shadow-lg hover:bg-lapis-800 transition-colors"
      >
        {!open && <span className="absolute inset-0 bg-lapis-600 opacity-40 animate-ping" aria-hidden="true" />}
        {!open && <span className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-gold-400 ring-2 ring-white" aria-hidden="true" />}
        <span className={`relative ${open ? '' : 'ha-wiggle'}`}>
          {open ? <FiX className="w-6 h-6" /> : <FiMessageCircle className="w-7 h-7" />}
        </span>
      </button>
    </div>
  );
}
