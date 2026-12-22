// Product identity for the server. Everything that names the product or its web address comes from here,
// so a different deployment only changes environment variables.
const clean = v => String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');

const NAME = process.env.PRODUCT_NAME || 'Hirzul Amani';
const PLATFORM_DOMAIN = clean(process.env.PLATFORM_DOMAIN) || 'hirzulamani.com';

module.exports = {
  NAME,
  PLATFORM_DOMAIN,
  PLATFORM_URL: `https://${PLATFORM_DOMAIN}`,
  // Licence keys carry this prefix so they are visibly not keys of any other product.
  LICENSE_PREFIX: 'HA',
  // Placeholder addresses for accounts that have no email. The ".invalid" top level can never receive mail.
  PLACEHOLDER_EMAIL_DOMAIN: 'hirzulamani.invalid',
  // This product is Qur'an-only for every school. Set PRODUCT_MODE=full only to run the complete school system.
  QURAN_ONLY: String(process.env.PRODUCT_MODE || 'quran').toLowerCase() !== 'full'
};
