import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MoneyLog",
    short_name: "MoneyLog",
    description: "個人複式簿記與自動化記帳 PWA",
    start_url: "/?source=pwa",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#f5f4f2",
    theme_color: "#121214",
    lang: "zh-TW",
    icons: [
      {
        src: "/icons/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    ],
    shortcuts: [
      {
        name: "快速記帳",
        short_name: "記一筆",
        description: "立即開啟快速記帳",
        url: "/quick?source=shortcut",
      },
      {
        name: "待審核箱",
        short_name: "待審核",
        description: "查看推播轉入之待審核交易",
        url: "/review",
      },
    ],
  };
}
