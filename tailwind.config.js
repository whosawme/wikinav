/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  // Preflight would strip Wikipedia's article styling (lists, headings); the app ships its own base styles.
  corePlugins: { preflight: false },
  theme: { extend: {} },
  plugins: [],
};
