import { describe, expect, test } from "bun:test"
import { renderCacheDropRows } from "../src/cache-drop-render.js"
import type { CacheDropEpisode } from "../src/cache-drop.js"

describe("cache-drop terminal width", () => {
  test("given a CJK prompt with an astral character at a narrow width when rendering then rows fit terminal cells without splitting a surrogate", () => {
    const width = 17
    const episode: CacheDropEpisode = {
      stepID: "step-drop",
      actionID: "user-drop",
      baselinePercent: 90,
      cachePercent: 40,
      dropPercentagePoints: 50,
      promptPreview: "缓存😀重建",
      guidance: "New direction? Consider a focused session.",
    }

    const rows = renderCacheDropRows(episode, { width })

    expect(rows.every((row) => terminalDisplayWidth(row) <= width)).toBe(true)
    expect(rows.every((row) => !hasUnpairedSurrogate(row))).toBe(true)
  })
})

function terminalDisplayWidth(value: string): number {
  let width = 0
  for (const symbol of value) {
    const point = symbol.codePointAt(0)
    if (point === undefined) throw new Error("missing code point")
    width += isWideCodePoint(point) ? 2 : 1
  }
  return width
}

function isWideCodePoint(point: number): boolean {
  return (
    (point >= 0x1100 && point <= 0x115f) ||
    (point >= 0x2e80 && point <= 0xa4cf) ||
    (point >= 0xac00 && point <= 0xd7a3) ||
    (point >= 0xf900 && point <= 0xfaff) ||
    (point >= 0xfe10 && point <= 0xfe19) ||
    (point >= 0xff01 && point <= 0xff60) ||
    (point >= 0xffe0 && point <= 0xffe6) ||
    (point >= 0x1f300 && point <= 0x1faff)
  )
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1)
      if (next < 0xdc00 || next > 0xdfff) return true
      index += 1
      continue
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true
  }
  return false
}
