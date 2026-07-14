import { describe, expect, test } from "bun:test"
import { appendSample, readSamples, sessionKey } from "../src/storage.js"
import type { CacheSample } from "../src/metrics.js"

describe("cache scouter storage", () => {
  test("given a session sample when appending then it uses a plugin-prefixed key", () => {
    const kv = fakeKv()
    const sample = makeSample("session-a", "step-a")

    appendSample(kv, sample)

    expect(kv.lastSetKey).toBe(sessionKey("session-a"))
  })

  test("given more than sixty samples when appending then the oldest samples are evicted", () => {
    const kv = fakeKv()

    for (let index = 0; index < 61; index += 1) {
      appendSample(kv, makeSample("session-a", `step-${index}`))
    }

    const samples = readSamples(kv, "session-a")

    expect(samples.length).toBe(60)
    expect(samples[0]?.stepID).toBe("step-1")
    expect(samples[59]?.stepID).toBe("step-60")
  })

  test("given a duplicate step when appending then the latest sample replaces the previous entry", () => {
    const kv = fakeKv()

    appendSample(kv, makeSample("session-a", "step-a", 10))
    appendSample(kv, makeSample("session-a", "step-a", 20))

    const samples = readSamples(kv, "session-a")

    expect(samples.length).toBe(1)
    expect(samples[0]?.tokens.input).toBe(20)
  })

  test("given duplicate persisted steps when reading then only the newest sample is retained", () => {
    const kv = fakeKv()
    kv.store.set(sessionKey("session-a"), [
      makeSample("session-a", "step-a", 10),
      makeSample("session-a", "step-a", 20),
    ])

    const samples = readSamples(kv, "session-a")

    expect(samples).toHaveLength(1)
    expect(samples[0]?.tokens.input).toBe(20)
  })

  test("given malformed persisted token data when reading then invalid samples are dropped", () => {
    const kv = fakeKv()
    kv.store.set(sessionKey("session-a"), [
      makeSample("session-a", "valid"),
      {
        sessionID: "session-a",
        stepID: "bad-input",
        completedAt: "2026-07-08T00:00:00.000Z",
        tokens: { input: "10", output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      },
      {
        sessionID: "session-a",
        stepID: "bad-cache",
        completedAt: "2026-07-08T00:00:00.000Z",
        tokens: { input: 10, output: 0, reasoning: 0, cache: { read: Number.NaN, write: 0 } },
      },
    ])

    const samples = readSamples(kv, "session-a")

    expect(samples.map((sample) => sample.stepID)).toEqual(["valid"])
  })

  test("given mismatched, invalid-time, or negative persisted samples when reading then only valid v1 samples remain", () => {
    const kv = fakeKv()
    kv.store.set(sessionKey("session-a"), [
      makeSample("session-a", "valid"),
      makeSample("session-b", "wrong-session"),
      { ...makeSample("session-a", "bad-time"), completedAt: "not-a-date" },
      {
        ...makeSample("session-a", "negative-input"),
        tokens: { input: -1, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      },
      {
        ...makeSample("session-a", "negative-cache"),
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: -1, write: 0 } },
      },
    ])

    expect(readSamples(kv, "session-a").map((sample) => sample.stepID)).toEqual(["valid"])
  })

  test("given valid persisted tokens without cache when reading then the sample is retained as unknown telemetry", () => {
    const kv = fakeKv()
    kv.store.set(sessionKey("session-a"), [
      {
        sessionID: "session-a",
        stepID: "cache-missing",
        completedAt: "2026-07-08T00:00:00.000Z",
        tokens: { input: 10, output: 0, reasoning: 0, cache: undefined },
      },
    ])

    const samples = readSamples(kv, "session-a")

    expect(samples.length).toBe(1)
    expect(samples[0]?.tokens.cache).toBeUndefined()
  })

  test("given old v1 samples and malformed action identity when reading then valid samples survive without identity", () => {
    const kv = fakeKv()
    kv.store.set(sessionKey("session-a"), [
      makeSample("session-a", "old-v1"),
      { ...makeSample("session-a", "bad-identity"), actionID: 10 },
    ])

    const samples = readSamples(kv, "session-a")

    expect(samples).toHaveLength(2)
    expect(samples[0]?.actionID).toBeUndefined()
    expect(samples[1]?.actionID).toBeUndefined()
  })
})

function fakeKv(): {
  readonly ready: true
  get<Value = unknown>(key: string, fallback?: Value): Value
  set(key: string, value: unknown): void
  lastSetKey: string | undefined
  store: Map<string, unknown>
} {
  const store = new Map<string, unknown>()
  let lastSetKey: string | undefined
  return {
    ready: true,
    store,
    get<Value = unknown>(key: string, fallback?: Value): Value {
      return (store.has(key) ? store.get(key) : fallback) as Value
    },
    set(key: string, value: unknown) {
      store.set(key, value)
      lastSetKey = key
    },
    get lastSetKey() {
      return lastSetKey
    },
  }
}

function makeSample(sessionID: string, stepID: string, input = 10): CacheSample {
  return {
    sessionID,
    stepID,
    completedAt: "2026-07-08T00:00:00.000Z",
    tokens: {
      input,
      output: 0,
      reasoning: 0,
      cache: { read: 0, write: 0 },
    },
  }
}
