import type { CacheSample } from "./metrics.js"
import { safeCacheRatio } from "./arithmetic.js"

export type CacheTrendPoint = { readonly kind: "value"; readonly value: number } | { readonly kind: "missing" }

export type TrendGlyphSet = "unicode" | "ascii"
export type TrendGlyph = string

const MAX_TREND_SAMPLES = 30
const UNICODE_LEVELS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"] as const
const ASCII_LEVELS = [".", ":", "-", "=", "+", "*", "#"] as const

export function createTrendPoints(samples: readonly CacheSample[]): readonly CacheTrendPoint[] {
  return samples.slice(-MAX_TREND_SAMPLES).map((sample) => {
    const cache = sample.tokens.cache
    if (cache === undefined) return { kind: "missing" }

    const value = safeCacheRatio(sample.tokens.input, cache.read)
    return value === undefined ? { kind: "missing" } : { kind: "value", value }
  })
}

export function scaleTrendPoints(
  points: readonly CacheTrendPoint[],
  glyphSet: TrendGlyphSet = "unicode",
): readonly TrendGlyph[] {
  const levels = glyphSet === "unicode" ? UNICODE_LEVELS : ASCII_LEVELS
  const values = points.flatMap((point) =>
    point.kind === "value" && Number.isFinite(point.value) ? [Math.max(0, point.value)] : [],
  )
  const maximum = values.reduce((highest, value) => Math.max(highest, value), 0)

  return points.map((point) => {
    if (point.kind === "missing" || !Number.isFinite(point.value)) return glyphSet === "unicode" ? "·" : "."
    const ratio = maximum === 0 ? 0 : Math.max(0, point.value) / maximum
    const index = Math.min(levels.length - 1, Math.floor(ratio * (levels.length - 1)))
    return levels[index] ?? levels[0] ?? (glyphSet === "unicode" ? "·" : ".")
  })
}
