/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './*.html',
    './**/*.html',
    './api/**/*.js',
    '!./node_modules/**',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Hedvig Letters Sans"', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        serif: ['"Hedvig Letters Serif"', 'Georgia', 'Cambria', 'serif'],
      },
      colors: {
        canvas: '#FCFCF7',
        ink: '#1A2018',
        forest: '#25352F',
        deep: '#16312C',
        lime: { DEFAULT: '#D3F969', 50: '#F4FDDC' },
        sand: '#EFEFE9',
        muted: '#5E635B',
        line: 'rgba(26, 32, 24, 0.1)',
      },
      boxShadow: {
        micro: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
        card: '0 16px 36px 0 rgba(26, 32, 24, 0.08)',
        lift: '0 24px 64px 0 rgba(26, 32, 24, 0.14)',
      },
      borderRadius: {
        card: '22px',
      },
      letterSpacing: {
        display: '-0.02em',
      },
    },
  },
  plugins: [],
};
