import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";
export default defineConfig({
  plugins: [
    solid(),
    {
      name: "scooby-version",
      apply: "build",
      // Hash the rendered shell (including fingerprinted JS and CSS) and worker.
      // Identical builds from different checkouts must advertise the same version.
      transformIndexHtml: {
        order: "post",
        handler(html) {
          const content = createHash("sha256")
            .update(html)
            .update(readFileSync("public/service-worker.js"))
            .digest("hex")
            .slice(0, 10);
          return [
            {
              tag: "meta",
              attrs: { name: "scooby-version", content },
              injectTo: "head",
            },
          ];
        },
      },
    },
  ],
});
