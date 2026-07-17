import type { CacheScouterMessagePart, CacheStepEndedEvent, TuiApi } from "../src/opencode-tui.js"

export type FakeKv = TuiApi["kv"] & {
  readonly store: Map<string, unknown>
}

export type FakeApi = TuiApi & {
  readonly emit: (event: CacheStepEndedEvent) => void
  readonly dispose: () => void
}

type CapturedFrame = {
  readonly lines: ReadonlyArray<{
    readonly spans: ReadonlyArray<{
      readonly text: string
    }>
  }>
}

export function frameText(frame: CapturedFrame): string {
  return frame.lines.map((line) => line.spans.map((span) => span.text).join("")).join("\n")
}

export function fakeApi(
  options: {
    readonly kv?: TuiApi["kv"]
    readonly messages?: ReadonlyArray<ReturnType<TuiApi["state"]["session"]["messages"]>[number]>
    readonly parts?: Readonly<Record<string, ReadonlyArray<CacheScouterMessagePart>>>
    readonly captureSlots?: (slots: Parameters<TuiApi["slots"]["register"]>[0]["slots"]) => void
    readonly requestRender?: () => void
    readonly slots?: Pick<TuiApi["slots"], "register">
  } = {},
): FakeApi {
  let handler = (_event: CacheStepEndedEvent) => {}
  let disposeHandler = () => {}
  const lifecycleController = new AbortController()

  return {
    kv: options.kv ?? fakeKv(),
    state: {
      session: {
        messages() {
          return options.messages ?? []
        },
      },
      part(messageID) {
        return options.parts?.[messageID] ?? []
      },
    },
    event: {
      on(_type, next) {
        handler = next
        return () => {
          handler = () => {}
        }
      },
    },
    lifecycle: {
      signal: lifecycleController.signal,
      onDispose(next) {
        disposeHandler = next
        return () => {
          disposeHandler = () => {}
        }
      },
    },
    slots: {
      register(plugin) {
        if (options.slots !== undefined) {
          return options.slots.register(plugin)
        }

        options.captureSlots?.(plugin.slots)
        return "cache-scouter-slot"
      },
    },
    ...(options.requestRender === undefined
      ? {}
      : {
          renderer: {
            requestRender: options.requestRender,
          },
        }),
    emit(event) {
      handler(event)
    },
    dispose() {
      disposeHandler()
    },
  }
}

export function throwingKv(message: string): TuiApi["kv"] {
  return {
    ready: true,
    get() {
      throw new Error(message)
    },
    set() {
      throw new Error(message)
    },
  }
}

export function fakeKv(): FakeKv {
  const store = new Map<string, unknown>()
  return {
    ready: true,
    store,
    get<Value = unknown>(key: string, fallback?: Value): Value {
      if (!store.has(key)) return fallback as Value
      return store.get(key) as Value
    },
    set(key: string, value: unknown) {
      store.set(key, value)
    },
  }
}
