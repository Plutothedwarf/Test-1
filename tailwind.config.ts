import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#fdf2f2",
          100: "#fbe3e3",
          500: "#b7202e",
          600: "#9e1b27",
          700: "#7f1520",
        },
      },
    },
  },
  plugins: [],
};
export default config;
