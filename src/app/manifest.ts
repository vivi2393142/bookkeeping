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
  };
}
