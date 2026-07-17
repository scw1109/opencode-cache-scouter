import type { CacheSample } from "./metrics.js"
import { safeCacheRatio } from "./arithmetic.js"

const RECENT_SAMPLE_CAP = 30
const BASELINE_SAMPLE_CAP = 5
const DROP_THRESHOLD_PERCENTAGE_POINTS = 40
const RECOVERY_THRESHOLD_PERCENTAGE_POINTS = 15

export const CACHE_DROP_GUIDANCE = {
  linkedAction: "New direction? Consider a focused session.",
  rebuilding: "Cache appears to be rebuilding.",
  unresolved: "Cache may have expired, rebuilt, or been reset.",
} as const

export type CacheDropGuidance = (typeof CACHE_DROP_GUIDANCE)[keyof typeof CACHE_DROP_GUIDANCE]

export type CacheDropEpisode = {
  readonly stepID: string
  readonly actionID?: string
  readonly baselinePercent: number
  readonly cachePercent: number
  readonly dropPercentagePoints: number
  readonly promptPreview?: string
  readonly guidance: CacheDropGuidance
}

export type CacheDropDetectionOptions = {
  readonly previous?: CacheDropEpisode
  readonly promptForAction: (actionID: string) => string | undefined
}

type ValidCacheSample = {
  readonly sample: CacheSample
  readonly cachePercent: number
  readonly cacheWrite: number
}

export function detectCacheDropEpisode(
  samples: readonly CacheSample[],
  options: CacheDropDetectionOptions,
): CacheDropEpisode | undefined {
  const recentSamples = samples.slice(-RECENT_SAMPLE_CAP)
  const validSamples = recentSamples.flatMap((sample) => {
    const valid = toValidCacheSample(sample)
    return valid === undefined ? [] : [valid]
  })

  const previous = options.previous
  if (previous !== undefined) {
    const latest = validSamples.at(-1)
    if (latest === undefined) return previous

    const triggerIndex = validSamples.findIndex((sample) => sample.sample.stepID === previous.stepID)
    const recoveryCandidates = triggerIndex < 0 ? validSamples : validSamples.slice(triggerIndex + 1)
    const recovered = recoveryCandidates.some(
      (sample) => previous.baselinePercent - sample.cachePercent <= RECOVERY_THRESHOLD_PERCENTAGE_POINTS,
    )
    if (
      !recovered &&
      latest !== undefined &&
      previous.baselinePercent - latest.cachePercent > RECOVERY_THRESHOLD_PERCENTAGE_POINTS
    ) {
      return previous
    }
  }

  return detectActiveEpisode(validSamples, options.promptForAction)
}

function detectActiveEpisode(
  validSamples: readonly ValidCacheSample[],
  promptForAction: CacheDropDetectionOptions["promptForAction"],
): CacheDropEpisode | undefined {
  let activeEpisode: CacheDropEpisode | undefined
  let latestEpisode: CacheDropEpisode | undefined

  for (let index = 0; index < validSamples.length; index += 1) {
    const current = validSamples[index]
    if (current === undefined) continue

    if (activeEpisode !== undefined) {
      if (activeEpisode.baselinePercent - current.cachePercent <= RECOVERY_THRESHOLD_PERCENTAGE_POINTS)
        activeEpisode = undefined
      else continue
    }

    const baseline = median(
      validSamples.slice(Math.max(0, index - BASELINE_SAMPLE_CAP), index).map((item) => item.cachePercent),
    )
    if (baseline === undefined) continue

    const dropPercentagePoints = baseline - current.cachePercent
    if (dropPercentagePoints <= DROP_THRESHOLD_PERCENTAGE_POINTS) continue

    const episode = createEpisode(
      current,
      baseline,
      dropPercentagePoints,
      validSamples.slice(Math.max(0, index - BASELINE_SAMPLE_CAP), index),
      promptForAction,
    )
    activeEpisode = episode
    latestEpisode = episode
  }

  return latestEpisode
}

function createEpisode(
  current: ValidCacheSample,
  baselinePercent: number,
  dropPercentagePoints: number,
  preceding: readonly ValidCacheSample[],
  promptForAction: CacheDropDetectionOptions["promptForAction"],
): CacheDropEpisode {
  const actionID = current.sample.actionID
  const promptPreview = actionID === undefined ? undefined : normalizePrompt(promptForAction(actionID))
  const medianPrecedingWrite = median(preceding.map((sample) => sample.cacheWrite))
  const guidance =
    promptPreview !== undefined
      ? CACHE_DROP_GUIDANCE.linkedAction
      : medianPrecedingWrite !== undefined && current.cacheWrite > medianPrecedingWrite
        ? CACHE_DROP_GUIDANCE.rebuilding
        : CACHE_DROP_GUIDANCE.unresolved

  return {
    stepID: current.sample.stepID,
    ...(actionID === undefined ? {} : { actionID }),
    baselinePercent,
    cachePercent: current.cachePercent,
    dropPercentagePoints,
    ...(promptPreview === undefined ? {} : { promptPreview }),
    guidance,
  }
}

function toValidCacheSample(sample: CacheSample): ValidCacheSample | undefined {
  const cache = sample.tokens.cache
  if (cache === undefined) return undefined

  const ratio = safeCacheRatio(sample.tokens.input, cache.read)
  if (ratio === undefined) return undefined

  return { sample, cachePercent: ratio * 100, cacheWrite: cache.write }
}

function normalizePrompt(value: string | undefined): string | undefined {
  const normalized = value?.replace(/\s+/g, " ").trim()
  return normalized === "" ? undefined : normalized
}

function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined

  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  const upper = sorted[middle]
  if (upper === undefined) return undefined
  if (sorted.length % 2 === 1) return upper

  const lower = sorted[middle - 1]
  return lower === undefined ? undefined : (lower + upper) / 2
}
