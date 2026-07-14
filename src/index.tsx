import type { JSX } from "@opentui/solid"
import { createSignal } from "solid-js"
import { logBoundaryError, safeDispose, safeRun } from "./plugin-boundary.js"
import { renderSidebarContent } from "./render.js"
import { sampleForStepEndedEvent, readSessionSamples } from "./session-samples.js"
import { appendSample } from "./storage.js"
import type { CacheStepEndedEvent, TuiApi, TuiPluginModule } from "./opencode-tui.js"

export type CacheScouterClock = {
  readonly now: () => Date
}

export type CacheScouterRuntime = {
  readonly clock?: CacheScouterClock
}

export function registerCacheScouter(api: TuiApi, runtime: CacheScouterRuntime = {}): () => void {
  const clock = runtime.clock ?? systemClock
  const [revision, setRevision] = createSignal(0)
  const cleanups: Array<() => void> = []
  let disposed = false
  let unregisterLifecycle: (() => void) | undefined

  const dispose = (unregister: boolean): void => {
    if (disposed) return
    disposed = true
    for (const cleanup of cleanups.reverse()) cleanup()
    if (unregister && unregisterLifecycle !== undefined) {
      const remove = unregisterLifecycle
      unregisterLifecycle = undefined
      safeDispose("lifecycle.onDispose", remove)
    }
  }

  registerEvent(api, cleanups, setRevision)
  registerSlot(api, clock, revision)

  try {
    unregisterLifecycle = api.lifecycle.onDispose(() => dispose(false))
  } catch (error: unknown) {
    // no-excuse-ok: catch — plugin boundary isolates host lifecycle failures
    logBoundaryError("setup.lifecycle.onDispose", error)
  }

  return () => dispose(true)
}

export async function cacheScouterPlugin(api: TuiApi): Promise<void> {
  try {
    registerCacheScouter(api)
  } catch (error: unknown) {
    // no-excuse-ok: catch — plugin entrypoint must not crash the host
    logBoundaryError("setup.plugin", error)
  }
}

export const plugin = {
  id: "cache-scouter",
  tui: cacheScouterPlugin,
} satisfies TuiPluginModule

export { plugin as default }

const systemClock: CacheScouterClock = { now: () => new Date() }

function registerEvent(
  api: TuiApi,
  cleanups: Array<() => void>,
  setRevision: (revision: number | ((previous: number) => number)) => number,
): void {
  try {
    const offEvent = api.event.on("session.next.step.ended", (event) => {
      safeRun("event.session.next.step.ended", () => recordStepEndedEvent(api, event, setRevision))
    })
    cleanups.push(() => safeDispose("event.session.next.step.ended", offEvent))
  } catch (error: unknown) {
    // no-excuse-ok: catch — plugin boundary isolates host event registration failures
    logBoundaryError("setup.event.on", error)
  }
}

function registerSlot(api: TuiApi, clock: CacheScouterClock, revision: () => number): void {
  try {
    api.slots.register({
      order: 220,
      slots: {
        sidebar_content(_context, { session_id }) {
          return <CacheScouterSidebar api={api} sessionID={session_id} clock={clock} revision={revision} />
        },
      },
    })
    api.renderer?.requestRender()
  } catch (error: unknown) {
    // no-excuse-ok: catch — plugin boundary isolates host slot registration failures
    logBoundaryError("setup.slots.register", error)
  }
}

function CacheScouterSidebar(props: {
  readonly api: TuiApi
  readonly sessionID: string
  readonly clock: CacheScouterClock
  readonly revision: () => number
}): JSX.Element | null {
  return safeSidebarSlot("slot.sidebar_content", props.revision, () =>
    renderSidebarContent(
      readSessionSamples(props.api.kv, props.sessionID, props.api.state.session.messages(props.sessionID)),
      props.clock.now(),
    ),
  )
}

function recordStepEndedEvent(
  api: TuiApi,
  event: CacheStepEndedEvent,
  setRevision: (revision: number | ((previous: number) => number)) => number,
): void {
  const sample = sampleForStepEndedEvent(event, api.state.session.messages(eventSessionID(event)))
  appendSample(api.kv, sample)
  setRevision((previous) => previous + 1)
  api.renderer?.requestRender()
}

function eventSessionID(event: CacheStepEndedEvent): string {
  const payload = event.data ?? event.properties
  if (payload === undefined) throw new Error("Missing session.next.step.ended payload")
  return payload.sessionID
}

function safeSidebarSlot(scope: string, revision: () => number, render: () => string): JSX.Element | null {
  try {
    return (
      <box flexShrink={0} flexDirection="column">
        {() => {
          revision()
          return render()
            .split("\n")
            .map((line) => <text>{line}</text>)
        }}
      </box>
    )
  } catch (error: unknown) {
    // no-excuse-ok: catch — slot failure must not crash the host renderer
    logBoundaryError(scope, error)
    return null
  }
}
