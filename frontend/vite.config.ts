import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// AegisFlow SPA. In backend-mediated mode, `/api` proxies to the Spring Boot
// backend (cn-quickstart) on :8080; the app otherwise runs fully on mock data.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": { target: "http://localhost:8080", changeOrigin: true },
    },
  },
});
