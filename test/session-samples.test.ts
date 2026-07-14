import { describe, expect, test } from "bun:test"
import { aggregateUserActions } from "../src/actions.js"
import { createTrendPoints } from "../src/metrics.js"
import { readSessionSamples, sampleForStepEndedEvent } from "../src/session-samples.js"
import { appendSample } from "../src/storage.js"
import { fakeKv } from "./plugin-test-helpers.js"
import type { CacheScouterMessage, CacheStepEndedEvent } from "../src/opencode-tui.js"

describe("session sample enrichment", () => {
  test("given persisted and live assistant steps for one user message when reading samples then current-action totals include both steps and retain the user identity", () => {
    const kv = fakeKv()
    appendSample(kv, sample("step-a", 10, 2, 1, 20, 0, "2026-07-08T11:50:00.000Z"))
    const messages = [
      user("user-a"),
      assistant("step-a", 10, 2, 1, 20, 0, "2026-07-08T11:50:00.000Z"),
      assistant("step-b", 20, 4, 3, 30, 1, "2026-07-08T11:58:00.000Z"),
    ]

    const actions = aggregateUserActions(readSessionSamples(kv, "session-a", messages))

    expect(actions).toEqual([
      {
        actionID: "user-a",
        completedAt: "2026-07-08T11:58:00.000Z",
        input: 30,
        output: 6,
        reasoning: 4,
        cache: { read: 50, write: 1, readTelemetry: "complete", writeTelemetry: "complete" },
        steps: 2,
      },
    ])
  })

  test("given an ended event after a user message when creating its sample then the action identity is persisted-ready", () => {
    const sample = sampleForStepEndedEvent(event("step-a"), [
      user("user-a"),
      assistant("step-a", 10, 2, 1, 20, 0, "2026-07-08T12:00:00.000Z"),
    ])

    expect(sample.actionID).toBe("user-a")
  })

  test("given legacy samples without matching live messages when reading then they remain independent", () => {
    const kv = fakeKv()
    appendSample(kv, sample("legacy-a", 10, 0, 0, 0, 0, "2026-07-08T12:00:00.000Z"))

    const actions = aggregateUserActions(readSessionSamples(kv, "session-a", []))

    expect(actions).toHaveLength(1)
    expect(actions[0]?.actionID).toBeUndefined()
  })

  test("given out-of-order persisted and live samples when reading then chronology is capped after merging", () => {
    const kv = fakeKv()
    const start = Date.parse("2026-07-08T00:00:00.000Z")
    const live = Array.from({ length: 100 }, (_, index) =>
      assistant(`step-${index + 1}`, 1, 0, 0, index + 1, 0, new Date(start + index * 60_000).toISOString()),
    )
    for (const message of live.slice(40)) {
      if (message.id === undefined || message.time.completed === undefined || message.tokens === undefined)
        throw new Error("invalid live fixture")
      appendSample(kv, {
        sessionID: "session-a",
        stepID: message.id,
        completedAt: new Date(message.time.completed).toISOString(),
        tokens: message.tokens,
      })
    }

    const samples = readSessionSamples(kv, "session-a", live)

    expect(samples.map((sample) => sample.stepID)).toEqual(
      Array.from({ length: 60 }, (_, index) => `step-${index + 41}`),
    )
    expect(
      createTrendPoints(samples).map((point) => (point.kind === "value" ? Math.round(point.value * 100) : -1)),
    ).toEqual(Array.from({ length: 30 }, (_, index) => Math.round(((index + 71) / (index + 72)) * 100)))
  })
})

function sample(
  stepID: string,
  input: number,
  output: number,
  reasoning: number,
  read: number,
  write: number,
  completedAt: string,
) {
  return { sessionID: "session-a", stepID, completedAt, tokens: { input, output, reasoning, cache: { read, write } } }
}

function event(stepID: string): CacheStepEndedEvent {
  return {
    type: "session.next.step.ended",
    properties: {
      sessionID: "session-a",
      assistantMessageID: stepID,
      timestamp: "2026-07-08T12:00:00.000Z",
      finish: "stop",
      cost: 0,
      tokens: { input: 10, output: 2, reasoning: 1, cache: { read: 20, write: 0 } },
    },
  }
}

function user(id: string): CacheScouterMessage {
  return { id, role: "user", time: {} }
}

function assistant(
  id: string,
  input: number,
  output: number,
  reasoning: number,
  read: number,
  write: number,
  completedAt: string,
): CacheScouterMessage {
  return {
    id,
    parentID: "user-a",
    role: "assistant",
    time: { completed: Date.parse(completedAt) },
    tokens: { input, output, reasoning, cache: { read, write } },
  }
}
