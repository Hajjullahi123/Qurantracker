// Product identity for the app. A different deployment changes these through VITE_* build variables.
const clean = v => String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');

export const BRAND = {
  name: import.meta.env.VITE_PRODUCT_NAME || 'Hirzul Amani',
  tagline: "Qur'an memorisation, revision and recitation, tracked",
  platformDomain: clean(import.meta.env.VITE_PLATFORM_DOMAIN) || 'hirzulamani.com'
};
// Contact details shown on the privacy and account-deletion pages. They come from build variables, never from the code.
BRAND.supportEmail = String(import.meta.env.VITE_SUPPORT_EMAIL || '').trim();
BRAND.supportPhone = String(import.meta.env.VITE_SUPPORT_PHONE || '').trim();
BRAND.supportAddress = String(import.meta.env.VITE_SUPPORT_ADDRESS || '').trim();
BRAND.platformUrl = `https://${BRAND.platformDomain}`;
BRAND.platformHosts = [BRAND.platformDomain, `www.${BRAND.platformDomain}`];
