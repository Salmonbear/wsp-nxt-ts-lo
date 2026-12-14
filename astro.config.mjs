// @ts-check
import { defineConfig } from "astro/config";

// Purely static: every page is prerendered to dist/ and served by
// Cloudflare Workers static assets (see wrangler.jsonc). No adapter, no server code.
export default defineConfig({
  site: "https://www.weddingspeechpro.io",
  output: "static",
  trailingSlash: "never",
  build: { format: "file" },
});
