import withSerwistInit from "@serwist/next";

/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: true,
};

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
});

export default process.env.NODE_ENV === "production"
  ? withSerwist(nextConfig)
  : nextConfig;
