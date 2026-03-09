import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    // Make Vite listen on all interfaces so your phone can reach it
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      // Forward all /api/* requests to the Express storage server
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
});
