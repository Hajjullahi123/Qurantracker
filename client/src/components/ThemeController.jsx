import { useEffect } from 'react';
import useSchoolSettings from '../hooks/useSchoolSettings';

const ThemeController = () => {
  const { settings, loading } = useSchoolSettings();

  useEffect(() => {
    if (!loading && settings) {
      const root = document.documentElement;

      const hexToRgb = (hex) => {
        // Handle if already in RGB format (legacy data)
        if (/^[\d\s,]+$/.test(hex)) {
          // Convert comma-separated to space-separated
          return hex.replace(/,/g, '').replace(/\s+/g, ' ').trim();
        }

        // Convert HEX to RGB
        const shorthandRegex = /^#?([a-f\d])([a-f\d])([a-f\d])$/i;
        hex = hex.replace(shorthandRegex, (m, r, g, b) => r + r + g + g + b + b);

        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result
          ? `${parseInt(result[1], 16)} ${parseInt(result[2], 16)} ${parseInt(result[3], 16)}`
          : null;
      };

      const applyColor = (varName, value) => {
        if (!value) return;
        const rgbChannels = hexToRgb(value);
        if (rgbChannels) {
          root.style.setProperty(varName, rgbChannels);
        }
      };

      // Keep the primary colour readable as text on white (WCAG AA, contrast 4.5:1).
      // A very light school colour is darkened a little instead of becoming unreadable.
      const luminance = ([r, g, b]) => {
        const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const readableOnWhite = (channels) => {
        if (!channels) return null;
        let rgb = channels.split(' ').map(Number);
        if (rgb.length !== 3 || rgb.some(Number.isNaN)) return channels;
        for (let i = 0; i < 25 && 1.05 / (luminance(rgb) + 0.05) < 4.5; i++) {
          rgb = rgb.map(v => Math.max(0, Math.round(v * 0.9)));
        }
        return rgb.join(' ');
      };
      const applyBrand = (varName, value, guard) => {
        if (!value) return;
        let channels = hexToRgb(value);
        if (!channels) return;
        if (guard) channels = readableOnWhite(channels);
        root.style.setProperty(varName, channels);
      };

      // Apply colors to CSS variables (--color-* kept for pages that use them directly)
      applyColor('--color-primary', settings.primaryColor);
      applyColor('--color-secondary', settings.secondaryColor);
      applyColor('--color-accent', settings.accentColor);
      // --brand-* feed the Tailwind classes (bg-primary, text-primary ...) on every page
      applyBrand('--brand-primary', settings.primaryColor, true);
      applyBrand('--brand-secondary', settings.secondaryColor, false);
      applyBrand('--brand-accent', settings.accentColor, false);
    }
  }, [settings?.primaryColor, settings?.secondaryColor, settings?.accentColor, loading]);

  return null;
};

export default ThemeController;
