import type { CacheDropEpisode } from "./cache-drop.js"
import { displayWidth, fitLine, takeDisplayWidth } from "./render-layout.js"
import type { TrendGlyphSet } from "./trend.js"

const DEFAULT_WIDTH = 32
const PROMPT_PREVIEW_LINE_CAP = 2

export type CacheDropRenderOptions = {
  readonly width?: number
  readonly glyphSet?: TrendGlyphSet
}

export function renderCacheDropRows(
  episode: CacheDropEpisode,
  options: CacheDropRenderOptions = {},
): readonly string[] {
  const width = Math.max(1, options.width ?? DEFAULT_WIDTH)
  const linked = episode.promptPreview !== undefined
  const rows = [
    "Cache drop",
    `  change      ${formatPercentage(episode.baselinePercent)} -> ${formatPercentage(episode.cachePercent)} (-${Math.round(episode.dropPercentagePoints)}pp)`,
    `  linked      ${linked ? "user prompt" : "not linked to a prompt"}`,
  ]

  if (episode.promptPreview !== undefined) rows.push(...renderPromptPreview(episode.promptPreview, width))
  return [...rows.map((row) => fitLine(row, width)), ...renderHint(episode.guidance, width)]
}

function renderPromptPreview(promptPreview: string, width: number): readonly string[] {
  const prefix = "  prompt      "
  const contentWidth = Math.max(1, width - displayWidth(prefix))
  return wrapText(promptPreview, contentWidth, PROMPT_PREVIEW_LINE_CAP).map((line, index) =>
    fitLine(index === 0 ? `${prefix}${line}` : `  ${line}`, width),
  )
}

function renderHint(guidance: string, width: number): readonly string[] {
  const prefix = "  hint        "
  const contentWidth = Math.max(1, width - displayWidth(prefix))
  return wrapText(guidance, contentWidth).map((line, index) =>
    fitLine(index === 0 ? `${prefix}${line}` : `  ${line}`, width),
  )
}

function wrapText(value: string, width: number, lineCap: number = Number.POSITIVE_INFINITY): readonly string[] {
  const lines: string[] = []
  let remaining = value

  while (remaining.length > 0 && lines.length < lineCap) {
    const fragment = takeDisplayWidth(remaining, width)
    if (fragment === "") return [...lines, fitLine(remaining, width)]
    const boundary = fragment.lastIndexOf(" ")
    const line = displayWidth(remaining) <= width || boundary <= 0 ? fragment : fragment.slice(0, boundary)
    lines.push(line)
    remaining = remaining.slice(line.length).trimStart()
  }

  if (remaining.length === 0) return lines.map((line) => fitLine(line, width))

  const last = lines.at(-1)
  if (last === undefined) return [fitLine("…", width)]
  return [...lines.slice(0, -1), fitLine(`${last}…`, width)]
}

function formatPercentage(value: number): string {
  return `${Math.round(value)}%`
}
