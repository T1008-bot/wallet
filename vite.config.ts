import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// base "./" : l'app fonctionne depuis n'importe quel sous-dossier (GitHub Pages, Vercel, Netlify…)
export default defineConfig({
  base: "./",
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      manifest: {
        name: "Wallet — mes dépenses",
        short_name: "Wallet",
        description: "Gestion de dépenses intelligente : photo + vocal, catégorisation automatique, planification.",
        lang: "fr",
        theme_color: "#f6f5f1",
        background_color: "#f6f5f1",
        display: "standalone",
        start_url: ".",
        icons: [
          { src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
        ],
        share_target: {
          action: "./?share=1",
          method: "GET",
          params: { title: "title", text: "text" },
        },
      },
      workbox: { globPatterns: ["**/*.{js,css,html,svg,png}"] },
    }),
  ],
});
