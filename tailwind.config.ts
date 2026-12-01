import type { Config } from 'tailwindcss';

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['Orbitron', 'Vazirmatn', 'sans-serif'],
        sans: ['Vazirmatn', 'Space Grotesk', 'system-ui', 'sans-serif'],
        latin: ['Space Grotesk', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      colors: {
        cyber: {
          space: '#030712',
          cyan: '#22d3ee',
          violet: '#a855f7',
          magenta: '#ec4899',
        },
      },
      boxShadow: {
        'neon-cyan': '0 0 24px -6px rgba(34, 211, 238, 0.45)',
        'neon-violet': '0 0 24px -6px rgba(168, 85, 247, 0.45)',
      },
    },
  },
  plugins: [],
} satisfies Config;
