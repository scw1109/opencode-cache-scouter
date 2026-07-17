import { describe, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { registerCacheScouter } from "../src/index.js"
import { sessionKey } from "../src/storage.js"
import { fakeApi, fakeKv, frameText } from "./plugin-test-helpers.js"
import type { CacheScouterSlot, CacheStepEndedEvent } from "../src/opencode-tui.js"

describe("cache scouter cache-drop rendering", () => {
  test("given a cache drop when the host does not expose message parts then it renders unattributed guidance in fitting rows", async () => {
    for (const width of [50, 19]) {
      let sidebar: CacheScouterSlot | undefined
      const api = fakeApi({
        messages: dropMessages(),
        captureSlots(slots) {
          sidebar = slots.sidebar_content
        },
      })

      registerCacheScouter(api)
      if (sidebar === undefined) throw new Error("sidebar slot callback was not registered")

      const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width, height: 24 })
      try {
        await setup.renderOnce()
        const text = frameText(setup.captureSpans())

        expect(text).toContain("Cache drop")
        expect(normalizeFrameText(text)).toContain("Cache appears to be rebuilding.")
        expect(text.split("\n").every((line) => line.length <= width)).toBe(true)
      } finally {
        setup.renderer.destroy()
      }
    }
  })

  test("given an unresolved action at a cache drop when rendering then it presents normal guidance", async () => {
    let sidebar: CacheScouterSlot | undefined
    const api = fakeApi({
      messages: dropMessages("missing-user", 0),
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    if (sidebar === undefined) throw new Error("sidebar slot callback was not registered")

    const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width: 50, height: 24 })
    try {
      await setup.renderOnce()
      const text = frameText(setup.captureSpans())

      expect(text).toContain("Cache drop")
      expect(normalizeFrameText(text)).toContain("Cache may have expired, rebuilt, or been reset.")
    } finally {
      setup.renderer.destroy()
    }
  })

  test("given an unattributed prompt cache drop when persisting through the plugin then stored samples exclude its preview", async () => {
    let sidebar: CacheScouterSlot | undefined
    const kv = fakeKv()
    const api = fakeApi({
      kv,
      messages: dropMessages(),
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    api.emit(stepEvent("step-warm", "2026-07-16T11:59:00.000Z", 10, 90, 0))
    api.emit(stepEvent("step-drop", "2026-07-16T12:00:00.000Z", 60, 40, 100))

    expect(kv.store.get(sessionKey("session-a"))).toEqual([
      storedSample("step-warm", "user-warm", "2026-07-16T11:59:00.000Z", 10, 90, 0),
      storedSample("step-drop", "user-drop", "2026-07-16T12:00:00.000Z", 60, 40, 100),
    ])

    if (sidebar === undefined) throw new Error("sidebar slot callback was not registered")
    const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width: 50, height: 24 })
    try {
      await setup.renderOnce()
      expect(normalizeFrameText(frameText(setup.captureSpans()))).toContain("Cache appears to be rebuilding.")
    } finally {
      setup.renderer.destroy()
    }
  })

  test("given a recovered sharp cache drop when rendering then it retains a cache-drop reference in the sidebar", async () => {
    let sidebar: CacheScouterSlot | undefined
    const api = fakeApi({
      messages: recoveredDropMessages(),
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    if (sidebar === undefined) throw new Error("sidebar slot callback was not registered")

    const width = 50
    const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width, height: 24 })
    try {
      await setup.renderOnce()
      const text = frameText(setup.captureSpans())

      expect(text).toContain("lowest      0%")
      expect(text).toContain("Cache drop")
      expect(text.split("\n").every((line) => line.length <= width)).toBe(true)
    } finally {
      setup.renderer.destroy()
    }
  })
})

function dropMessages(parentID = "user-drop", dropWrite = 100) {
  return [
    { id: "user-warm", role: "user", time: {} },
    {
      id: "step-warm",
      parentID: parentID === "missing-user" ? parentID : "user-warm",
      role: "assistant",
      time: { completed: Date.parse("2026-07-16T11:59:00.000Z") },
      tokens: { input: 10, output: 0, reasoning: 0, cache: { read: 90, write: 0 } },
    },
    { id: "user-drop", role: "user", time: {} },
    {
      id: "step-drop",
      parentID,
      role: "assistant",
      time: { completed: Date.parse("2026-07-16T12:00:00.000Z") },
      tokens: { input: 60, output: 0, reasoning: 0, cache: { read: 40, write: dropWrite } },
    },
  ]
}

function recoveredDropMessages() {
  const percentages = [0, 90, 0, 90, 90, 90, 100]
  const start = Date.parse("2026-07-16T12:00:00.000Z")
  return percentages.flatMap((percentage, index) => {
    const userID = `user-${index}`
    return [
      { id: userID, role: "user", time: {} },
      {
        id: `step-${index}`,
        parentID: userID,
        role: "assistant",
        time: { completed: start + index * 60_000 },
        tokens: { input: 100 - percentage, output: 0, reasoning: 0, cache: { read: percentage, write: 0 } },
      },
    ]
  })
}

function stepEvent(stepID: string, timestamp: string, input: number, read: number, write: number): CacheStepEndedEvent {
  return {
    type: "session.next.step.ended",
    properties: {
      sessionID: "session-a",
      assistantMessageID: stepID,
      timestamp,
      finish: "stop",
      cost: 0,
      tokens: { input, output: 0, reasoning: 0, cache: { read, write } },
    },
  }
}

function storedSample(
  stepID: string,
  actionID: string,
  completedAt: string,
  input: number,
  read: number,
  write: number,
) {
  return {
    sessionID: "session-a",
    stepID,
    completedAt,
    actionID,
    tokens: { input, output: 0, reasoning: 0, cache: { read, write } },
  }
}

function normalizeFrameText(value: string): string {
  return value.replace(/\s+/g, " ").trim()
}
