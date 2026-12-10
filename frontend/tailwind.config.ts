import type { Config } from 'tailwindcss';

export default {
  darkMode: "class",
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "rgb(var(--color-canvas) / <alpha-value>)",
        surface: "rgb(var(--color-surface) / <alpha-value>)",
        line: {
          DEFAULT: "rgb(var(--color-line) / <alpha-value>)",
          dark: "rgb(var(--color-line-dark) / <alpha-value>)",
          subtle: "rgb(var(--color-line-subtle) / <alpha-value>)",
        },
        ink: {
          DEFAULT: "rgb(var(--color-ink) / <alpha-value>)",
          muted: "rgb(var(--color-ink-muted) / <alpha-value>)",
          subtle: "rgb(var(--color-ink-subtle) / <alpha-value>)",
          faint: "rgb(var(--color-ink-faint) / <alpha-value>)",
        },
        brand: {
          DEFAULT: "#13784F",
          hover: "#0F6B47",
          tint: "#E8F5EE",
          dark: "#18181B",
        },
        peach: {
          DEFAULT: "#FDDCC7",
          text: "#7C2D12",
        },
        lav: {
          DEFAULT: "#E7E9FB",
          text: "#1E3A8A",
        },
        mint: {
          DEFAULT: "#C9F5DC",
          text: "#065F46",
        },
        fivestar: {
          red: '#DC2626',
          darkRed: '#991B1B',
          yellow: '#FBBF24',
          navy: '#1E293B',
          slate: '#0F172A'
        }
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["'JetBrains Mono'", "ui-monospace", "SFMono-Regular", "Menlo", "Monaco", "Consolas", "monospace"],
      },
      borderRadius: {
        xl: "14px",
        "2xl": "18px",
        "3xl": "24px",
      },
      boxShadow: {
        card: "0 1px 3px 0 rgba(0, 0, 0, 0.03), 0 1px 2px -1px rgba(0, 0, 0, 0.03)",
        subtle: "0 4px 20px -2px rgba(0, 0, 0, 0.04)",
      },
    },
  },
  plugins: [],
} satisfies Config;