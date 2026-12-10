import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MoneyLog",
    short_name: "MoneyLog",
    description: "個人複式簿記與自動化記帳 PWA",
    start_url: "/?source=pwa",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#F9F8F6",
    theme_color: "#141311",
    lang: "zh-TW",
    icons: [
      {
        src: "/icons/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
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
