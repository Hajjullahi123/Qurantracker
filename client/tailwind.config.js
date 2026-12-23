import colors from 'tailwindcss/colors';

// Hirzul Amani palette: lapis ink and gold on warm paper, square-cornered like a printed ledger.
const lapis = { 50: '#EEF2F9', 100: '#E5ECF7', 200: '#C9D6EB', 300: '#A3B6D6', 400: '#6F8BBB', 500: '#3F5F94', 600: '#1F3F70', 700: '#16305A', 800: '#0F2342', 900: '#0A182E', 950: '#070F1D' };
const steel = { 50: '#F0F5FC', 100: '#DDE8F8', 200: '#BCD2F0', 300: '#8FB1E3', 400: '#5F8ED2', 500: '#3F73BF', 600: '#2F5FB5', 700: '#264C93', 800: '#1E3B73', 900: '#172D58', 950: '#0F1F3D' };
const gold = { 50: '#FBF6E9', 100: '#F6EBCB', 200: '#EBD799', 300: '#DEBF69', 400: '#C9A24A', 500: '#B08A32', 600: '#8F6D22', 700: '#7A5A12', 800: '#5C430E', 900: '#3E2D09', 950: '#271C05' };

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    // Square corners everywhere: the ledger look. (full stays round for avatars and dots.)
    borderRadius: {
      none: '0', sm: '1px', DEFAULT: '2px', md: '2px', lg: '3px', xl: '4px', '2xl': '4px', '3xl': '6px', full: '9999px'
    },
    boxShadow: {
      sm: '0 1px 0 rgba(22,48,90,.06)', DEFAULT: '0 1px 2px rgba(22,48,90,.08)', md: '0 2px 6px rgba(22,48,90,.08)',
      lg: '0 4px 14px rgba(22,48,90,.10)', xl: '0 8px 24px rgba(22,48,90,.12)', '2xl': '0 12px 32px rgba(22,48,90,.16)',
      inner: 'inset 0 1px 2px rgba(22,48,90,.08)', none: 'none'
    },
    extend: {
      animation: {
        'spin-slow': 'spin 3s linear infinite',
      },
      colors: {
        // Brand colours come from CSS variables so each school's chosen colours apply on every page.
        // Defaults (set in index.css) are the original blue / slate blue / teal.
        primary: 'rgb(var(--brand-primary) / <alpha-value>)',
        secondary: 'rgb(var(--brand-secondary) / <alpha-value>)',
        accent: 'rgb(var(--brand-accent) / <alpha-value>)',
        emerald: lapis, teal: lapis, indigo: lapis, purple: lapis, violet: lapis,
        blue: steel, sky: steel, cyan: steel,
        lapis, gold,
        paper: '#F2F3F6', ink: '#1A2233',
        surface: '#F2F3F6',    // Warm off-white
        slate: {
          ...colors.slate,
          DEFAULT: '#0F172A',  // Dark Slate
        },
        muted: '#64748B',      // Gray
      },
      fontFamily: {
        heading: ['"Newsreader Variable"', '"Noto Naskh Arabic"', 'Georgia', 'serif'],
        sans: ['"Source Sans 3 Variable"', '"Noto Naskh Arabic"', 'system-ui', 'sans-serif'],
        quran: ['"Amiri Quran"', '"Noto Naskh Arabic"', 'serif'],
      }
    },
  },
  plugins: [
    require('@tailwindcss/typography'),
  ],
}
