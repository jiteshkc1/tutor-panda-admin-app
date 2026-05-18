module.exports = {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        panda: {
          cream: "#fff8ef",
          ink: "#1f2937",
          orange: "#f97316",
          teal: "#0f766e",
          sand: "#f7e5d0",
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"Hind"', '"Noto Sans Devanagari"', "sans-serif"],
      },
      boxShadow: {
        card: "0 22px 50px rgba(194, 65, 12, 0.10)",
      },
    },
  },
  plugins: [],
};
