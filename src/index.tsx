import type { JSX } from "@opentui/solid"
import { createSignal } from "solid-js"
import { detectCacheDropEpisode } from "./cache-drop.js"
import { logBoundaryError, safeDispose, safeRun } from "./plugin-boundary.js"
import { renderSidebarContent } from "./render.js"
import { sampleForStepEndedEvent, readSessionSamples } from "./session-samples.js"
import { appendSample } from "./storage.js"
import type { CacheDropEpisode } from "./cache-drop.js"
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
  const cacheDropEpisodes = new Map<string, CacheDropEpisode>()
  const cleanups: Array<() => void> = []
  let disposed = false
  let unregisterLifecycle: (() => void) | undefined

  const dispose = (unregister: boolean): void => {
    if (disposed) return
    disposed = true
    cacheDropEpisodes.clear()
    for (const cleanup of cleanups.reverse()) cleanup()
    if (unregister && unregisterLifecycle !== undefined) {
      const remove = unregisterLifecycle
      unregisterLifecycle = undefined
      safeDispose("lifecycle.onDispose", remove)
    }
  }

  registerEvent(api, cleanups, setRevision)
  registerSlot(api, { clock, revision, cacheDropEpisodes })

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

type CacheScouterSlotRuntime = {
  readonly clock: CacheScouterClock
  readonly revision: () => number
  readonly cacheDropEpisodes: Map<string, CacheDropEpisode>
}

function registerSlot(api: TuiApi, runtime: CacheScouterSlotRuntime): void {
  try {
    api.slots.register({
      order: 220,
      slots: {
        sidebar_content(_context, { session_id }) {
          return <CacheScouterSidebar api={api} sessionID={session_id} runtime={runtime} />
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
  readonly runtime: CacheScouterSlotRuntime
}): JSX.Element | null {
  return safeSidebarSlot("slot.sidebar_content", props.runtime.revision, () => {
    const messages = props.api.state.session.messages(props.sessionID)
    const samples = readSessionSamples(props.api.kv, props.sessionID, messages)
    const previousCacheDropEpisode = props.runtime.cacheDropEpisodes.get(props.sessionID)
    const cacheDropEpisode = detectCacheDropEpisode(samples, {
      ...(previousCacheDropEpisode === undefined ? {} : { previous: previousCacheDropEpisode }),
      promptForAction(actionID) {
        const userMessage = messages.find((message) => message.id === actionID && message.role === "user")
        if (userMessage?.text !== undefined) return userMessage.text
        if (userMessage === undefined) return undefined

        return props.api.state
          .part(actionID)
          .flatMap((part) =>
            part.type === "text" && part.synthetic !== true && part.text !== undefined ? [part.text] : [],
          )
          .join("\n\n")
      },
    })
    if (cacheDropEpisode === undefined) props.runtime.cacheDropEpisodes.delete(props.sessionID)
    else props.runtime.cacheDropEpisodes.set(props.sessionID, cacheDropEpisode)
    return renderSidebarContent(samples, props.runtime.clock.now(), {
      ...(cacheDropEpisode === undefined ? {} : { cacheDropEpisode }),
    })
  })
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
          try {
            revision()
            return render()
              .split("\n")
              .map((line) => <text>{line}</text>)
          } catch (error: unknown) {
            // no-excuse-ok: catch — deferred slot rendering must not escape into the host
            logBoundaryError(scope, error)
            return []
          }
        }}
      </box>
    )
  } catch (error: unknown) {
    // no-excuse-ok: catch — slot failure must not crash the host renderer
    logBoundaryError(scope, error)
    return null
  }
}
