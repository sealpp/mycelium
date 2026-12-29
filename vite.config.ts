import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { codexApiMiddleware } from "./server/codex-http";

function codexApiPlugin(): Plugin {
  return {
    name: "mycelium-codex-api",
    configureServer(server) {
      server.middlewares.use(codexApiMiddleware());
    },
  };
}

export default defineConfig({
  plugins: [react(), codexApiPlugin()],
  server: {
    port: 4173,
    strictPort: true,
    watch: {
      ignored: ["**/refs/**", "**/me_mycelium/**", "**/artifacts/**"],
    },
  },
});
