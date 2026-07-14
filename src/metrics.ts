import type { CacheStepEndedEvent, CacheStepEndedPayload } from "./opencode-tui.js"
import { safeCacheRatio, saturatedAdd } from "./arithmetic.js"

export { createTrendPoints, scaleTrendPoints } from "./trend.js"
export type { CacheTrendPoint, TrendGlyph, TrendGlyphSet } from "./trend.js"

export type CacheStatus = "unknown" | "warm" | "risk" | "cold"

export type CacheSample = {
  readonly sessionID: string
  readonly stepID: string
  readonly completedAt: string
  readonly actionID?: string
  readonly tokens: {
    readonly input: number
    readonly output: number
    readonly reasoning: number
    readonly cache:
      | {
          readonly read: number
          readonly write: number
        }
      | undefined
  }
}

export type CacheMetrics = {
  readonly input: number
  readonly cached: number
  readonly write: number
  readonly inputContext: number
  readonly cachePercent: number | undefined
  readonly hasCacheTelemetry: boolean
}

const WARM_CACHE_PERCENT = 0.75
const RISK_DROP_THRESHOLD = 0.25
const ELAPSED_RISK_MINUTES = 15
const STRONG_HIT_PERCENT = 0.8
const UTC_MONTH_ABBREVIATIONS: Readonly<Record<string, string>> = {
  "01": "Jan",
  "02": "Feb",
  "03": "Mar",
  "04": "Apr",
  "05": "May",
  "06": "Jun",
  "07": "Jul",
  "08": "Aug",
  "09": "Sep",
  "10": "Oct",
  "11": "Nov",
  "12": "Dec",
}

export function createCacheSample(event: CacheStepEndedEvent): CacheSample {
  const properties = getStepEndedPayload(event)
  return {
    sessionID: properties.sessionID,
    stepID: properties.assistantMessageID,
    completedAt: normalizeTimestamp(properties.timestamp),
    tokens: {
      input: properties.tokens.input,
      output: properties.tokens.output,
      reasoning: properties.tokens.reasoning,
      cache: {
        read: properties.tokens.cache.read,
        write: properties.tokens.cache.write,
      },
    },
  }
}

function getStepEndedPayload(event: CacheStepEndedEvent): CacheStepEndedPayload {
  const payload = event.data ?? event.properties
  if (payload === undefined) {
    throw new Error("Missing session.next.step.ended payload")
  }
  return payload
}

export function createMetrics(sample: CacheSample): CacheMetrics {
  const cached = sample.tokens.cache?.read ?? 0
  const write = sample.tokens.cache?.write ?? 0
  const input = sample.tokens.input
  const hasCacheTelemetry = sample.tokens.cache !== undefined
  const inputContext = hasCacheTelemetry ? saturatedAdd(saturatedAdd(input, cached), write) : 0

  return {
    input,
    cached,
    write,
    inputContext,
    cachePercent: hasCacheTelemetry ? safeCacheRatio(input, cached) : undefined,
    hasCacheTelemetry,
  }
}

export function formatPercent(value: number | undefined): string {
  if (value === undefined) return "--"
  return `${Math.round(value * 100)}%`
}

export function formatTokenCount(value: number | undefined): string {
  if (value === undefined) return "--"
  if (value < 1_000) return `${value}`
  if (value < 1_000_000) return `${trimTrailingZero(value / 1_000)}K`
  return `${trimTrailingZero(value / 1_000_000)}M`
}

export function formatTimestamp(value: string): string {
  const timestamp = new Date(value).toISOString()
  return `${UTC_MONTH_ABBREVIATIONS[timestamp.slice(5, 7)]} ${timestamp.slice(8, 10)}, ${timestamp.slice(11, 16)}Z`
}

export function getCachePercentLabel(sample: CacheSample): string {
  return formatPercent(createMetrics(sample).cachePercent)
}

export function classifyStatus(samples: readonly CacheSample[], now: Date): CacheStatus {
  const current = samples.at(-1)
  if (current === undefined) return "unknown"

  const metrics = createMetrics(current)
  if (!metrics.hasCacheTelemetry) return "unknown"
  if (metrics.cachePercent === undefined) return "unknown"
  if (metrics.cached === 0 && metrics.input > 0) return "cold"

  const lastStrongHit = findLastStrongHit(samples)
  if (lastStrongHit !== undefined) {
    const lastStrongMetrics = createMetrics(lastStrongHit)
    const drop =
      lastStrongMetrics.cachePercent === undefined ? 0 : lastStrongMetrics.cachePercent - metrics.cachePercent
    const elapsedMinutes = Math.max(
      0,
      Math.floor((now.getTime() - new Date(lastStrongHit.completedAt).getTime()) / 60_000),
    )

    if (drop >= RISK_DROP_THRESHOLD) return "risk"
    if (elapsedMinutes >= ELAPSED_RISK_MINUTES && metrics.cachePercent < WARM_CACHE_PERCENT) return "risk"
  }

  if (metrics.cachePercent >= WARM_CACHE_PERCENT) return "warm"
  if (metrics.cachePercent >= 0.5) return "warm"
  return "risk"
}

export function findLastStrongHit(samples: readonly CacheSample[]): CacheSample | undefined {
  for (let index = samples.length - 1; index >= 0; index -= 1) {
    const candidate = samples[index]
    if (candidate === undefined) continue
    const metrics = createMetrics(candidate)
    if (metrics.cachePercent !== undefined && metrics.cachePercent >= STRONG_HIT_PERCENT) {
      return candidate
    }
  }
  return undefined
}

function normalizeTimestamp(timestamp: number | string | Date): string {
  if (timestamp instanceof Date) return timestamp.toISOString()
  if (typeof timestamp === "number") return new Date(timestamp).toISOString()
  return new Date(timestamp).toISOString()
}

function trimTrailingZero(value: number): string {
  return Number.isInteger(value) || value >= 1e21 ? `${value}` : value.toFixed(1).replace(/\.0$/, "")
}
