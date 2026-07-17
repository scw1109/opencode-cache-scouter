import { describe, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { registerCacheScouter } from "../src/index.js"
import { sessionKey } from "../src/storage.js"
import { fakeApi, fakeKv, frameText } from "./plugin-test-helpers.js"
import type { CacheScouterSlot, CacheStepEndedEvent } from "../src/opencode-tui.js"

type AssistantFixture = {
  readonly stepID: string
  readonly parentID: string
  readonly completedAt: string
  readonly input: number
  readonly read: number
  readonly write: number
}

describe("cache scouter cache-drop prompt attribution", () => {
  test("given an explicit user parent with a closer decoy and later action when rendering a cache drop then it previews the explicit parent prompt", async () => {
    let sidebar: CacheScouterSlot | undefined
    const kv = fakeKv()
    const api = fakeApi({
      kv,
      messages: explicitParentDropMessages(),
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    api.emit(stepEvent("step-warm", "2026-07-16T11:59:00.000Z", 10, 90, 0))
    api.emit(stepEvent("step-drop", "2026-07-16T12:00:00.000Z", 60, 40, 100))
    api.emit(stepEvent("step-later", "2026-07-16T12:01:00.000Z", 10, 90, 0))

    expect(JSON.stringify(kv.store.get(sessionKey("session-a")))).not.toContain("TOKEN")

    if (sidebar === undefined) throw new Error("sidebar slot callback was not registered")
    const text = await renderSidebarText(sidebar)

    expect(text).toContain("PARENT_TOKEN")
    expect(text).not.toContain("DECOY_TOKEN")
    expect(text).not.toContain("LATER_TOKEN")
  })

  test("given a cache drop without a parent when rendering then it previews the nearest preceding user prompt", async () => {
    let sidebar: CacheScouterSlot | undefined
    const kv = fakeKv()
    const api = fakeApi({
      kv,
      messages: nearestPrecedingDropMessages(),
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    api.emit(stepEvent("step-warm", "2026-07-16T11:59:00.000Z", 10, 90, 0))
    api.emit(stepEvent("step-drop", "2026-07-16T12:00:00.000Z", 60, 40, 100))

    expect(JSON.stringify(kv.store.get(sessionKey("session-a")))).not.toContain("TOKEN")

    if (sidebar === undefined) throw new Error("sidebar slot callback was not registered")
    const text = await renderSidebarText(sidebar)

    expect(text).toContain("NEAREST_TOKEN")
    expect(text).not.toContain("FAR_TOKEN")
  })

  test("given an explicit user parent with text parts when rendering a cache drop then it previews the visible text parts", async () => {
    let sidebar: CacheScouterSlot | undefined
    const api = fakeApi({
      messages: textPartDropMessages(),
      parts: {
        "user-parts": [
          { type: "text", text: "FIRST_PART_TOKEN" },
          { type: "text", text: "SYNTHETIC_PART_TOKEN", synthetic: true },
          { type: "file", text: "FILE_PART_TOKEN" },
          { type: "text", text: "SECOND_PART_TOKEN" },
        ],
      },
      captureSlots(slots) {
        sidebar = slots.sidebar_content
      },
    })

    registerCacheScouter(api)
    api.emit(stepEvent("step-warm", "2026-07-16T11:59:00.000Z", 10, 90, 0))
    api.emit(stepEvent("step-drop", "2026-07-16T12:00:00.000Z", 60, 0, 100))

    if (sidebar === undefined) throw new Error("sidebar slot callback was not registered")
    const text = await renderSidebarText(sidebar)

    expect(text).toContain("FIRST_PART_TOKEN")
    expect(text).toContain("SECOND_PART_TOKEN")
    expect(text).not.toContain("SYNTHETIC_PART_TOKEN")
    expect(text).not.toContain("FILE_PART_TOKEN")
  })
})

function explicitParentDropMessages() {
  return [
    ...warmMessages(),
    { id: "user-explicit", role: "user", text: "PARENT_TOKEN", time: {} },
    { id: "user-decoy", role: "user", text: "DECOY_TOKEN", time: {} },
    cacheDropAssistant("user-explicit"),
    { id: "user-later", role: "user", text: "LATER_TOKEN", time: {} },
    assistant({
      stepID: "step-later",
      parentID: "user-later",
      completedAt: "2026-07-16T12:01:00.000Z",
      input: 10,
      read: 90,
      write: 0,
    }),
  ]
}

function nearestPrecedingDropMessages() {
  return [
    ...warmMessages(),
    { id: "user-far", role: "user", text: "FAR_TOKEN", time: {} },
    { id: "user-nearest", role: "user", text: "NEAREST_TOKEN", time: {} },
    cacheDropAssistant(),
  ]
}

function textPartDropMessages() {
  return [...warmMessages(), { id: "user-parts", role: "user", time: {} }, cacheDropAssistant("user-parts")]
}

function warmMessages() {
  return [
    { id: "user-warm", role: "user", time: {} },
    assistant({
      stepID: "step-warm",
      parentID: "user-warm",
      completedAt: "2026-07-16T11:59:00.000Z",
      input: 10,
      read: 90,
      write: 0,
    }),
  ]
}

function cacheDropAssistant(parentID?: string) {
  return {
    id: "step-drop",
    ...(parentID === undefined ? {} : { parentID }),
    role: "assistant",
    time: { completed: Date.parse("2026-07-16T12:00:00.000Z") },
    tokens: { input: 60, output: 0, reasoning: 0, cache: { read: 40, write: 100 } },
  }
}

function assistant(fixture: AssistantFixture) {
  return {
    id: fixture.stepID,
    parentID: fixture.parentID,
    role: "assistant",
    time: { completed: Date.parse(fixture.completedAt) },
    tokens: { input: fixture.input, output: 0, reasoning: 0, cache: { read: fixture.read, write: fixture.write } },
  }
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

async function renderSidebarText(sidebar: CacheScouterSlot): Promise<string> {
  const setup = await testRender(() => sidebar({}, { session_id: "session-a" }), { width: 50, height: 24 })
  try {
    await setup.renderOnce()
    return frameText(setup.captureSpans()).replace(/\s+/g, " ").trim()
  } finally {
    setup.renderer.destroy()
  }
}
