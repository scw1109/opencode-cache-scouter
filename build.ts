import solidPlugin from "@opentui/solid/bun-plugin"
import { rm } from "node:fs/promises"

await rm("dist", { recursive: true, force: true })
const result = await Bun.build({
  entrypoints: ["src/index.tsx"],
  outdir: "dist",
  target: "bun",
  format: "esm",
  plugins: [solidPlugin],
  // External: the host rewrites these to its own instances via @opentui/solid
  // runtime-plugin-support. Bundling a second copy yields JSX elements the host
  // cannot mount (slot renders blank), so these must stay external.
  external: ["@opentui/core", "@opentui/keymap", "@opentui/solid", "solid-js"],
})

if (!result.success) {
  for (const log of result.logs) {
    console.error(log)
  }
  process.exit(1)
}
