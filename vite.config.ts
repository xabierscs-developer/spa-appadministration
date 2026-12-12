import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const apiTarget = process.env.API_TARGET ?? "http://127.0.0.1:8090";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api/": {
        target: apiTarget,
        changeOrigin: false,
        // Si el upstream corta una respuesta (SSE) sin cerrarla limpiamente, el proxy de desarrollo dejaba abierta la
        // conexión del navegador y EventSource no detectaba la caída; así se comporta igual que nginx.
        configure: proxy => {
          proxy.on("proxyRes", (proxyRes, _req, res) => {
            proxyRes.on("aborted", () => res.destroy());
            proxyRes.on("error", () => res.destroy());
          });
        },
      },
    },
  },
  build: { target: "es2022", sourcemap: false },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["tests/unit/setup.ts"],
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    css: false,
  },
});
