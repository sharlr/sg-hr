import type { Config } from 'tailwindcss';
export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: '#142B4A', 50: '#EEF2F7', 100: '#D9E1EC', 200: '#B3C2D8', 600: '#1E3A61', 700: '#142B4A', 800: '#0F2139', 900: '#0A1628' },
        pale: '#EAF0F5',
        teal: { DEFAULT: '#21866C', 50: '#E8F5F1', 100: '#C8E8DE', 600: '#21866C', 700: '#1A6B57' },
        amber: { 50: '#FFF8E6', 100: '#FDECC0', 500: '#D69E2E', 600: '#B7791F', 700: '#8D5D17' },
        crit: { 50: '#FDF0F0', 100: '#F8D7D7', 600: '#B83A3A', 700: '#962E2E' },
      },
      fontFamily: { sans: ['"Segoe UI"', 'Inter', 'system-ui', 'Tahoma', 'Arial', 'sans-serif'] },
      boxShadow: { card: '0 1px 2px rgba(20,43,74,.06), 0 1px 3px rgba(20,43,74,.08)' },
    },
  },
  plugins: [],
} satisfies Config;
