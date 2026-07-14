import { describe, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { registerCacheScouter } from "../src/index.js"
import { fakeApi } from "./plugin-test-helpers.js"
import type { CacheScouterSlot } from "../src/opencode-tui.js"

describe("cache scouter OpenTUI rendering", () => {
  test("given sidebar slot output when rendered by OpenTUI then it does not create orphan text", async () => {
    let sidebar: CacheScouterSlot | undefined
    const api = fakeApi({
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    if (sidebar === undefined) {
      throw new Error("slot callback was not registered")
    }

    const setup = await testRender(() => sidebar?.({}, { session_id: "session-a" }) ?? null, { width: 50, height: 12 })
    try {
      await setup.renderOnce()
      const frame = setup.captureSpans()
      expect(frame.lines.some((line) => line.spans.some((span) => span.text.includes("Cache Scouter")))).toBe(true)
    } finally {
      setup.renderer.destroy()
    }
  })

  test("given normal and narrow OpenTUI frames when rendering then expanded sections remain visible without disclosure chevrons", async () => {
    let sidebar: CacheScouterSlot | undefined
    const api = fakeApi({
      messages: [
        { id: "user-a", role: "user", time: {} },
        {
          id: "step-a",
          parentID: "user-a",
          role: "assistant",
          time: { completed: Date.parse("2026-07-08T12:00:00.000Z") },
          tokens: { input: 40, output: 10, reasoning: 5, cache: { read: 60, write: 5 } },
        },
      ],
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    if (sidebar === undefined) throw new Error("sidebar slot callback was not registered")

    await assertFrame(sidebar, 50, "Step trend · last 30")
    await assertFrame(sidebar, 20, "Step trend")
  })
})

async function assertFrame(sidebar: CacheScouterSlot, width: number, trend: string): Promise<void> {
  const setup = await testRender(() => sidebar({}, { session_id: "session-a" }), { width, height: 12 })
  try {
    await setup.renderOnce()
    const text = setup
      .captureSpans()
      .lines.map((line) => line.spans.map((span) => span.text).join(""))
      .join("\n")
    expect(text).toMatch(/^Cache Scouter\s*$/m)
    expect(text).toContain("Current step")
    expect(text).toContain(trend)
    expect(text).toContain("User action")
    expect(text).not.toMatch(/[▼▶]/)
    expect(text).not.toContain("Last 5 Actions")
  } finally {
    setup.renderer.destroy()
  }
}
