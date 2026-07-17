import type { JSX } from "@opentui/solid"

export type CacheStepEndedPayload = {
  readonly sessionID: string
  readonly assistantMessageID: string
  readonly timestamp: number | string | Date
  readonly finish: string
  readonly cost: number
  readonly tokens: {
    readonly input: number
    readonly output: number
    readonly reasoning: number
    readonly cache: {
      readonly read: number
      readonly write: number
    }
  }
  readonly snapshot?: string
}

export type CacheStepEndedEvent =
  | {
      readonly type: "session.next.step.ended"
      readonly data: CacheStepEndedPayload
      readonly properties?: CacheStepEndedPayload
    }
  | {
      readonly type: "session.next.step.ended"
      readonly data?: CacheStepEndedPayload
      readonly properties: CacheStepEndedPayload
    }

export type TuiKV = {
  get: <Value = unknown>(key: string, fallback?: Value) => Value
  set: (key: string, value: unknown) => void
  readonly ready: boolean
}

export type TuiEventBus = {
  on: (type: CacheStepEndedEvent["type"], handler: (event: CacheStepEndedEvent) => void) => () => void
}

export type TuiDispose = () => void | Promise<void>

export type TuiLifecycle = {
  readonly signal: AbortSignal
  onDispose: (handler: TuiDispose) => () => void
}

export type CacheScouterMessage = {
  readonly id?: string
  readonly parentID?: string
  readonly role: string
  readonly text?: string
  readonly time: {
    readonly created?: number
    readonly completed?: number
  }
  readonly tokens?: CacheStepEndedPayload["tokens"]
}

export type CacheScouterMessagePart = {
  readonly type: string
  readonly text?: string
  readonly synthetic?: boolean
}

export type TuiState = {
  readonly session: {
    readonly messages: (sessionID: string) => ReadonlyArray<CacheScouterMessage>
  }
  readonly part: (messageID: string) => ReadonlyArray<CacheScouterMessagePart>
}

export type CacheScouterSlotProps = {
  readonly session_id: string
}

export type TuiSlotContext = {
  readonly theme?: unknown
}

export type CacheScouterSlot = (context: TuiSlotContext, props: CacheScouterSlotProps) => JSX.Element | null

export type TuiSlotPlugin = {
  readonly id?: never
  readonly order?: number
  readonly slots: {
    readonly sidebar_content?: CacheScouterSlot
    readonly session_prompt_right?: CacheScouterSlot
  }
}

export type TuiSlots = {
  register: (plugin: TuiSlotPlugin) => string
}

export type TuiApi = {
  readonly kv: TuiKV
  readonly state: TuiState
  readonly event: TuiEventBus
  readonly lifecycle: TuiLifecycle
  readonly slots: TuiSlots
  readonly renderer?: {
    readonly requestRender: () => void
  }
}

export type TuiPluginModule = {
  readonly id: string
  readonly tui: (api: TuiApi, options?: Record<string, unknown>) => Promise<void>
  readonly server?: never
}
