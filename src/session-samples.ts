import { associateSamplesWithUserActions } from "./actions.js"
import { createCacheSample, type CacheSample } from "./metrics.js"
import type { CacheScouterMessage, CacheStepEndedEvent } from "./opencode-tui.js"
import { boundSamples, readSamples, type CacheScouterKv } from "./storage.js"

export function readSessionSamples(
  kv: CacheScouterKv,
  sessionID: string,
  messages: readonly CacheScouterMessage[],
): readonly CacheSample[] {
  const merged = new Map<string, CacheSample>()
  for (const persisted of readSamples(kv, sessionID)) merged.set(persisted.stepID, persisted)
  for (const live of liveMessageSamples(messages, sessionID)) {
    const persisted = merged.get(live.stepID)
    merged.set(live.stepID, mergeSample(persisted, live))
  }
  return associateSamplesWithUserActions(boundSamples(sortSamples([...merged.values()])), messages)
}

export function sampleForStepEndedEvent(
  event: CacheStepEndedEvent,
  messages: readonly CacheScouterMessage[],
): CacheSample {
  const sample = createCacheSample(event)
  return associateSamplesWithUserActions([sample], messages)[0] ?? sample
}

function liveMessageSamples(messages: readonly CacheScouterMessage[], sessionID: string): readonly CacheSample[] {
  const samples: CacheSample[] = []
  for (const message of messages) {
    const sample = liveMessageSample(message, sessionID)
    if (sample !== undefined) samples.push(sample)
  }
  return samples
}

function liveMessageSample(message: CacheScouterMessage, sessionID: string): CacheSample | undefined {
  if (message.role !== "assistant") return undefined
  if (message.id === undefined || message.time.completed === undefined || message.tokens === undefined) return undefined
  return {
    sessionID,
    stepID: message.id,
    completedAt: new Date(message.time.completed).toISOString(),
    tokens: message.tokens,
  }
}

function mergeSample(persisted: CacheSample | undefined, live: CacheSample): CacheSample {
  if (persisted?.actionID === undefined) return live
  return { ...live, actionID: persisted.actionID }
}

function sortSamples(samples: readonly CacheSample[]): readonly CacheSample[] {
  return [...samples].sort((left, right) => Date.parse(left.completedAt) - Date.parse(right.completedAt))
}
