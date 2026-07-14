import { describe, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { cacheScouterPlugin, registerCacheScouter } from "../src/index.js"
import { readSamples } from "../src/storage.js"
import { fakeApi, fakeKv, frameText, throwingKv } from "./plugin-test-helpers.js"
import type { CacheScouterSlot } from "../src/opencode-tui.js"

describe("cache scouter plugin registration", () => {
  test("given real-shaped slot registration when rendering then the sidebar reads session props", async () => {
    let sidebar: CacheScouterSlot | undefined
    const kv = fakeKv()
    const api = fakeApi({
      kv,
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    const cleanup = registerCacheScouter(api)
    api.emit({
      type: "session.next.step.ended",
      properties: {
        sessionID: "session-a",
        assistantMessageID: "step-a",
        timestamp: "2026-07-08T12:00:00.000Z",
        finish: "stop",
        cost: 0,
        tokens: { input: 40, output: 10, reasoning: 5, cache: { read: 60, write: 0 } },
      },
    })

    if (sidebar === undefined) {
      throw new Error("sidebar slot callback was not registered")
    }

    const sidebarSetup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, {
      width: 50,
      height: 12,
    })
    try {
      await sidebarSetup.renderOnce()
      expect(frameText(sidebarSetup.captureSpans())).toContain("context     100")
    } finally {
      sidebarSetup.renderer.destroy()
    }

    expect(cleanup).not.toThrow()
  })

  test("given a slot read failure when OpenTUI renders then the failure is logged and the slot stays empty", async () => {
    let sidebar: CacheScouterSlot | undefined
    const errors: string[] = []
    const originalError = console.error
    console.error = (...args: unknown[]) => {
      errors.push(args.map((value) => String(value)).join(" "))
    }

    try {
      const api = fakeApi({
        kv: throwingKv("slot read failed"),
        captureSlots(slots) {
          sidebar = slots.sidebar_content
          return "cache-scouter-slot"
        },
      })

      registerCacheScouter(api)
      if (sidebar === undefined) {
        throw new Error("slot callback was not registered")
      }

      const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, {
        width: 50,
        height: 12,
      })
      try {
        await setup.renderOnce()
        expect(frameText(setup.captureSpans()).trim()).toBe("")
      } finally {
        setup.renderer.destroy()
      }

      expect(errors[0]).toContain("[cache-scouter] slot.sidebar_content: slot read failed")
    } finally {
      console.error = originalError
    }
  })

  test("given upstream live event data when a step ends then the sample is stored and the TUI redraws", () => {
    let renderCount = 0
    const kv = fakeKv()
    const api = fakeApi({
      kv,
      requestRender() {
        renderCount += 1
      },
    })

    registerCacheScouter(api)
    expect(renderCount).toBe(1)

    api.emit({
      type: "session.next.step.ended",
      data: {
        sessionID: "session-a",
        assistantMessageID: "step-a",
        timestamp: "2026-07-08T12:00:00.000Z",
        finish: "stop",
        cost: 0,
        tokens: { input: 40, output: 10, reasoning: 5, cache: { read: 60, write: 0 } },
      },
    } as const)

    expect(readSamples(kv, "session-a").length).toBe(1)
    expect(renderCount).toBe(2)
  })

  test("given an event handler failure when a step ends then the failure is logged and does not throw", () => {
    const errors: string[] = []
    const originalError = console.error
    console.error = (...args: unknown[]) => {
      errors.push(args.map((value) => String(value)).join(" "))
    }

    try {
      const api = fakeApi({
        kv: throwingKv("event write failed"),
      })

      const cleanup = registerCacheScouter(api)

      expect(() => {
        api.emit({
          type: "session.next.step.ended",
          properties: {
            sessionID: "session-a",
            assistantMessageID: "step-a",
            timestamp: "2026-07-08T12:00:00.000Z",
            finish: "stop",
            cost: 0,
            tokens: { input: 40, output: 10, reasoning: 5, cache: { read: 60, write: 0 } },
          },
        })
      }).not.toThrow()

      expect(errors[0]).toContain("[cache-scouter] event.session.next.step.ended: event write failed")
      expect(cleanup).not.toThrow()
    } finally {
      console.error = originalError
    }
  })

  test("given setup registration failure when the plugin initializes then the failure is logged and resolves", async () => {
    const errors: string[] = []
    const originalError = console.error
    console.error = (...args: unknown[]) => {
      errors.push(args.map((value) => String(value)).join(" "))
    }

    try {
      const api = fakeApi({
        slots: {
          register() {
            throw new Error("slots unavailable")
          },
        },
      })

      await cacheScouterPlugin(api)
      expect(errors[0]).toContain("[cache-scouter] setup.slots.register: slots unavailable")
    } finally {
      console.error = originalError
    }
  })

  test("given event subscription when plugin cleanup runs then the event listener is disposed", () => {
    const kv = fakeKv()
    const api = fakeApi({ kv })
    const cleanup = registerCacheScouter(api)

    const baseEvent = {
      type: "session.next.step.ended",
      properties: {
        sessionID: "session-a",
        timestamp: "2026-07-08T12:00:00.000Z",
        finish: "stop",
        cost: 0,
        tokens: { input: 40, output: 10, reasoning: 5, cache: { read: 60, write: 0 } },
      },
    } as const

    api.emit({ ...baseEvent, properties: { ...baseEvent.properties, assistantMessageID: "step-a" } })
    expect(readSamples(kv, "session-a").length).toBe(1)

    cleanup()
    api.emit({ ...baseEvent, properties: { ...baseEvent.properties, assistantMessageID: "step-b" } })
    expect(readSamples(kv, "session-a").length).toBe(1)
  })
})
