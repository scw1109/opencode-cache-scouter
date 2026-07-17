import { describe, expect, test } from "bun:test"
import { registerCacheScouter } from "../src/index.js"
import type { TuiApi } from "../src/opencode-tui.js"

describe("cache scouter host plugin contract", () => {
  test("given host slot registration when registering then only the sidebar slot is registered at order 220 without carrying an id", () => {
    let registered: Parameters<TuiApi["slots"]["register"]>[0] | undefined

    registerCacheScouter({
      kv: {
        ready: true,
        get<Value = unknown>(_key: string, fallback?: Value): Value {
          if (fallback === undefined) throw new Error("fake kv requires a fallback")
          return fallback
        },
        set() {},
      },
      state: {
        session: {
          messages() {
            return []
          },
        },
        part() {
          return []
        },
      },
      event: {
        on() {
          return () => {}
        },
      },
      lifecycle: {
        signal: new AbortController().signal,
        onDispose() {
          return () => {}
        },
      },
      slots: {
        register(plugin) {
          registered = plugin
          return "cache-scouter-slot"
        },
      },
    })

    expect(registered?.id).toBeUndefined()
    expect(registered?.order).toBe(220)
    expect(registered?.slots.sidebar_content).toBeFunction()
    expect(registered?.slots.session_prompt_right).toBeUndefined()
  })

  test("given host renderer when registering slots then cache scouter requests a render", () => {
    let renderRequests = 0

    registerCacheScouter({
      kv: {
        ready: true,
        get<Value = unknown>(_key: string, fallback?: Value): Value {
          if (fallback === undefined) throw new Error("fake kv requires a fallback")
          return fallback
        },
        set() {},
      },
      state: {
        session: {
          messages() {
            return []
          },
        },
        part() {
          return []
        },
      },
      event: {
        on() {
          return () => {}
        },
      },
      lifecycle: {
        signal: new AbortController().signal,
        onDispose() {
          return () => {}
        },
      },
      slots: {
        register() {
          return "cache-scouter-slot"
        },
      },
      renderer: {
        requestRender() {
          renderRequests += 1
        },
      },
    })

    expect(renderRequests).toBe(1)
  })
})
