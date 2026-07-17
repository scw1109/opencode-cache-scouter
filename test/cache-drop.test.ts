import { describe, expect, test } from "bun:test"
import { detectCacheDropEpisode } from "../src/cache-drop.js"
import type { CacheSample } from "../src/metrics.js"

describe("cache-drop attribution", () => {
  test("given a drop greater than forty percentage points when detecting then it attributes the current user prompt", () => {
    const episode = detectCacheDropEpisode(samples([90, 40]), {
      promptForAction(actionID: string) {
        return actionID === "user-current" ? "Inspect the cache invalidation path." : undefined
      },
    })

    expect(episode).toEqual({
      stepID: "step-1",
      actionID: "user-current",
      baselinePercent: 90,
      cachePercent: 40,
      dropPercentagePoints: 50,
      promptPreview: "Inspect the cache invalidation path.",
      guidance: "New direction? Consider a focused session.",
    })
  })

  test("given an exact forty percentage point drop when detecting then it does not create an episode", () => {
    expect(detectCacheDropEpisode(samples([90, 50]), { promptForAction: () => undefined })).toBeUndefined()
  })

  test("given missing telemetry between valid cache samples when detecting then it ignores the missing sample", () => {
    expect(detectCacheDropEpisode(samples([90, undefined, 40]), { promptForAction: () => undefined })).toMatchObject({
      dropPercentagePoints: 50,
    })
  })

  test("given one through five valid preceding samples when detecting then it uses their median as the baseline", () => {
    const medians = [
      { values: [80], median: 80 },
      { values: [70, 90], median: 80 },
      { values: [60, 80, 100], median: 80 },
      { values: [60, 70, 90, 100], median: 80 },
      { values: [60, 70, 80, 90, 100], median: 80 },
    ]

    for (const { values, median } of medians) {
      expect(detectCacheDropEpisode(samples([...values, 30]), { promptForAction: () => undefined })).toMatchObject({
        baselinePercent: median,
        dropPercentagePoints: median - 30,
      })
    }
  })

  test("given an active episode and later user prompts when detecting then its trigger action and preview stay frozen", () => {
    const initial = detectCacheDropEpisode(samples([90, 40]), {
      promptForAction(actionID: string) {
        return actionID === "user-current" ? "First prompt" : undefined
      },
    })
    if (initial === undefined) throw new Error("expected initial cache-drop episode")
    const later = detectCacheDropEpisode(samples([90, 40, 35], ["user-baseline", "user-current", "user-later"]), {
      previous: initial,
      promptForAction(actionID: string) {
        return actionID === "user-later" ? "Later prompt" : undefined
      },
    })

    expect(later).toEqual(initial)
  })

  test("given thirty-two chronological samples when an active trigger rolls out but cache remains more than fifteen points below its baseline then the frozen episode remains active", () => {
    const chronology = samples([90, 40, ...Array.from({ length: 30 }, () => 40)])
    const initial = detectCacheDropEpisode(chronology.slice(0, 2), { promptForAction: () => "First prompt" })
    if (initial === undefined) throw new Error("expected initial cache-drop episode")

    const active = detectCacheDropEpisode(chronology, { previous: initial, promptForAction: () => "Later prompt" })

    expect(active).toEqual(initial)
  })

  test("given thirty-two chronological samples when an old trigger rolls out, a later sample recovers, and a new drop follows then it attributes the new trigger", () => {
    const chronology = samples([90, 40, 80, ...Array.from({ length: 28 }, () => 90), 30])
    const initial = detectCacheDropEpisode(chronology.slice(0, 2), { promptForAction: () => "Old prompt" })
    if (initial === undefined) throw new Error("expected initial cache-drop episode")

    const next = detectCacheDropEpisode(chronology, {
      previous: initial,
      promptForAction(actionID: string) {
        return actionID === "user-current" ? "New prompt" : undefined
      },
    })

    expect(next).toMatchObject({ stepID: "step-31", promptPreview: "New prompt", dropPercentagePoints: 60 })
  })

  test("given a recovered episode followed by another cache drop when detecting then it attributes the later drop", () => {
    const initial = detectCacheDropEpisode(samples([90, 40]), { promptForAction: () => "First prompt" })
    if (initial === undefined) throw new Error("expected initial cache-drop episode")

    const later = detectCacheDropEpisode(samples([90, 40, 80, 30]), {
      previous: initial,
      promptForAction(actionID: string) {
        return actionID === "user-current" ? "Later prompt" : undefined
      },
    })

    expect(later).toMatchObject({ stepID: "step-3", promptPreview: "Later prompt" })
  })

  test("given whitespace in an attributed prompt when detecting then its preview is normalized", () => {
    expect(
      detectCacheDropEpisode(samples([90, 40]), {
        promptForAction: () => "  Inspect\n\n cache\t invalidation.  ",
      }),
    ).toMatchObject({ promptPreview: "Inspect cache invalidation." })
  })

  test("given an unresolved trigger action when detecting then it gives unresolved guidance without a prompt preview", () => {
    const episode = detectCacheDropEpisode(samples([90, 40], ["user-baseline", undefined]), {
      promptForAction: () => undefined,
    })

    expect(episode?.actionID).toBe("user-current")
    expect(episode?.promptPreview).toBeUndefined()
    expect(episode?.guidance).toBe("Cache may have expired, rebuilt, or been reset.")
  })

  test("given increased cache writes at a cache drop when detecting then it recommends rebuilding the cache", () => {
    const episode = detectCacheDropEpisode(samples([90, 40], undefined, [0, 100]), { promptForAction: () => undefined })

    expect(episode).toMatchObject({ guidance: "Cache appears to be rebuilding." })
  })

  test("given a recovered cache percentage within fifteen points of its baseline when detecting then the episode clears", () => {
    const dropped = detectCacheDropEpisode(samples([90, 40]), { promptForAction: () => undefined })
    if (dropped === undefined) throw new Error("expected dropped cache episode")

    expect(
      detectCacheDropEpisode(samples([90, 78]), { previous: dropped, promptForAction: () => undefined }),
    ).toBeUndefined()
  })

  test("given a recovered sharp cache drop in the recent window when detecting then it retains the drop reference", () => {
    const episode = detectCacheDropEpisode(samples([0, 90, 0, 90, 90, 90, 100]), {
      promptForAction: () => undefined,
    })

    expect(episode).toMatchObject({ stepID: "step-2", cachePercent: 0, dropPercentagePoints: 45 })
  })

  test("given a prior drop episode outside the latest thirty samples when detecting then it does not attribute the current sample", () => {
    const samplesWithExpiredEpisode = [...samples([90, 40]), ...samples(Array.from({ length: 29 }, () => 80))]

    expect(detectCacheDropEpisode(samplesWithExpiredEpisode, { promptForAction: () => undefined })).toBeUndefined()
  })
})

function samples(
  percentages: readonly (number | undefined)[],
  actionIDs: readonly (string | undefined)[] = [],
  writes: readonly [number, number] = [0, 0],
  offsets: readonly [number, number] = [1, 0],
): readonly CacheSample[] {
  const currentTime = Date.parse("2026-07-16T12:00:00.000Z")
  return percentages.map((percentage, index) => {
    const isCurrent = index === percentages.length - 1
    const write = isCurrent ? writes[1] : writes[0]
    const offset = isCurrent ? offsets[1] : offsets[0]
    const read = percentage ?? 0
    const input = percentage === undefined ? 100 : 100 - percentage
    return {
      sessionID: "session-a",
      stepID: `step-${index}`,
      actionID: actionIDs[index] ?? (isCurrent ? "user-current" : "user-baseline"),
      completedAt: new Date(currentTime - offset * 60_000).toISOString(),
      tokens: {
        input,
        output: 0,
        reasoning: 0,
        cache: percentage === undefined ? undefined : { read, write },
      },
    }
  })
}
