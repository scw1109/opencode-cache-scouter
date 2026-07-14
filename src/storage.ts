import type { CacheSample } from "./metrics.js"

export type CacheScouterKv = {
  readonly get: <Value = unknown>(key: string, fallback?: Value) => Value
  readonly set: (key: string, value: unknown) => void
  readonly ready: boolean
}

const KEY_PREFIX = "cache-scouter:v1:session:"
const RETAINED_SAMPLE_CAP = 60

export function sessionKey(sessionID: string): string {
  return `${KEY_PREFIX}${sessionID}`
}

export function readSamples(kv: CacheScouterKv, sessionID: string): readonly CacheSample[] {
  return boundSamples(normalizeSamples(kv.get(sessionKey(sessionID), []), sessionID))
}

export function appendSample(
  kv: CacheScouterKv,
  sample: CacheSample,
  retainedCap: number = RETAINED_SAMPLE_CAP,
): readonly CacheSample[] {
  const current = readSamples(kv, sample.sessionID)
  const next = boundSamples([...current.filter((item) => item.stepID !== sample.stepID), sample], retainedCap)
  kv.set(sessionKey(sample.sessionID), next)
  return next
}

export function boundSamples(
  samples: readonly CacheSample[],
  retainedCap: number = RETAINED_SAMPLE_CAP,
): readonly CacheSample[] {
  const retained: CacheSample[] = []
  const seenStepIDs = new Set<string>()
  for (let index = samples.length - 1; index >= 0; index -= 1) {
    const sample = samples[index]
    if (sample === undefined || seenStepIDs.has(sample.stepID)) continue
    seenStepIDs.add(sample.stepID)
    retained.unshift(sample)
  }
  return retained.length <= retainedCap ? retained : retained.slice(-retainedCap)
}

function normalizeSamples(value: unknown, expectedSessionID: string): readonly CacheSample[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const sample = parseSample(item, expectedSessionID)
    return sample === undefined ? [] : [sample]
  })
}

function parseSample(value: unknown, expectedSessionID: string): CacheSample | undefined {
  if (!isRecord(value)) return undefined
  const record = value
  const sessionID = record["sessionID"]
  const stepID = record["stepID"]
  const completedAt = record["completedAt"]
  const tokens = parseTokens(record["tokens"])

  if (typeof sessionID !== "string" || sessionID !== expectedSessionID) return undefined
  if (typeof stepID !== "string") return undefined
  if (typeof completedAt !== "string" || Number.isNaN(Date.parse(completedAt))) return undefined
  if (tokens === undefined) return undefined

  const actionID = record["actionID"]
  return typeof actionID === "string"
    ? { sessionID, stepID, completedAt, actionID, tokens }
    : { sessionID, stepID, completedAt, tokens }
}

function parseTokens(value: unknown): CacheSample["tokens"] | undefined {
  if (!isRecord(value)) return undefined
  const record = value
  const input = parseFiniteNumber(record["input"])
  const output = parseFiniteNumber(record["output"])
  const reasoning = parseFiniteNumber(record["reasoning"])
  const cache = parseCache(record["cache"])

  if (input === undefined || output === undefined || reasoning === undefined) return undefined
  if (cache === null) return undefined

  return { input, output, reasoning, cache }
}

function parseCache(value: unknown): CacheSample["tokens"]["cache"] | null {
  if (value === undefined) return undefined
  if (!isRecord(value)) return null
  const record = value
  const read = parseFiniteNumber(record["read"])
  const write = parseFiniteNumber(record["write"])

  if (read === undefined || write === undefined) return null
  return { read, write }
}

function parseFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}
