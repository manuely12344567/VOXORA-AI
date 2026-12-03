import { defineConfig } from "vite";

// Config minimale Tauri 2 + Vite (scaffold Phase 2).
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
