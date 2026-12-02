import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    container: {
      center: true,
      padding: "1rem",
      screens: {
        "2xl": "1280px",
      },
    },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        // MATCHPOIN Night Session Arena palette. Existing matchpoin-* tokens stay.
        court: "#060D1A",
        paper: "#0D172A",
        ink: {
          DEFAULT: "#F8FAFC",
          2: "#38BDF8",
        },
        ball: "#B8FF00",
        line: "rgba(255, 255, 255, 0.10)",
        win: "#10B981",
        warn: "#F59E0B",
        danger: "#F43F5E",
        // MATCHPOIN Brand Palette
        matchpoin: {
          navy: {
            DEFAULT: "#0B1F44",
            50: "#EEF3FD",
            100: "#D6E3FA",
            200: "#ACC7F6",
            300: "#7CA4EE",
            400: "#497EE4",
            500: "#245BD3",
            600: "#1A44A5",
            700: "#133177",
            800: "#0E2458",
            900: "#0B1F44",
            950: "#061025",
          },
          tennis: {
            DEFAULT: "#A6FF00",
            light: "#BFFF33",
            dark: "#84CC00",
            hover: "#95E600",
          },
          gray: {
            light: "#F4F5F7",
            slate: "#64748B",
            dark: "#1E293B",
          },
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "Inter", "system-ui", "sans-serif"],
        heading: ["var(--font-sans)", "Plus Jakarta Sans", "sans-serif"],
        display: ["var(--font-display)", "Barlow Condensed", "sans-serif"],
      },
      fontSize: {
        eyebrow: ["0.6875rem", { lineHeight: "1rem", letterSpacing: "0.08em" }],
      },
    },
  },
  plugins: [],
};

export default config;
