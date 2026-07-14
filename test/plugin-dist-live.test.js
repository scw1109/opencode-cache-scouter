import { describe, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { registerCacheScouter } from "../dist/index.js"
import { fakeApi, frameText } from "./plugin-test-helpers.js"

describe("cache scouter built plugin live session state", () => {
  test("given a mounted built sidebar when a step-ended event is emitted then the same renderer shows the current timestamp and metrics", async () => {
    let sidebar
    const api = fakeApi({
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    if (sidebar === undefined) throw new Error("slot callback was not registered")

    const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width: 50, height: 12 })
    try {
      await setup.renderOnce()
      expect(frameText(setup.captureSpans())).toContain("Current step · --")

      api.emit({
        type: "session.next.step.ended",
        properties: {
          sessionID: "session-a",
          assistantMessageID: "step-a",
          timestamp: "2026-07-13T14:00:00.000Z",
          finish: "stop",
          cost: 0,
          tokens: { input: 40, output: 10, reasoning: 5, cache: { read: 60, write: 5 } },
        },
      })
      await setup.flush()

      const text = frameText(setup.captureSpans())
      expect(text).toContain("Current step · Jul 13, 14:00Z")
      expect(text).toContain("context     105")
    } finally {
      setup.renderer.destroy()
    }
  })
})
