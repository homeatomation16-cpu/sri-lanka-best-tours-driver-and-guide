/** @type {import('tailwindcss').Config} */
const config = {
  content: [
    "./src/**/*.{js,ts,jsx,tsx}",
    "./app/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "hsl(var(--background) / <alpha-value>)",
        card: "hsl(var(--card) / <alpha-value>)",
        surface: "hsl(var(--surface) / <alpha-value>)",
        border: "hsl(var(--border) / <alpha-value>)",
        foreground: "hsl(var(--foreground) / <alpha-value>)",
        muted: "hsl(var(--muted) / <alpha-value>)",
        brand: "hsl(var(--brand) / <alpha-value>)",
        "brand-soft": "hsl(var(--brand-soft) / <alpha-value>)",
        primary: "hsl(var(--primary) / <alpha-value>)",
        gold: "hsl(var(--gold) / <alpha-value>)",
      },
      fontFamily: {
        body: ["var(--font-poppins)"],
        heading: ["var(--font-playfair)"],
        sinhala: ["var(--font-sinhala)"],
      },
    },
  },
  // Tailwind v4 handles the utilities used by the site natively; the old
  // v3 scrollbar plugin is incompatible with the v4 PostCSS pipeline.
  plugins: [],
};

export default config;
