import { describe, expect, test } from "bun:test"
import packageJson from "../package.json" with { type: "json" }

describe("package metadata", () => {
  test("given the package manifest when preparing it for publication then it exposes the public plugin contract", () => {
    expect("private" in packageJson).toBe(false)
    expect(packageJson.name).toBe("cache-scouter-opencode-plugin")
    expect(packageJson.version).toBe("0.1.0")
    expect(packageJson.type).toBe("module")
    expect("main" in packageJson).toBe(false)
    expect(packageJson.exports).toEqual({
      ".": "./dist/index.js",
      "./tui": "./dist/index.js",
    })
    expect(packageJson.description).toBe(
      "OpenCode TUI plugin that displays prompt-cache telemetry for the current session.",
    )
    expect(packageJson.license).toBe("MIT")
    expect(packageJson.repository).toEqual({
      type: "git",
      url: "git+https://github.com/scw1109/opencode-cache-scouter.git",
    })
    expect(packageJson.homepage).toBe("https://github.com/scw1109/opencode-cache-scouter#readme")
    expect(packageJson.bugs).toEqual({
      url: "https://github.com/scw1109/opencode-cache-scouter/issues",
    })
    expect(packageJson.keywords).toEqual(["opencode", "plugin", "tui", "cache", "telemetry", "bun"])
    expect(packageJson.files).toEqual(["dist", "README.md", "LICENSE"])
    expect(packageJson.packageManager).toBe("bun@1.3.14")
    expect(packageJson.engines).toEqual({ bun: ">=1.3.14" })
    expect(packageJson.publishConfig).toEqual({ access: "public" })
    expect(packageJson.overrides).toEqual({ "@babel/core": "7.29.6" })
    expect(packageJson.scripts.format).toBe("biome format --write")
    expect(packageJson.scripts["format:check"]).toBe("biome format")
    expect(packageJson.peerDependencies).toEqual({
      "@opentui/solid": "0.2.16",
      "solid-js": "1.9.12",
    })
    expect(packageJson.devDependencies?.["@opentui/solid"]).toBe("0.2.16")
    expect(packageJson.devDependencies?.["solid-js"]).toBe("1.9.12")
    expect(packageJson.devDependencies?.["@biomejs/biome"]).toBe("2.5.3")
  })
})
