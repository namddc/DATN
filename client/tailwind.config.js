/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        xuan: '#FBF9F5',
        lacquer: '#14161F',
        ink: '#14161F',
        muted: '#64748B',
        seal: { DEFAULT: '#D1342F', dark: '#B02521', soft: '#FEF2F2' },
        gold: { DEFAULT: '#C88A2E', soft: '#FFFBEB' },
        celadon: { DEFAULT: '#0D9488', soft: '#F0FDFA' }
      },
      fontFamily: {
        sans: ['"Be Vietnam Pro"', '"Noto Sans SC"', 'sans-serif'],
        serif: ['"Be Vietnam Pro"', '"Noto Sans SC"', 'sans-serif'],
        mono: ['"Be Vietnam Pro"', '"Noto Sans SC"', 'sans-serif'],
        han: ['"Be Vietnam Pro"', '"Noto Sans SC"', 'sans-serif'],
        serifhan: ['"Be Vietnam Pro"', '"Noto Sans SC"', 'sans-serif'],
        pinyin: ['"Be Vietnam Pro"', '"Noto Sans SC"', 'sans-serif']
      }
    }
  },
  plugins: []
};
