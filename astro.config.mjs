// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  trailingSlash: "always",
  site: "https://www.uixandy.com",
  integrations: [
    sitemap({
      filter: (page) => !/\/(style-guide|danke|agb|datenschutz)\//.test(page),
      serialize(item) {
        item.lastmod = new Date().toISOString();
        return item;
      },
    }),
  ],
});
