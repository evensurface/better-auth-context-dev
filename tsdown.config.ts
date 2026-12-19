import { defineConfig } from "tsdown";

export default defineConfig({
  clean: true,
  dts: true,
  entry: ["src/index.ts", "src/server.ts"],
  format: ["esm"],
  outExtensions: () => ({
    js: ".js",
    dts: ".d.ts",
  }),
  sourcemap: true,
});
