import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,
  transpilePackages: ["@block-editor/auth", "@block-editor/authz", "@block-editor/db", "@block-editor/storage"],
  // render-pdf (react-dom/server + Puppeteer) never enters the module graph:
  // routes load its bundled Node entry at runtime (src/lib/renderPdf.ts).
  serverExternalPackages: ["puppeteer"],
};

export default nextConfig;
