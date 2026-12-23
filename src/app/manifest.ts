import type { MetadataRoute } from "next";

const manifest = (): MetadataRoute.Manifest => ({
  name: "Card collection",
  short_name: "Cards",
  start_url: "/collection",
  display: "standalone",
  background_color: "#17151a",
  theme_color: "#17151a",
  icons: [{ src: "/favicon.ico", sizes: "any" }],
});
export default manifest;
