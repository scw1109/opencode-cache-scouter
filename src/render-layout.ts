import { createTrendPoints, scaleTrendPoints, type TrendGlyphSet } from "./trend.js"
import type { CacheSample, CacheStatus } from "./metrics.js"

export type CacheScouterRenderOptions = {
  readonly width?: number
  readonly glyphSet?: TrendGlyphSet
}

export type RenderSnapshot = {
  readonly status: CacheStatus
  readonly context: string | undefined
  readonly cached: number | undefined
  readonly input: number | undefined
  readonly write: number | undefined
  readonly percentage: string | undefined
  readonly timestamp: string | undefined
  readonly action:
    | {
        readonly input: string
        readonly output: string
        readonly cacheRead: string | undefined
        readonly cacheWrite: string | undefined
        readonly readTelemetry: "complete" | "partial" | "missing"
        readonly writeTelemetry: "complete" | "partial" | "missing"
        readonly reasoning: string
        readonly steps: string
        readonly timestamp: string
      }
    | undefined
}

const DEFAULT_WIDTH = 32
const CURRENT_LABEL_WIDTH = 12

export function renderCacheScouter(
  snapshot: RenderSnapshot,
  samples: readonly CacheSample[],
  options: CacheScouterRenderOptions = {},
): string {
  const width = Math.max(1, options.width ?? DEFAULT_WIDTH)
  const glyphSet = options.glyphSet ?? "unicode"
  return renderExpanded(snapshot, samples, width, glyphSet)
}

function renderExpanded(
  snapshot: RenderSnapshot,
  samples: readonly CacheSample[],
  width: number,
  glyphSet: TrendGlyphSet,
): string {
  const missing = glyphSet === "unicode" ? "·" : "."
  const context = snapshot.context ?? missing
  const cached = formatCurrentMetric(snapshot.cached, missing)
  const input = formatCurrentMetric(snapshot.input, missing)
  const write = formatCurrentMetric(snapshot.write, missing)
  const lines = [
    fitLine("Cache Scouter", width),
    fitLine(`Current step · ${snapshot.timestamp ?? "--"}`, width),
    currentRow("context", context, width),
    currentRow("cached", cached, width),
    fitLine(`  ${"new".padEnd(CURRENT_LABEL_WIDTH, " ")}${input} · write ${write}`, width),
    fitLine(width >= "Step trend · last 30".length ? "Step trend · last 30" : "Step trend", width),
    ...renderTrendLines(samples, snapshot.percentage ?? "--", width, glyphSet),
    fitLine(`User action · ${snapshot.action?.timestamp ?? "--"}`, width),
    ...renderAction(snapshot, width, glyphSet),
  ]
  return lines.join("\n")
}

function renderAction(snapshot: RenderSnapshot, width: number, glyphSet: TrendGlyphSet): readonly string[] {
  const action = snapshot.action
  const childWidth = Math.max(1, width - 2)
  if (action === undefined) return [fitLine(`  ${fitLine("No completed samples yet.", childWidth)}`, width)]

  const cacheRead = formatActionCache(action.cacheRead, action.readTelemetry, glyphSet)
  const cacheWrite = formatActionCache(action.cacheWrite, action.writeTelemetry, glyphSet)
  return [
    fitLine(`  input ${action.input} · output ${action.output}`, width),
    fitLine(`  cache read ${cacheRead} · write ${cacheWrite}`, width),
    fitLine(`  reasoning ${action.reasoning} · steps ${action.steps}`, width),
  ]
}

function formatActionCache(
  value: string | undefined,
  telemetry: "complete" | "partial" | "missing",
  glyphSet: TrendGlyphSet,
): string {
  const missing = glyphSet === "unicode" ? "·" : "."
  if (telemetry === "missing") return missing
  if (value === undefined) return missing
  return telemetry === "partial" ? `${value}+` : value
}

function currentRow(label: string, value: string, width: number): string {
  return fitLine(`  ${label.padEnd(CURRENT_LABEL_WIDTH, " ")}${value}`, width)
}

function formatCurrentMetric(value: number | undefined, missing: string): string {
  return value === undefined ? missing : formatNumber(value)
}

function renderTrend(points: ReturnType<typeof createTrendPoints>, width: number, glyphSet: TrendGlyphSet): string {
  return scaleTrendPoints(points.slice(-width), glyphSet).join("")
}

function renderTrendLines(
  samples: readonly CacheSample[],
  percentage: string,
  width: number,
  glyphSet: TrendGlyphSet,
): readonly string[] {
  const points = createTrendPoints(samples)
  const values = points.flatMap((point) =>
    point.kind === "value" && Number.isFinite(point.value) ? [point.value] : [],
  )
  const lowest = values.length === 0 ? "--" : `${Math.round(Math.min(...values) * 100)}%`
  const trend = renderTrend(points, Math.max(1, width - percentage.length - 2), glyphSet)

  return [fitLine(`${trend}  ${percentage}`, width), currentRow("lowest", lowest, width)]
}

function formatNumber(value: number): string {
  if (value < 1_000) return `${value}`
  if (value < 1_000_000) return `${trim(value / 1_000)}K`
  return `${trim(value / 1_000_000)}M`
}

function trim(value: number): string {
  return Number.isInteger(value) ? `${value}` : value.toFixed(1).replace(/\.0$/, "")
}

function fitLine(value: string, width: number): string {
  return value.length <= width ? value : `${value.slice(0, Math.max(0, width - 1))}…`
}
