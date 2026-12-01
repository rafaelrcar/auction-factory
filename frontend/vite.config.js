import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base: './' faz o build funcionar em subpastas (GitHub Pages) e com `npx serve`
export default defineConfig({
  plugins: [react()],
  base: "./",
});
