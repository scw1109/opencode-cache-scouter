import { aggregateUserActions } from "./actions.js"
import { renderCacheDropRows } from "./cache-drop-render.js"
import type { CacheDropEpisode } from "./cache-drop.js"
import {
  classifyStatus,
  createMetrics,
  formatPercent,
  formatTimestamp,
  formatTokenCount,
  type CacheSample,
} from "./metrics.js"
import {
  renderCacheScouter,
  type CacheScouterRenderOptions as CacheScouterLayoutOptions,
  type RenderSnapshot,
} from "./render-layout.js"

export type CacheScouterRenderOptions = CacheScouterLayoutOptions & {
  readonly cacheDropEpisode?: CacheDropEpisode
}

export function renderSidebarContent(
  samples: readonly CacheSample[],
  now: Date,
  options: CacheScouterRenderOptions = {},
): string {
  const cacheDropRows =
    options.cacheDropEpisode === undefined ? [] : renderCacheDropRows(options.cacheDropEpisode, options)
  return renderCacheScouter({ ...createSnapshot(samples, now), cacheDropRows }, samples, options)
}

function createSnapshot(samples: readonly CacheSample[], now: Date): Omit<RenderSnapshot, "cacheDropRows"> {
  const current = samples.at(-1)
  const metrics = current === undefined ? undefined : createMetrics(current)
  const action = aggregateUserActions(samples).at(-1)
  return {
    status: classifyStatus(samples, now),
    context: metrics?.hasCacheTelemetry === true ? formatTokenCount(metrics.inputContext) : undefined,
    cached: metrics?.hasCacheTelemetry === true ? metrics.cached : undefined,
    input: metrics?.input,
    write: metrics?.hasCacheTelemetry === true ? metrics.write : undefined,
    percentage: metrics?.cachePercent === undefined ? undefined : formatPercent(metrics.cachePercent),
    timestamp: current === undefined ? undefined : formatTimestamp(current.completedAt),
    action:
      action === undefined
        ? undefined
        : {
            input: formatTokenCount(action.input),
            output: formatTokenCount(action.output),
            cacheRead: action.cache.read === undefined ? undefined : formatTokenCount(action.cache.read),
            cacheWrite: action.cache.write === undefined ? undefined : formatTokenCount(action.cache.write),
            readTelemetry: action.cache.readTelemetry,
            writeTelemetry: action.cache.writeTelemetry,
            reasoning: formatTokenCount(action.reasoning),
            steps: `${action.steps}`,
            timestamp: formatTimestamp(action.completedAt),
          },
  }
}
