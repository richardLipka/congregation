import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // GitHub Pages serves the game from /<repo>/; a deploy workflow can set PAGES_BASE.
  base: process.env.PAGES_BASE ?? "/",
  plugins: [react()],
  server: { port: 5175, strictPort: true },
  build: { target: "es2022", sourcemap: true, chunkSizeWarningLimit: 1500 },
});
