import colors from 'tailwindcss/colors';

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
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
        surface: '#F8FAFC',    // Off-white
        slate: {
          ...colors.slate,
          DEFAULT: '#0F172A',  // Dark Slate
        },
        muted: '#64748B',      // Gray
      },
      fontFamily: {
        heading: ['Poppins', 'sans-serif'],
        sans: ['Inter', 'sans-serif'],
      }
    },
  },
  plugins: [
    require('@tailwindcss/typography'),
  ],
}
