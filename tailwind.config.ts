import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        latte: '#F1E9DB',
        canvasLight: '#FAF8F5',
        textDark: '#1C0F0A',
        espresso: '#1C0F0A',
        beanCore: '#120A07',
        textLight: '#FAF8F5',
        caramel: '#C67C4E',
        roast: '#3D2516'
      },
      fontFamily: {
        heading: ['Outfit', 'system-ui', 'sans-serif'],
        body: ['Inter', 'system-ui', 'sans-serif']
      },
      boxShadow: {
        glass: '0 8px 30px rgb(0 0 0 / 0.04)',
        roast: '0 20px 50px -12px rgb(28 15 10 / 0.25)'
      },
      borderRadius: {
        '4xl': '2rem'
      }
    }
  },
  plugins: []
};

export default config;
