import { describe, expect, test } from "bun:test"
import { boundSamples } from "../src/storage.js"
import {
  classifyStatus,
  createCacheSample,
  createMetrics,
  createTrendPoints,
  formatTokenCount,
  formatPercent,
  formatTimestamp,
  scaleTrendPoints,
  type CacheSample,
} from "../src/metrics.js"

describe("cache metrics", () => {
  test("given zero tokens when computing metrics then input context stays zero and cache percent is unknown", () => {
    const sample = makeSample({ input: 0, output: 0, reasoning: 0, cacheRead: undefined, cacheWrite: undefined })

    const metrics = createMetrics(sample)

    expect(metrics.input).toBe(0)
    expect(metrics.cached).toBe(0)
    expect(metrics.write).toBe(0)
    expect(metrics.inputContext).toBe(0)
    expect(metrics.cachePercent).toBeUndefined()
  })

  test("given missing cache telemetry when computing metrics then cache percent is unknown", () => {
    const sample = makeSample({ input: 100, output: 20, reasoning: 5, cacheRead: undefined, cacheWrite: undefined })

    const metrics = createMetrics(sample)

    expect(metrics.hasCacheTelemetry).toBe(false)
    expect(metrics.cachePercent).toBeUndefined()
    expect(metrics.inputContext).toBe(0)
  })

  test("given a normal hit when computing metrics then cache percent uses read over input plus read", () => {
    const sample = makeSample({ input: 40, output: 10, reasoning: 2, cacheRead: 60, cacheWrite: 0 })

    const metrics = createMetrics(sample)

    expect(formatPercent(metrics.cachePercent)).toBe("60%")
    expect(metrics.inputContext).toBe(100)
  })

  test("given maximum input and cache values when computing metrics then ratio stays correct and context saturates", () => {
    const sample = makeSample({
      input: Number.MAX_VALUE,
      output: 0,
      reasoning: 0,
      cacheRead: Number.MAX_VALUE,
      cacheWrite: Number.MAX_VALUE,
    })

    const metrics = createMetrics(sample)

    expect(formatPercent(metrics.cachePercent)).toBe("50%")
    expect(metrics.inputContext).toBe(Number.MAX_VALUE)
    expect(classifyStatus([sample], new Date("2026-07-08T00:00:00.000Z"))).toBe("warm")
    expect(formatTokenCount(metrics.inputContext)).not.toContain("Infinity")
  })

  test("given write tokens when computing metrics then input context includes write", () => {
    const sample = makeSample({ input: 10, output: 1, reasoning: 1, cacheRead: 20, cacheWrite: 5 })

    const metrics = createMetrics(sample)

    expect(metrics.write).toBe(5)
    expect(metrics.inputContext).toBe(35)
  })

  test("given output and reasoning tokens when computing metrics then input context ignores them", () => {
    const sample = makeSample({ input: 10, output: 1_000, reasoning: 500, cacheRead: 20, cacheWrite: 5 })

    const metrics = createMetrics(sample)

    expect(metrics.inputContext).toBe(35)
  })

  test("given a warm sample followed by a sharp drop then status becomes risk", () => {
    const samples = [
      makeSample({ input: 50, output: 1, reasoning: 1, cacheRead: 450, cacheWrite: 0, offsetMinutes: 30 }),
      makeSample({ input: 120, output: 1, reasoning: 1, cacheRead: 20, cacheWrite: 0, offsetMinutes: 0 }),
    ]

    expect(classifyStatus(samples, new Date("2026-07-08T00:00:00.000Z"))).toBe("risk")
  })

  test("given an old strong hit and a moderate current sample then elapsed risk is detected", () => {
    const samples = [
      makeSample({ input: 50, output: 1, reasoning: 1, cacheRead: 300, cacheWrite: 0, offsetMinutes: 120 }),
      makeSample({ input: 50, output: 1, reasoning: 1, cacheRead: 30, cacheWrite: 0, offsetMinutes: 0 }),
    ]

    expect(classifyStatus(samples, new Date("2026-07-08T00:00:00.000Z"))).toBe("risk")
  })

  test("given more than sixty retained samples then oldest samples are dropped", () => {
    const samples = Array.from({ length: 65 }, (_, index) =>
      makeSample({ input: index + 1, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, stepIndex: index }),
    )

    expect(boundSamples(samples).length).toBe(60)
    expect(boundSamples(samples)[0]?.stepID).toBe("step-5")
  })

  test("given assistant samples when creating trend points then the latest thirty remain chronological with missing cache marked", () => {
    const samples = Array.from({ length: 32 }, (_, index) =>
      makeSample({
        input: 10,
        output: 0,
        reasoning: 0,
        cacheRead: index === 31 ? undefined : index,
        cacheWrite: index === 31 ? undefined : 0,
        stepIndex: index,
      }),
    )

    const points = createTrendPoints(samples)

    expect(points).toHaveLength(30)
    expect(points[0]).toEqual({ kind: "value", value: 2 / 12 })
    expect(points[29]).toEqual({ kind: "missing" })
  })

  test("given zero, huge, and missing trend points when scaling then zero stays visible and missing remains distinct", () => {
    const points = [{ kind: "value", value: 0 }, { kind: "value", value: 1_000_000_000 }, { kind: "missing" }] as const

    const levels = scaleTrendPoints(points, "ascii")

    expect(levels).toEqual([".", "#", "."])
  })

  test("given zero and missing trend points when scaling in Unicode then zero uses the lowest block and missing uses a dot", () => {
    const points = [{ kind: "value", value: 0 }, { kind: "missing" }] as const

    const levels = scaleTrendPoints(points)

    expect(levels).toEqual(["▁", "·"])
  })

  test("given overflowing cache counts when creating trend points then the ratio remains finite", () => {
    const points = createTrendPoints([
      makeSample({ input: Number.MAX_VALUE, output: 0, reasoning: 0, cacheRead: Number.MAX_VALUE, cacheWrite: 0 }),
    ])

    expect(points).toEqual([{ kind: "value", value: 0.5 }])
  })

  test("given ISO timestamps when formatting then the abbreviated UTC contract is locale stable across offset day and year boundaries", () => {
    expect(formatTimestamp("2026-07-13T14:15:00.000Z")).toBe("Jul 13, 14:15Z")
    expect(formatTimestamp("2027-01-01T00:15:00+01:00")).toBe("Dec 31, 23:15Z")
  })

  test("given a cache event when creating a sample then output and reasoning are preserved but not mixed into input context", () => {
    const sample = createCacheSample({
      type: "session.next.step.ended",
      properties: {
        sessionID: "session-1",
        assistantMessageID: "step-1",
        timestamp: "2026-07-08T00:00:00.000Z",
        finish: "stop",
        cost: 1,
        tokens: {
          input: 10,
          output: 200,
          reasoning: 100,
          cache: { read: 20, write: 5 },
        },
      },
    })

    const metrics = createMetrics(sample)

    expect(metrics.inputContext).toBe(35)
    expect(sample.tokens.output).toBe(200)
    expect(sample.tokens.reasoning).toBe(100)
  })

  test("given an upstream live cache event when creating a sample then data payload is accepted", () => {
    const sample = createCacheSample({
      type: "session.next.step.ended",
      data: {
        sessionID: "session-live",
        assistantMessageID: "step-live",
        timestamp: "2026-07-08T00:00:00.000Z",
        finish: "stop",
        cost: 1,
        tokens: {
          input: 12,
          output: 200,
          reasoning: 100,
          cache: { read: 48, write: 6 },
        },
      },
    } as const)

    const metrics = createMetrics(sample)

    expect(sample.sessionID).toBe("session-live")
    expect(sample.stepID).toBe("step-live")
    expect(metrics.inputContext).toBe(66)
    expect(formatPercent(metrics.cachePercent)).toBe("80%")
  })
})

function makeSample(args: {
  readonly input: number
  readonly output: number
  readonly reasoning: number
  readonly cacheRead: number | undefined
  readonly cacheWrite: number | undefined
  readonly offsetMinutes?: number
  readonly stepIndex?: number
}): CacheSample {
  const completedAt = new Date(
    Date.parse("2026-07-08T00:00:00.000Z") - (args.offsetMinutes ?? 0) * 60_000,
  ).toISOString()

  return {
    sessionID: "session-1",
    stepID: `step-${args.stepIndex ?? 0}`,
    completedAt,
    tokens: {
      input: args.input,
      output: args.output,
      reasoning: args.reasoning,
      cache:
        args.cacheRead === undefined && args.cacheWrite === undefined
          ? undefined
          : { read: args.cacheRead ?? 0, write: args.cacheWrite ?? 0 },
    },
  }
}
