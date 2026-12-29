/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/client/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f3fbf6',
          100: '#e3f6eb',
          200: '#c5ebd6',
          300: '#98dab7',
          400: '#6cc597',
          500: '#4cb37e',
          600: '#399a69',
          700: '#277750',
          800: '#1f5e40',
          900: '#184b33',
        },
      },
      fontFamily: {
        sans: [
          '"Nunito"',
          '"LXGW WenKai Screen"',
          '"YouYuan"',
          '"幼圆"',
          '"Hiragino Maru Gothic ProN"',
          '"SF Pro Rounded"',
          '"PingFang SC"',
          '"HarmonyOS Sans SC"',
          '"Microsoft YaHei"',
          'sans-serif',
        ],
      },
    },
  },
  plugins: [],
};
