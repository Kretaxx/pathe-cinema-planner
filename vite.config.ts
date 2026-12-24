import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

function patheHeaders(accept: string) {
  return (proxy: { on: (event: string, listener: (...args: unknown[]) => void) => void }) => {
    proxy.on("proxyReq", (proxyReq: { setHeader: (name: string, value: string) => void }) => {
      proxyReq.setHeader(
        "User-Agent",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      );
      proxyReq.setHeader("Accept", accept);
      proxyReq.setHeader("Accept-Language", "en-NL,en;q=0.9,nl;q=0.8");
      proxyReq.setHeader("Referer", "https://www.pathe.nl/");
      proxyReq.setHeader("Origin", "https://www.pathe.nl");
    });
  };
}

const patheProxy = {
  "/pathe-api": {
    target: "https://www.pathe.nl",
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/pathe-api/, "/api"),
    configure: patheHeaders("application/json, text/plain, */*"),
  },
  "/pathe-web": {
    target: "https://www.pathe.nl",
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/pathe-web/, ""),
    configure: patheHeaders("text/html,application/xhtml+xml"),
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: patheProxy,
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    proxy: patheProxy,
  },
  test: {
    environment: "node",
  },
});
