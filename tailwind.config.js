/** @type {import('tailwindcss').Config} */
export default {
  content: ['./client/index.html', './client/src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#E9F1F6',
        surface: '#F8FBFD',
        ink: '#0A1B2A',
        'ink-soft': '#31495C',
        muted: '#526A7D',
        line: '#C4D5E1',
        accent: '#1D55F5',
        'accent-deep': '#1239C4',
        cyan: '#0A9FC0',
        moss: '#0A7258',
        sun: '#7CD4F2'
      },
      fontFamily: {
        display: ['"Space Grotesk Variable"', 'system-ui', 'sans-serif'],
        sans: ['"Space Grotesk Variable"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', 'ui-monospace', 'SFMono-Regular', 'monospace']
      },
      boxShadow: {
        hard: '4px 4px 0 0 #0A1B2A',
        'hard-sm': '2px 2px 0 0 #0A1B2A',
        'hard-lg': '7px 7px 0 0 #0A1B2A',
        'hard-accent': '4px 4px 0 0 #1D55F5'
      }
    }
  },
  plugins: []
};
