import { describe, expect, spyOn, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { registerCacheScouter } from "../src/index.js"
import { readSamples } from "../src/storage.js"
import { fakeApi, fakeKv, frameText } from "./plugin-test-helpers.js"
import type { CacheScouterSlot } from "../src/opencode-tui.js"

describe("cache scouter controls and lifecycle", () => {
  test("given Cache Scouter registration when initialized then it does not access or register keymap commands", () => {
    let keymapAccesses = 0
    const api = new Proxy(fakeApi(), {
      get(target, property, receiver) {
        if (property === "keymap") keymapAccesses += 1
        return Reflect.get(target, property, receiver)
      },
    })
    const cleanup = registerCacheScouter(api)

    try {
      expect(keymapAccesses).toBe(0)
    } finally {
      cleanup()
    }
  })

  test("given a rendered sidebar when its header is pressed then its frame and repaint count remain unchanged", async () => {
    let sidebar: CacheScouterSlot | undefined
    let renders = 0
    const api = fakeApi({
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
      requestRender() {
        renders += 1
      },
    })
    const cleanup = registerCacheScouter(api)
    if (sidebar === undefined) throw new Error("sidebar slot callback was not registered")

    const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width: 50, height: 12 })
    try {
      await setup.renderOnce()
      const initialFrame = frameText(setup.captureSpans())

      await setup.mockMouse.pressDown(0, 0)
      await setup.flush()

      expect(frameText(setup.captureSpans())).toBe(initialFrame)
      expect(renders).toBe(1)
    } finally {
      cleanup()
      setup.renderer.destroy()
    }
  })

  test("given a legacy collapsed preference when the sidebar renders then the full expanded sidebar remains visible", async () => {
    let sidebar: CacheScouterSlot | undefined
    const kv = fakeKv()
    kv.set("cache-scouter:v1:preference:collapsed", true)
    const api = fakeApi({
      kv,
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })
    const cleanup = registerCacheScouter(api)
    if (sidebar === undefined) throw new Error("sidebar slot callback was not registered")

    const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width: 50, height: 12 })
    try {
      await setup.renderOnce()
      const frame = frameText(setup.captureSpans())

      expect(frame.split("\n")[0]?.trim()).toBe("Cache Scouter")
      expect(frame).not.toContain("▼")
      expect(frame).not.toContain("▶")
      expect(frame).toContain("Current step")
      expect(frame).toContain("User action")
    } finally {
      cleanup()
      setup.renderer.destroy()
    }
  })

  test("given a mounted sidebar when it renders then no periodic timer is scheduled", async () => {
    let sidebar: CacheScouterSlot | undefined
    const timer = spyOn(globalThis, "setInterval")
    const api = fakeApi({
      messages: [
        {
          id: "step-a",
          role: "assistant",
          time: { completed: Date.parse("2026-07-08T12:00:00.000Z") },
          tokens: { input: 10, output: 2, reasoning: 1, cache: { read: 20, write: 0 } },
        },
      ],
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })
    const cleanup = registerCacheScouter(api)

    if (sidebar === undefined) throw new Error("sidebar slot callback was not registered")
    const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width: 50, height: 12 })
    try {
      await setup.renderOnce()
      expect(timer).not.toHaveBeenCalled()
    } finally {
      timer.mockRestore()
      cleanup()
      setup.renderer.destroy()
    }
  })

  test("given an ended event with live user identity when recorded then its persisted sample contains the user action ID and redraws immediately", () => {
    const kv = fakeKv()
    let renders = 0
    const api = fakeApi({
      kv,
      messages: [
        { id: "user-a", role: "user", time: {} },
        {
          id: "step-a",
          parentID: "user-a",
          role: "assistant",
          time: { completed: Date.parse("2026-07-08T12:00:00.000Z") },
          tokens: { input: 10, output: 2, reasoning: 1, cache: { read: 20, write: 0 } },
        },
      ],
      requestRender() {
        renders += 1
      },
    })
    registerCacheScouter(api)

    api.emit({
      type: "session.next.step.ended",
      properties: {
        sessionID: "session-a",
        assistantMessageID: "step-a",
        timestamp: "2026-07-08T12:00:00.000Z",
        finish: "stop",
        cost: 0,
        tokens: { input: 10, output: 2, reasoning: 1, cache: { read: 20, write: 0 } },
      },
    })

    expect(readSamples(kv, "session-a")[0]?.actionID).toBe("user-a")
    expect(renders).toBe(2)
  })
})
