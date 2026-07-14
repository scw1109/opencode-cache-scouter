import { describe, expect, test } from "bun:test"
import { aggregateUserActions, associateSamplesWithUserActions } from "../src/actions.js"
import type { CacheSample } from "../src/metrics.js"

describe("user actions", () => {
  test("given multiple assistant steps for one user message when aggregating then token classes stay separate and known cache is summed", () => {
    const samples = associateSamplesWithUserActions(
      [sample("step-a", 10, 2, 3, { read: 5, write: 1 }), sample("step-b", 20, 4, 6, undefined)],
      [user("user-a"), assistant("step-a", "user-a"), assistant("step-b", "user-a")],
    )

    const actions = aggregateUserActions(samples)

    expect(actions).toEqual([
      {
        actionID: "user-a",
        input: 30,
        output: 6,
        reasoning: 9,
        cache: { read: 5, write: 1, readTelemetry: "partial", writeTelemetry: "partial" },
        steps: 2,
        completedAt: "2026-07-10T12:00:00.000Z",
      },
    ])
  })

  test("given consecutive user messages when associating assistant samples then each action stays separate", () => {
    const samples = associateSamplesWithUserActions(
      [sample("step-a", 1, 0, 0, { read: 1, write: 0 }), sample("step-b", 2, 0, 0, { read: 2, write: 0 })],
      [user("user-a"), assistant("step-a"), user("user-b"), assistant("step-b")],
    )

    const actions = aggregateUserActions(samples)

    expect(actions.map((action) => action.actionID)).toEqual(["user-a", "user-b"])
  })

  test("given a verified assistant parent when associating then it wins over the nearest preceding user", () => {
    const samples = associateSamplesWithUserActions(
      [sample("step-a", 1, 0, 0, { read: 1, write: 0 })],
      [user("user-a"), user("user-b"), assistant("step-a", "user-a")],
    )

    expect(samples[0]?.actionID).toBe("user-a")
  })

  test("given an unknown assistant parent when associating then the sample remains unresolved", () => {
    const samples = associateSamplesWithUserActions(
      [sample("step-a", 1, 0, 0, { read: 1, write: 0 })],
      [user("user-a"), assistant("step-a", "missing-user")],
    )

    expect(samples[0]?.actionID).toBeUndefined()
  })

  test("given interleaved action completions when aggregating then actions are ordered by latest completion", () => {
    const actions = aggregateUserActions([
      { ...sample("a-1", 1, 0, 0, { read: 0, write: 0 }), actionID: "a", completedAt: "2026-07-10T12:01:00.000Z" },
      { ...sample("b-1", 1, 0, 0, { read: 0, write: 0 }), actionID: "b", completedAt: "2026-07-10T12:02:00.000Z" },
      { ...sample("a-2", 1, 0, 0, { read: 0, write: 0 }), actionID: "a", completedAt: "2026-07-10T12:03:00.000Z" },
    ])

    expect(actions.map((action) => action.actionID)).toEqual(["b", "a"])
  })

  test("given overflowing action token totals when aggregating then each total saturates", () => {
    const actions = aggregateUserActions([
      {
        ...sample("a-1", Number.MAX_VALUE, Number.MAX_VALUE, Number.MAX_VALUE, {
          read: Number.MAX_VALUE,
          write: Number.MAX_VALUE,
        }),
        actionID: "a",
      },
      {
        ...sample("a-2", Number.MAX_VALUE, Number.MAX_VALUE, Number.MAX_VALUE, {
          read: Number.MAX_VALUE,
          write: Number.MAX_VALUE,
        }),
        actionID: "a",
      },
    ])

    expect(actions[0]?.input).toBe(Number.MAX_VALUE)
    expect(actions[0]?.output).toBe(Number.MAX_VALUE)
    expect(actions[0]?.reasoning).toBe(Number.MAX_VALUE)
    expect(actions[0]?.cache.read).toBe(Number.MAX_VALUE)
    expect(actions[0]?.cache.write).toBe(Number.MAX_VALUE)
  })

  test("given an assistant sample without a user parent when aggregating then it remains independent", () => {
    const actions = aggregateUserActions([
      sample("step-a", 1, 0, 0, { read: 1, write: 0 }),
      sample("step-b", 2, 0, 0, { read: 2, write: 0 }),
    ])

    expect(actions).toHaveLength(2)
    expect(actions.map((action) => action.steps)).toEqual([1, 1])
  })

  test("given later assistant steps in one user action when aggregating then the action timestamp uses the latest completion", () => {
    const actions = aggregateUserActions([
      {
        ...sample("step-a", 1, 0, 0, { read: 1, write: 0 }),
        actionID: "user-a",
        completedAt: "2026-07-10T11:50:00.000Z",
      },
      {
        ...sample("step-b", 2, 0, 0, { read: 2, write: 0 }),
        actionID: "user-a",
        completedAt: "2026-07-10T11:58:00.000Z",
      },
    ])

    expect(actions[0]?.completedAt).toBe("2026-07-10T11:58:00.000Z")
  })
})

function sample(
  stepID: string,
  input: number,
  output: number,
  reasoning: number,
  cache: CacheSample["tokens"]["cache"],
): CacheSample {
  return {
    sessionID: "session",
    stepID,
    completedAt: "2026-07-10T12:00:00.000Z",
    tokens: { input, output, reasoning, cache },
  }
}

type EmptyTime = Readonly<Record<string, never>>

function user(id: string): { readonly id: string; readonly role: "user"; readonly time: EmptyTime } {
  return { id, role: "user", time: {} }
}

function assistant(
  id: string,
  parentID?: string,
): { readonly id: string; readonly role: "assistant"; readonly parentID?: string; readonly time: EmptyTime } {
  return parentID === undefined ? { id, role: "assistant", time: {} } : { id, role: "assistant", parentID, time: {} }
}
