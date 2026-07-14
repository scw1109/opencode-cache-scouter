import type { CacheSample } from "./metrics.js"
import type { CacheScouterMessage } from "./opencode-tui.js"
import { saturatedAdd } from "./arithmetic.js"

export type CacheTelemetryAvailability = "complete" | "partial" | "missing"

export type UserAction = {
  readonly actionID?: string
  readonly completedAt: string
  readonly input: number
  readonly output: number
  readonly reasoning: number
  readonly cache: {
    readonly read: number | undefined
    readonly write: number | undefined
    readonly readTelemetry: CacheTelemetryAvailability
    readonly writeTelemetry: CacheTelemetryAvailability
  }
  readonly steps: number
}

type ActionAccumulator = {
  actionID: string | undefined
  completedAt: string
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  readKnown: number
  writeKnown: number
  steps: number
}

export function associateSamplesWithUserActions(
  samples: readonly CacheSample[],
  messages: readonly CacheScouterMessage[],
): readonly CacheSample[] {
  return samples.map((sample) => associateSample(sample, messages))
}

export function aggregateUserActions(samples: readonly CacheSample[]): readonly UserAction[] {
  const groups = new Map<string, ActionAccumulator>()

  for (const sample of samples) {
    const key = sample.actionID === undefined ? `step:${sample.stepID}` : `action:${sample.actionID}`
    const current = groups.get(key) ?? createAccumulator(sample.actionID)
    addSample(current, sample)
    groups.set(key, current)
  }

  return [...groups.entries()]
    .map(([key, action]) => ({ key, action: toUserAction(action) }))
    .sort(
      (left, right) =>
        left.action.completedAt.localeCompare(right.action.completedAt) || left.key.localeCompare(right.key),
    )
    .map((entry) => entry.action)
}

function associateSample(sample: CacheSample, messages: readonly CacheScouterMessage[]): CacheSample {
  if (sample.actionID !== undefined) return sample

  const assistantIndex = messages.findIndex((message) => message.id === sample.stepID && message.role === "assistant")
  const assistant = assistantIndex < 0 ? undefined : messages[assistantIndex]
  if (assistant === undefined) return sample

  const parent = assistant.parentID
  if (parent !== undefined) {
    return messages.some((message) => message.id === parent && message.role === "user")
      ? { ...sample, actionID: parent }
      : sample
  }

  const user = messages
    .slice(0, assistantIndex)
    .reverse()
    .find((message) => message.role === "user" && message.id !== undefined)
  return user?.id === undefined ? sample : { ...sample, actionID: user.id }
}

function createAccumulator(actionID: string | undefined): ActionAccumulator {
  return {
    actionID,
    completedAt: "",
    input: 0,
    output: 0,
    reasoning: 0,
    cacheRead: 0,
    cacheWrite: 0,
    readKnown: 0,
    writeKnown: 0,
    steps: 0,
  }
}

function addSample(accumulator: ActionAccumulator, sample: CacheSample): void {
  if (sample.completedAt > accumulator.completedAt) accumulator.completedAt = sample.completedAt
  accumulator.input = saturatedAdd(accumulator.input, sample.tokens.input)
  accumulator.output = saturatedAdd(accumulator.output, sample.tokens.output)
  accumulator.reasoning = saturatedAdd(accumulator.reasoning, sample.tokens.reasoning)
  accumulator.steps += 1

  const cache = sample.tokens.cache
  if (cache !== undefined) {
    accumulator.cacheRead = saturatedAdd(accumulator.cacheRead, cache.read)
    accumulator.cacheWrite = saturatedAdd(accumulator.cacheWrite, cache.write)
    accumulator.readKnown += 1
    accumulator.writeKnown += 1
  }
}

function toUserAction(accumulator: ActionAccumulator): UserAction {
  const cache = {
    read: accumulator.readKnown === 0 ? undefined : accumulator.cacheRead,
    write: accumulator.writeKnown === 0 ? undefined : accumulator.cacheWrite,
    readTelemetry: availability(accumulator.readKnown, accumulator.steps),
    writeTelemetry: availability(accumulator.writeKnown, accumulator.steps),
  }

  return accumulator.actionID === undefined
    ? {
        completedAt: accumulator.completedAt,
        input: accumulator.input,
        output: accumulator.output,
        reasoning: accumulator.reasoning,
        cache,
        steps: accumulator.steps,
      }
    : {
        actionID: accumulator.actionID,
        completedAt: accumulator.completedAt,
        input: accumulator.input,
        output: accumulator.output,
        reasoning: accumulator.reasoning,
        cache,
        steps: accumulator.steps,
      }
}

function availability(knownSteps: number, totalSteps: number): CacheTelemetryAvailability {
  if (knownSteps === 0) return "missing"
  return knownSteps === totalSteps ? "complete" : "partial"
}
