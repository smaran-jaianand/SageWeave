import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Paper Blueprint Design System
        paper: 'rgb(var(--paper-rgb) / <alpha-value>)',
        'paper-bright': 'rgb(var(--paper-bright-rgb) / <alpha-value>)',
        'paper-dim': 'rgb(var(--paper-dim-rgb) / <alpha-value>)',
        'paper-muted': 'rgb(var(--paper-muted-rgb) / <alpha-value>)',
        ink: 'rgb(var(--ink-rgb) / <alpha-value>)',
        'ink-dim': 'rgb(var(--ink-dim-rgb) / <alpha-value>)',
        'ink-muted': 'rgb(var(--ink-muted-rgb) / <alpha-value>)',
        outline: 'rgb(var(--outline-rgb) / <alpha-value>)',
        'signal-soft': 'rgb(var(--signal-soft-rgb) / <alpha-value>)',
        accent: {
          yellow: 'rgb(var(--yellow-rgb) / <alpha-value>)',
          'yellow-dim': 'rgb(var(--yellow-dim-rgb) / <alpha-value>)',
          red: 'rgb(var(--red-rgb) / <alpha-value>)',
          blue: 'rgb(var(--blue-rgb) / <alpha-value>)',
          bronze: 'rgb(var(--bronze-rgb) / <alpha-value>)',
          signal: 'rgb(var(--signal-rgb) / <alpha-value>)',
        },
        surface: {
          DEFAULT: 'rgb(var(--paper-bright-rgb) / <alpha-value>)',
          variant: 'rgb(var(--paper-dim-rgb) / <alpha-value>)',
          container: 'rgb(var(--paper-muted-rgb) / <alpha-value>)',
        },
      },
      fontFamily: {
        heading: 'var(--font-heading)',
        body: 'var(--font-body)',
        mono: 'var(--font-mono)',
      },
      fontSize: {
        display: ['48px', { lineHeight: '1.15', letterSpacing: '-0.025em' }],
        'headline-xl': ['36px', { lineHeight: '1.2', letterSpacing: '-0.025em' }],
        'headline-lg': ['32px', { lineHeight: '1.2', letterSpacing: '-0.025em' }],
        'headline-md': ['28px', { lineHeight: '1.25', letterSpacing: '-0.025em' }],
        'headline-sm': ['24px', { lineHeight: '1.3' }],
        'mono-data': ['13px', { lineHeight: '1.4' }],
      },
      borderRadius: {
        none: '0px',
        DEFAULT: '4px',
        sm: '3px',
        md: '6px',
        lg: '8px',
        xl: '10px',
        full: '9999px',
      },
      boxShadow: {
        hard: 'var(--shadow-raised)',
        'hard-sm': 'var(--shadow-subtle)',
        'hard-yellow': '0 0 0 1px var(--color-yellow), var(--shadow-subtle)',
        'hard-red': '0 0 0 1px var(--color-red), var(--shadow-subtle)',
        'hard-blue': '0 0 0 1px var(--color-blue), var(--shadow-subtle)',
        none: 'none',
      },
      spacing: {
        sidebar: 'var(--sidebar-width)',
        topbar: 'var(--topbar-height)',
      },
    },
  },
  plugins: [],
} satisfies Config
