/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        twiggy: {
          orange: "#FC8019",
          dark: "#E06600",
          soft: "#FFF3E8",
          ink: "#02060C",
          muted: "#686B78",
          green: "#1BA672",
          bg: "#F8F8FA",
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', "Inter", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 2px 12px rgba(2, 6, 12, 0.06)",
        nav: "0 4px 20px rgba(2, 6, 12, 0.05)",
        float: "0 12px 32px rgba(252, 128, 25, 0.25)",
      },
    },
  },
  plugins: [],
};
