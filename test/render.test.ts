import { describe, expect, test } from "bun:test"
import { renderSidebarContent } from "../src/render.js"
import { renderCacheDropRows } from "../src/cache-drop-render.js"
import type { CacheDropEpisode } from "../src/cache-drop.js"
import type { CacheSample } from "../src/metrics.js"

describe("cache scouter rendering", () => {
  test("given a warm multi-step action when rendering normally then the expanded contract contains the approved sections and indented detail rows", () => {
    const samples = [
      sample("step-a", "user-a", 1_450, 58, 41, 77_300, 0, "2026-07-08T05:37:00.000Z"),
      sample("step-b", "user-a", 2_150, 58, 41, 78_300, 0, "2026-07-08T05:37:00.000Z"),
    ]

    const text = renderSidebarContent(samples, new Date("2026-07-08T05:37:30.000Z"), { width: 48 })

    const lines = text.split("\n")
    const [header] = lines
    expect(header).toBe("Cache Scouter")
    expect(header).not.toMatch(/[▼▶]/)
    expect(header).not.toMatch(/\b(?:WARM|RISK|COLD|unknown)\b/)
    expect(lines).toHaveLength(12)
    expect(lines.slice(1, 5)).toEqual([
      "Current step · Jul 08, 05:37Z",
      "  context     80.5K",
      "  cached      78.3K",
      "  new         2.1K · write 0",
    ])
    expect(lines[5]).toBe("Step trend · last 30")
    expect(lines[6]).toMatch(/^[▁▂▃▄▅▆▇█·]+ {2}97%$/)
    expect(lines[7]).toBe("  lowest      97%")
    expect(lines.slice(8)).toEqual([
      "User action · Jul 08, 05:37Z",
      "  input 3.6K · output 116",
      "  cache read 155.6K · write 0",
      "  reasoning 82 · steps 2",
    ])
    expect(text).not.toContain("Last 5 Actions")
  })

  test("given expanded summary metrics when rendering then only the trend uses graph glyphs", () => {
    const text = renderSidebarContent(
      [sample("step-a", "user-a", 621, 0, 0, 26_100, 0, "2026-07-08T05:37:00.000Z")],
      new Date("2026-07-08T07:00:00.000Z"),
      { width: 48 },
    )
    const lines = text.split("\n")
    const currentStepRows = lines.slice(2, 5)

    expect(currentStepRows.every((line) => !line.includes("█"))).toBe(true)
    expect(lines[6]).toContain("█")
  })

  test("given more than thirty samples with an older lower cache percentage when rendering then the lowest row uses only the latest thirty", () => {
    const samples = [
      sample("out-of-window", "user-a", 100, 0, 0, 0, 0, "2026-07-08T00:00:00.000Z"),
      ...Array.from({ length: 29 }, (_, index) =>
        sample(`step-${index}`, "user-a", 28, 0, 0, 72, 0, `2026-07-08T0${(index % 9) + 1}:00:00.000Z`),
      ),
      sample("latest", "user-a", 0, 0, 0, 100, 0, "2026-07-08T10:00:00.000Z"),
    ]

    const lines = renderSidebarContent(samples, new Date("2026-07-08T10:01:00.000Z"), { width: 48 }).split("\n")

    expect(lines[6]).toMatch(/█ {2}100%$/)
    expect(lines[7]).toBe("  lowest      72%")
  })

  test("given missing cache telemetry among recent trend samples when rendering then the lowest row ignores missing points", () => {
    const samples = [
      sample("low", "user-a", 28, 0, 0, 72, 0, "2026-07-08T00:00:00.000Z"),
      sample("missing", "user-a", 10, 0, 0, undefined, undefined, "2026-07-08T00:01:00.000Z"),
      sample("latest", "user-a", 20, 0, 0, 80, 0, "2026-07-08T00:02:00.000Z"),
    ]

    const lines = renderSidebarContent(samples, new Date("2026-07-08T00:03:00.000Z"), { width: 48 }).split("\n")

    expect(lines[7]).toBe("  lowest      72%")
  })

  test("given a zero cache percentage among recent trend samples when rendering then the lowest row reports zero", () => {
    const samples = [
      sample("zero", "user-a", 100, 0, 0, 0, 0, "2026-07-08T00:00:00.000Z"),
      sample("mid", "user-a", 28, 0, 0, 72, 0, "2026-07-08T00:01:00.000Z"),
      sample("latest", "user-a", 0, 0, 0, 100, 0, "2026-07-08T00:02:00.000Z"),
    ]

    const lines = renderSidebarContent(samples, new Date("2026-07-08T00:03:00.000Z"), { width: 48 }).split("\n")

    expect(lines[7]).toBe("  lowest      0%")
  })

  test("given no valid cache telemetry in the latest thirty samples when rendering then the lowest row uses the missing marker", () => {
    const samples = [
      sample("out-of-window", "user-a", 28, 0, 0, 72, 0, "2026-07-08T00:00:00.000Z"),
      ...Array.from({ length: 30 }, (_, index) =>
        sample(
          `missing-${index}`,
          "user-a",
          10,
          0,
          0,
          undefined,
          undefined,
          `2026-07-08T0${(index % 9) + 1}:00:00.000Z`,
        ),
      ),
    ]

    const lines = renderSidebarContent(samples, new Date("2026-07-08T10:01:00.000Z"), { width: 48 }).split("\n")

    expect(lines[7]).toBe("  lowest      --")
  })

  test("given default and narrow widths when rendering then every row fits and both frames retain the newest trend glyph", () => {
    const samples = Array.from({ length: 30 }, (_, index) =>
      sample(`step-${index}`, "user-a", 10, 0, 0, index, 0, `2026-07-08T0${index % 9}:00:00.000Z`),
    )
    const normalFrame = renderSidebarContent(samples, new Date("2026-07-08T09:00:00.000Z"))
    const narrowFrame = renderSidebarContent(samples, new Date("2026-07-08T09:00:00.000Z"), { width: 20 })
    const normal = trendLine(normalFrame)
    const narrow = trendLine(narrowFrame)

    expect(normalFrame).toContain("Cache Scouter")
    expect(normalFrame).toContain("Current step")
    expect(normalFrame).toContain("Step trend · last 30")
    expect(normalFrame).toContain("User action")
    expect(normalFrame).not.toMatch(/[▼▶]/)
    expect(normalFrame.split("\n").every((line) => line.length <= 32)).toBe(true)
    expect(normal).toEndWith("74%")
    expect(normal).toMatch(/█ {2}74%$/)
    expect(narrowFrame).toContain("Cache Scouter")
    expect(narrowFrame).toContain("Current step")
    expect(narrowFrame).toContain("Step trend")
    expect(narrowFrame).toContain("User action")
    expect(narrowFrame).not.toMatch(/[▼▶]/)
    expect(narrowFrame.split("\n").every((line) => line.length <= 20)).toBe(true)
    expect(narrow).toMatch(/█ {2}74%$/)
    expect(narrow).toEndWith("74%")
    expect(normalFrame).toContain("  lowest      0%")
    expect(narrowFrame).toContain("  lowest      0%")
  })

  test("given a narrow render width when rendering then every expanded row fits and the trend keeps its rightmost sample", () => {
    const samples = Array.from({ length: 30 }, (_, index) =>
      sample(`step-${index}`, "user-a", 10, 0, 0, index, 0, `2026-07-08T0${index % 9}:00:00.000Z`),
    )
    const text = renderSidebarContent(samples, new Date("2026-07-08T09:00:00.000Z"), { width: 20 })

    expect(text.split("\n").every((line) => line.length <= 20)).toBe(true)
    expect(text).toContain("74%")
  })

  test("given the minimum explicit width when rendering then every expanded heading, empty state, and action row is fitted", () => {
    const text = renderSidebarContent(
      [sample("step-a", "user-a", 10, 20, 1, 90, 0, "2026-07-08T05:37:00.000Z")],
      new Date("2026-07-08T07:00:00.000Z"),
      { width: 12 },
    )

    expect(text.split("\n").every((line) => line.length <= 12)).toBe(true)

    const empty = renderSidebarContent([], new Date("2026-07-08T07:00:00.000Z"), { width: 12 })
    expect(empty.split("\n").every((line) => line.length <= 12)).toBe(true)
  })

  test("given an explicit width below twelve when rendering then every line honors it", () => {
    const text = renderSidebarContent(
      [sample("step-a", "user-a", 10, 20, 1, 90, 0, "2026-07-08T05:37:00.000Z")],
      new Date("2026-07-08T07:00:00.000Z"),
      { width: 8 },
    )

    expect(text.split("\n").every((line) => line.length <= 8)).toBe(true)
  })

  test("given no completed samples when rendering then section timestamps use the absent-value marker", () => {
    const text = renderSidebarContent([], new Date("2026-07-08T07:00:00.000Z"), { width: 48 })

    expect(text).toContain("Current step · --")
    expect(text).toContain("User action · --")
  })

  test("given partial action cache telemetry when rendering then known totals have a plus suffix", () => {
    const text = renderSidebarContent(
      [
        sample("step-a", "user-a", 10, 0, 0, 5, 1, "2026-07-08T05:37:00.000Z"),
        sample("step-b", "user-a", 10, 0, 0, undefined, undefined, "2026-07-08T05:38:00.000Z"),
      ],
      new Date("2026-07-08T07:00:00.000Z"),
      { width: 48 },
    )

    expect(text).toContain("  cache read 5+ · write 1+")
  })

  test("given missing cache telemetry when rendering then compact cache values use dots rather than invented zeroes", () => {
    const text = renderSidebarContent(
      [sample("step-a", "user-a", 40, 10, 5, undefined, undefined, "2026-07-08T06:11:00.000Z")],
      new Date("2026-07-08T07:00:00.000Z"),
      { width: 48 },
    )

    expect(text).toContain("  context     ·")
    expect(text).toContain("  cached      ·")
    expect(text).toContain("  new         40 · write ·")
    expect(text).toContain("  cache read · · write ·")
  })

  test("given missing or zero cache telemetry in ASCII mode when rendering then both use dots while zero retains its numeric value", () => {
    const missing = renderSidebarContent(
      [sample("missing", "user-a", 10, 0, 0, undefined, undefined, "2026-07-08T06:11:00.000Z")],
      new Date("2026-07-08T07:00:00.000Z"),
      { width: 48, glyphSet: "ascii" },
    )
    const zero = renderSidebarContent(
      [sample("zero", "user-a", 10, 0, 0, 0, 0, "2026-07-08T06:11:00.000Z")],
      new Date("2026-07-08T07:00:00.000Z"),
      { width: 48, glyphSet: "ascii" },
    )

    expect(missing).toContain("  cached      .")
    expect(missing).toContain("  new         10 · write .")
    expect(missing).toContain("  cache read . · write .")
    expect(zero).toContain("  cached      0")
    expect(zero).toContain("  new         10 · write 0")
  })

  test("given an attributed cache-drop episode when rendering normal, narrow, ASCII, and Unicode frames then every new row fits", () => {
    const episode: CacheDropEpisode = {
      stepID: "step-drop",
      actionID: "user-drop",
      baselinePercent: 90,
      cachePercent: 40,
      dropPercentagePoints: 50,
      promptPreview: "Rebuild the cache boundary.",
      guidance: "New direction? Consider a focused session.",
    }
    const fullRows = renderCacheDropRows(episode, { width: 64 })

    expect(fullRows).toContain("  linked      user prompt")
    expect(fullRows).toContain("  hint        New direction? Consider a focused session.")

    for (const glyphSet of ["unicode", "ascii"] as const) {
      for (const width of [48, 19]) {
        const rows = renderCacheDropRows(episode, { width, glyphSet })

        expect(rows).toContain("Cache drop")
        if (width === 48) {
          expect(rows).toContain("  change      90% -> 40% (-50pp)")
          expect(rows).toContain("  linked      user prompt")
          expect(rows.join(" ").replace(/\s+/g, " ")).toContain("Rebuild the cache boundary.")
        }
        expect(rows.every((row: string) => row.length <= width)).toBe(true)
      }
    }
  })
})

function sample(
  stepID: string,
  actionID: string,
  input: number,
  output: number,
  reasoning: number,
  read: number | undefined,
  write: number | undefined,
  completedAt: string,
): CacheSample {
  const cache = read === undefined || write === undefined ? undefined : { read, write }
  return { sessionID: "session-1", stepID, actionID, completedAt, tokens: { input, output, reasoning, cache } }
}

function trendLine(text: string): string {
  const line = text.split("\n").find((candidate) => candidate.endsWith("74%"))
  if (line === undefined) throw new Error("trend line was not rendered")
  return line
}
