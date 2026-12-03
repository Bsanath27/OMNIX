import containerQueries from '@tailwindcss/container-queries';

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#CC4200',
          hover: '#B53A00',
          active: '#9E3300',
          muted: '#FFF1E8',
          glow: '#FF5C00',
        },
        surface: {
          DEFAULT: 'rgb(var(--omnix-surface) / <alpha-value>)',
          subtle: 'rgb(var(--omnix-surface-subtle) / <alpha-value>)',
          canvas: 'rgb(var(--omnix-canvas) / <alpha-value>)',
          light: '#FFFFFF',
          'light-subtle': '#F4F1EC',
          dark: '#1C1B19',
          'dark-subtle': '#201F1C',
        },
        border: {
          DEFAULT: 'rgb(var(--omnix-border) / <alpha-value>)',
          strong: 'rgb(var(--omnix-border-strong) / <alpha-value>)',
          light: '#E8E2D8',
          'light-strong': '#D6CEC2',
          dark: '#2B2926',
          'dark-strong': '#3A3733',
        },
        content: {
          DEFAULT: 'rgb(var(--omnix-content) / <alpha-value>)',
          muted: 'rgb(var(--omnix-content-muted) / <alpha-value>)',
          subtle: 'rgb(var(--omnix-content-subtle) / <alpha-value>)',
          light: '#1C1B19',
          'light-muted': '#5C5852',
          'light-subtle': '#757068',
          dark: '#F5F2EC',
          'dark-muted': '#A39E93',
          'dark-subtle': '#8A8479',
        },
      },
      fontSize: {
        body: ['14px', { lineHeight: '20px' }],
        'body-sm': ['13px', { lineHeight: '18px' }],
        caption: ['12px', { lineHeight: '16px' }],
      },
      borderRadius: {
        card: '0.75rem',
      },
      boxShadow: {
        subtle: '0 1px 2px 0 rgba(28, 27, 25, 0.05)',
        card: '0 2px 8px -2px rgba(28, 27, 25, 0.08), 0 1px 3px -1px rgba(28, 27, 25, 0.05)',
        brand: '0 4px 14px -2px rgba(217, 72, 0, 0.25)',
      },
      transitionTimingFunction: {
        'out-expo': 'var(--ease-out-expo)',
        spring: 'var(--ease-spring)',
      },
    },
  },
  plugins: [containerQueries],
}
