import { describe, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { registerCacheScouter } from "../src/index.js"
import { fakeApi, frameText } from "./plugin-test-helpers.js"
import type { CacheScouterMessage, CacheScouterSlot } from "../src/opencode-tui.js"

describe("cache scouter live session state", () => {
  test("given a mounted sidebar when a step-ended event is emitted then the same renderer shows the current timestamp and metrics", async () => {
    let sidebar: CacheScouterSlot | undefined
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

  test("given live completed assistant tokens when rendering sidebar then current cache data is shown without waiting for KV", async () => {
    let sidebar: CacheScouterSlot | undefined
    const messages: CacheScouterMessage[] = []
    const api = fakeApi({
      messages,
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    if (sidebar === undefined) {
      throw new Error("slot callback was not registered")
    }

    const emptySetup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, {
      width: 50,
      height: 12,
    })
    try {
      await emptySetup.renderOnce()
      expect(frameText(emptySetup.captureSpans())).toContain("No completed samples yet.")
    } finally {
      emptySetup.renderer.destroy()
    }

    messages.push({
      id: "message-live",
      role: "assistant",
      time: { created: Date.parse("2026-07-08T11:59:00.000Z"), completed: Date.parse("2026-07-08T12:00:00.000Z") },
      tokens: { input: 40, output: 10, reasoning: 5, cache: { read: 60, write: 5 } },
    })

    const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width: 50, height: 12 })
    try {
      await setup.renderOnce()
      const text = frameText(setup.captureSpans())
      expect(text).toMatch(/^Cache Scouter\s*$/m)
      expect(text).toContain("context     105")
      expect(text).toContain("█  60%")
      expect(text).not.toContain("No completed samples yet.")
    } finally {
      setup.renderer.destroy()
    }
  })

  test("given completed assistant messages missing an id or tokens when rendering sidebar then they are ignored", async () => {
    let sidebar: CacheScouterSlot | undefined
    const completed = Date.parse("2026-07-08T12:00:00.000Z")
    const api = fakeApi({
      messages: [
        {
          role: "assistant",
          time: { completed },
          tokens: { input: 40, output: 10, reasoning: 5, cache: { read: 60, write: 5 } },
        },
        {
          id: "message-without-tokens",
          role: "assistant",
          time: { completed },
        },
      ],
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    if (sidebar === undefined) throw new Error("slot callback was not registered")

    const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width: 50, height: 12 })
    try {
      await setup.renderOnce()
      const text = frameText(setup.captureSpans())
      expect(text).toMatch(/^Cache Scouter\s*$/m)
      expect(text).toContain("No completed samples yet.")
    } finally {
      setup.renderer.destroy()
    }
  })

  test("given a completed user message when rendering sidebar then it is ignored", async () => {
    let sidebar: CacheScouterSlot | undefined
    const api = fakeApi({
      messages: [
        {
          id: "message-user",
          role: "user",
          time: { created: Date.parse("2026-07-08T11:59:00.000Z"), completed: Date.parse("2026-07-08T12:00:00.000Z") },
          tokens: { input: 40, output: 10, reasoning: 5, cache: { read: 60, write: 5 } },
        },
      ],
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    if (sidebar === undefined) throw new Error("slot callback was not registered")

    const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width: 50, height: 12 })
    try {
      await setup.renderOnce()
      const text = frameText(setup.captureSpans())
      expect(text).toMatch(/^Cache Scouter\s*$/m)
      expect(text).toContain("No completed samples yet.")
    } finally {
      setup.renderer.destroy()
    }
  })

  test("given an incomplete assistant message when rendering sidebar then it is ignored", async () => {
    let sidebar: CacheScouterSlot | undefined
    const api = fakeApi({
      messages: [
        {
          id: "message-incomplete",
          role: "assistant",
          time: { created: Date.parse("2026-07-08T11:59:00.000Z") },
          tokens: { input: 40, output: 10, reasoning: 5, cache: { read: 60, write: 5 } },
        },
      ],
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    if (sidebar === undefined) throw new Error("slot callback was not registered")

    const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width: 50, height: 12 })
    try {
      await setup.renderOnce()
      const text = frameText(setup.captureSpans())
      expect(text).toMatch(/^Cache Scouter\s*$/m)
      expect(text).toContain("No completed samples yet.")
    } finally {
      setup.renderer.destroy()
    }
  })
})
