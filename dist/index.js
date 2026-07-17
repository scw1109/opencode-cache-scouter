// @bun
// src/index.tsx
import { insert as _$insert } from "@opentui/solid";
import { setProp as _$setProp } from "@opentui/solid";
import { createElement as _$createElement } from "@opentui/solid";
import { createComponent as _$createComponent } from "@opentui/solid";
import { createSignal } from "solid-js";

// src/arithmetic.ts
function saturatedAdd(left, right) {
  return left > Number.MAX_VALUE - right ? Number.MAX_VALUE : left + right;
}
function safeCacheRatio(input, cached) {
  const total = input + cached;
  if (Number.isFinite(total))
    return total === 0 ? undefined : cached / total;
  const largest = Math.max(input, cached);
  if (largest === 0)
    return;
  return cached / largest / (input / largest + cached / largest);
}

// src/cache-drop.ts
var RECENT_SAMPLE_CAP = 30;
var BASELINE_SAMPLE_CAP = 5;
var DROP_THRESHOLD_PERCENTAGE_POINTS = 40;
var RECOVERY_THRESHOLD_PERCENTAGE_POINTS = 15;
var CACHE_DROP_GUIDANCE = {
  linkedAction: "New direction? Consider a focused session.",
  rebuilding: "Cache appears to be rebuilding.",
  unresolved: "Cache may have expired, rebuilt, or been reset."
};
function detectCacheDropEpisode(samples, options) {
  const recentSamples = samples.slice(-RECENT_SAMPLE_CAP);
  const validSamples = recentSamples.flatMap((sample) => {
    const valid = toValidCacheSample(sample);
    return valid === undefined ? [] : [valid];
  });
  const previous = options.previous;
  if (previous !== undefined) {
    const latest = validSamples.at(-1);
    if (latest === undefined)
      return previous;
    const triggerIndex = validSamples.findIndex((sample) => sample.sample.stepID === previous.stepID);
    const recoveryCandidates = triggerIndex < 0 ? validSamples : validSamples.slice(triggerIndex + 1);
    const recovered = recoveryCandidates.some((sample) => previous.baselinePercent - sample.cachePercent <= RECOVERY_THRESHOLD_PERCENTAGE_POINTS);
    if (!recovered && latest !== undefined && previous.baselinePercent - latest.cachePercent > RECOVERY_THRESHOLD_PERCENTAGE_POINTS) {
      return previous;
    }
  }
  return detectActiveEpisode(validSamples, options.promptForAction);
}
function detectActiveEpisode(validSamples, promptForAction) {
  let activeEpisode;
  let latestEpisode;
  for (let index = 0;index < validSamples.length; index += 1) {
    const current = validSamples[index];
    if (current === undefined)
      continue;
    if (activeEpisode !== undefined) {
      if (activeEpisode.baselinePercent - current.cachePercent <= RECOVERY_THRESHOLD_PERCENTAGE_POINTS)
        activeEpisode = undefined;
      else
        continue;
    }
    const baseline = median(validSamples.slice(Math.max(0, index - BASELINE_SAMPLE_CAP), index).map((item) => item.cachePercent));
    if (baseline === undefined)
      continue;
    const dropPercentagePoints = baseline - current.cachePercent;
    if (dropPercentagePoints <= DROP_THRESHOLD_PERCENTAGE_POINTS)
      continue;
    const episode = createEpisode(current, baseline, dropPercentagePoints, validSamples.slice(Math.max(0, index - BASELINE_SAMPLE_CAP), index), promptForAction);
    activeEpisode = episode;
    latestEpisode = episode;
  }
  return latestEpisode;
}
function createEpisode(current, baselinePercent, dropPercentagePoints, preceding, promptForAction) {
  const actionID = current.sample.actionID;
  const promptPreview = actionID === undefined ? undefined : normalizePrompt(promptForAction(actionID));
  const medianPrecedingWrite = median(preceding.map((sample) => sample.cacheWrite));
  const guidance = promptPreview !== undefined ? CACHE_DROP_GUIDANCE.linkedAction : medianPrecedingWrite !== undefined && current.cacheWrite > medianPrecedingWrite ? CACHE_DROP_GUIDANCE.rebuilding : CACHE_DROP_GUIDANCE.unresolved;
  return {
    stepID: current.sample.stepID,
    ...actionID === undefined ? {} : { actionID },
    baselinePercent,
    cachePercent: current.cachePercent,
    dropPercentagePoints,
    ...promptPreview === undefined ? {} : { promptPreview },
    guidance
  };
}
function toValidCacheSample(sample) {
  const cache = sample.tokens.cache;
  if (cache === undefined)
    return;
  const ratio = safeCacheRatio(sample.tokens.input, cache.read);
  if (ratio === undefined)
    return;
  return { sample, cachePercent: ratio * 100, cacheWrite: cache.write };
}
function normalizePrompt(value) {
  const normalized = value?.replace(/\s+/g, " ").trim();
  return normalized === "" ? undefined : normalized;
}
function median(values) {
  if (values.length === 0)
    return;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle];
  if (upper === undefined)
    return;
  if (sorted.length % 2 === 1)
    return upper;
  const lower = sorted[middle - 1];
  return lower === undefined ? undefined : (lower + upper) / 2;
}

// src/plugin-boundary.ts
function safeRun(scope, action) {
  try {
    action();
  } catch (error) {
    logBoundaryError(scope, error);
  }
}
function safeDispose(scope, dispose) {
  try {
    dispose();
  } catch (error) {
    logBoundaryError(scope, error);
  }
}
function logBoundaryError(scope, error) {
  console.error(`[cache-scouter] ${scope}: ${formatErrorMessage(error)}`);
}
function formatErrorMessage(error) {
  if (error instanceof Error)
    return error.message.length === 0 ? error.name : error.message;
  return typeof error === "string" ? error : String(error);
}

// src/actions.ts
function associateSamplesWithUserActions(samples, messages) {
  return samples.map((sample) => associateSample(sample, messages));
}
function aggregateUserActions(samples) {
  const groups = new Map;
  for (const sample of samples) {
    const key = sample.actionID === undefined ? `step:${sample.stepID}` : `action:${sample.actionID}`;
    const current = groups.get(key) ?? createAccumulator(sample.actionID);
    addSample(current, sample);
    groups.set(key, current);
  }
  return [...groups.entries()].map(([key, action]) => ({ key, action: toUserAction(action) })).sort((left, right) => left.action.completedAt.localeCompare(right.action.completedAt) || left.key.localeCompare(right.key)).map((entry) => entry.action);
}
function associateSample(sample, messages) {
  if (sample.actionID !== undefined)
    return sample;
  const assistantIndex = messages.findIndex((message) => message.id === sample.stepID && message.role === "assistant");
  const assistant = assistantIndex < 0 ? undefined : messages[assistantIndex];
  if (assistant === undefined)
    return sample;
  const parent = assistant.parentID;
  if (parent !== undefined) {
    return messages.some((message) => message.id === parent && message.role === "user") ? { ...sample, actionID: parent } : sample;
  }
  const user = messages.slice(0, assistantIndex).reverse().find((message) => message.role === "user" && message.id !== undefined);
  return user?.id === undefined ? sample : { ...sample, actionID: user.id };
}
function createAccumulator(actionID) {
  return {
    actionID,
    completedAt: "",
    input: 0,
    output: 0,
    reasoning: 0,
    cacheRead: 0,
    cacheWrite: 0,
    readKnown: 0,
    writeKnown: 0,
    steps: 0
  };
}
function addSample(accumulator, sample) {
  if (sample.completedAt > accumulator.completedAt)
    accumulator.completedAt = sample.completedAt;
  accumulator.input = saturatedAdd(accumulator.input, sample.tokens.input);
  accumulator.output = saturatedAdd(accumulator.output, sample.tokens.output);
  accumulator.reasoning = saturatedAdd(accumulator.reasoning, sample.tokens.reasoning);
  accumulator.steps += 1;
  const cache = sample.tokens.cache;
  if (cache !== undefined) {
    accumulator.cacheRead = saturatedAdd(accumulator.cacheRead, cache.read);
    accumulator.cacheWrite = saturatedAdd(accumulator.cacheWrite, cache.write);
    accumulator.readKnown += 1;
    accumulator.writeKnown += 1;
  }
}
function toUserAction(accumulator) {
  const cache = {
    read: accumulator.readKnown === 0 ? undefined : accumulator.cacheRead,
    write: accumulator.writeKnown === 0 ? undefined : accumulator.cacheWrite,
    readTelemetry: availability(accumulator.readKnown, accumulator.steps),
    writeTelemetry: availability(accumulator.writeKnown, accumulator.steps)
  };
  return accumulator.actionID === undefined ? {
    completedAt: accumulator.completedAt,
    input: accumulator.input,
    output: accumulator.output,
    reasoning: accumulator.reasoning,
    cache,
    steps: accumulator.steps
  } : {
    actionID: accumulator.actionID,
    completedAt: accumulator.completedAt,
    input: accumulator.input,
    output: accumulator.output,
    reasoning: accumulator.reasoning,
    cache,
    steps: accumulator.steps
  };
}
function availability(knownSteps, totalSteps) {
  if (knownSteps === 0)
    return "missing";
  return knownSteps === totalSteps ? "complete" : "partial";
}

// src/trend.ts
var MAX_TREND_SAMPLES = 30;
var UNICODE_LEVELS = ["\u2581", "\u2582", "\u2583", "\u2584", "\u2585", "\u2586", "\u2587", "\u2588"];
var ASCII_LEVELS = [".", ":", "-", "=", "+", "*", "#"];
function createTrendPoints(samples) {
  return samples.slice(-MAX_TREND_SAMPLES).map((sample) => {
    const cache = sample.tokens.cache;
    if (cache === undefined)
      return { kind: "missing" };
    const value = safeCacheRatio(sample.tokens.input, cache.read);
    return value === undefined ? { kind: "missing" } : { kind: "value", value };
  });
}
function scaleTrendPoints(points, glyphSet = "unicode") {
  const levels = glyphSet === "unicode" ? UNICODE_LEVELS : ASCII_LEVELS;
  const values = points.flatMap((point) => point.kind === "value" && Number.isFinite(point.value) ? [Math.max(0, point.value)] : []);
  const maximum = values.reduce((highest, value) => Math.max(highest, value), 0);
  return points.map((point) => {
    if (point.kind === "missing" || !Number.isFinite(point.value))
      return glyphSet === "unicode" ? "\xB7" : ".";
    const ratio = maximum === 0 ? 0 : Math.max(0, point.value) / maximum;
    const index = Math.min(levels.length - 1, Math.floor(ratio * (levels.length - 1)));
    return levels[index] ?? levels[0] ?? (glyphSet === "unicode" ? "\xB7" : ".");
  });
}

// src/render-layout.ts
var DEFAULT_WIDTH = 32;
var CURRENT_LABEL_WIDTH = 12;
function renderCacheScouter(snapshot, samples, options = {}) {
  const width = Math.max(1, options.width ?? DEFAULT_WIDTH);
  const glyphSet = options.glyphSet ?? "unicode";
  return renderExpanded(snapshot, samples, width, glyphSet);
}
function renderExpanded(snapshot, samples, width, glyphSet) {
  const missing = glyphSet === "unicode" ? "\xB7" : ".";
  const context = snapshot.context ?? missing;
  const cached = formatCurrentMetric(snapshot.cached, missing);
  const input = formatCurrentMetric(snapshot.input, missing);
  const write = formatCurrentMetric(snapshot.write, missing);
  const lines = [
    fitLine("Cache Scouter", width),
    fitLine(`Current step \xB7 ${snapshot.timestamp ?? "--"}`, width),
    currentRow("context", context, width),
    currentRow("cached", cached, width),
    fitLine(`  ${"new".padEnd(CURRENT_LABEL_WIDTH, " ")}${input} \xB7 write ${write}`, width),
    fitLine(width >= "Step trend \xB7 last 30".length ? "Step trend \xB7 last 30" : "Step trend", width),
    ...renderTrendLines(samples, snapshot.percentage ?? "--", width, glyphSet),
    ...snapshot.cacheDropRows,
    fitLine(`User action \xB7 ${snapshot.action?.timestamp ?? "--"}`, width),
    ...renderAction(snapshot, width, glyphSet)
  ];
  return lines.join(`
`);
}
function renderAction(snapshot, width, glyphSet) {
  const action = snapshot.action;
  const childWidth = Math.max(1, width - 2);
  if (action === undefined)
    return [fitLine(`  ${fitLine("No completed samples yet.", childWidth)}`, width)];
  const cacheRead = formatActionCache(action.cacheRead, action.readTelemetry, glyphSet);
  const cacheWrite = formatActionCache(action.cacheWrite, action.writeTelemetry, glyphSet);
  return [
    fitLine(`  input ${action.input} \xB7 output ${action.output}`, width),
    fitLine(`  cache read ${cacheRead} \xB7 write ${cacheWrite}`, width),
    fitLine(`  reasoning ${action.reasoning} \xB7 steps ${action.steps}`, width)
  ];
}
function formatActionCache(value, telemetry, glyphSet) {
  const missing = glyphSet === "unicode" ? "\xB7" : ".";
  if (telemetry === "missing")
    return missing;
  if (value === undefined)
    return missing;
  return telemetry === "partial" ? `${value}+` : value;
}
function currentRow(label, value, width) {
  return fitLine(`  ${label.padEnd(CURRENT_LABEL_WIDTH, " ")}${value}`, width);
}
function formatCurrentMetric(value, missing) {
  return value === undefined ? missing : formatNumber(value);
}
function renderTrend(points, width, glyphSet) {
  return scaleTrendPoints(points.slice(-width), glyphSet).join("");
}
function renderTrendLines(samples, percentage, width, glyphSet) {
  const points = createTrendPoints(samples);
  const values = points.flatMap((point) => point.kind === "value" && Number.isFinite(point.value) ? [point.value] : []);
  const lowest = values.length === 0 ? "--" : `${Math.round(Math.min(...values) * 100)}%`;
  const trend = renderTrend(points, Math.max(1, width - percentage.length - 2), glyphSet);
  return [fitLine(`${trend}  ${percentage}`, width), currentRow("lowest", lowest, width)];
}
function formatNumber(value) {
  if (value < 1000)
    return `${value}`;
  if (value < 1e6)
    return `${trim(value / 1000)}K`;
  return `${trim(value / 1e6)}M`;
}
function trim(value) {
  return Number.isInteger(value) ? `${value}` : value.toFixed(1).replace(/\.0$/, "");
}
function fitLine(value, width) {
  return displayWidth(value) <= width ? value : `${takeDisplayWidth(value, Math.max(0, width - 1))}\u2026`;
}
function displayWidth(value) {
  let width = 0;
  for (const symbol of value)
    width += symbolWidth(symbol);
  return width;
}
function takeDisplayWidth(value, width) {
  let result = "";
  let used = 0;
  for (const symbol of value) {
    const nextWidth = symbolWidth(symbol);
    if (used + nextWidth > width)
      break;
    result += symbol;
    used += nextWidth;
  }
  return result;
}
function symbolWidth(symbol) {
  const point = symbol.codePointAt(0);
  if (point === undefined || point === 8205 || point >= 768 && point <= 879)
    return 0;
  return isWideCodePoint(point) ? 2 : 1;
}
function isWideCodePoint(point) {
  return point >= 4352 && point <= 4447 || point >= 11904 && point <= 42191 || point >= 44032 && point <= 55203 || point >= 63744 && point <= 64255 || point >= 65040 && point <= 65049 || point >= 65281 && point <= 65376 || point >= 65504 && point <= 65510 || point >= 127744 && point <= 129791;
}

// src/cache-drop-render.ts
var DEFAULT_WIDTH2 = 32;
var PROMPT_PREVIEW_LINE_CAP = 2;
function renderCacheDropRows(episode, options = {}) {
  const width = Math.max(1, options.width ?? DEFAULT_WIDTH2);
  const linked = episode.promptPreview !== undefined;
  const rows = [
    "Cache drop",
    `  change      ${formatPercentage(episode.baselinePercent)} -> ${formatPercentage(episode.cachePercent)} (-${Math.round(episode.dropPercentagePoints)}pp)`,
    `  linked      ${linked ? "user prompt" : "not linked to a prompt"}`
  ];
  if (episode.promptPreview !== undefined)
    rows.push(...renderPromptPreview(episode.promptPreview, width));
  return [...rows.map((row) => fitLine(row, width)), ...renderHint(episode.guidance, width)];
}
function renderPromptPreview(promptPreview, width) {
  const prefix = "  prompt      ";
  const contentWidth = Math.max(1, width - displayWidth(prefix));
  return wrapText(promptPreview, contentWidth, PROMPT_PREVIEW_LINE_CAP).map((line, index) => fitLine(index === 0 ? `${prefix}${line}` : `  ${line}`, width));
}
function renderHint(guidance, width) {
  const prefix = "  hint        ";
  const contentWidth = Math.max(1, width - displayWidth(prefix));
  return wrapText(guidance, contentWidth).map((line, index) => fitLine(index === 0 ? `${prefix}${line}` : `  ${line}`, width));
}
function wrapText(value, width, lineCap = Number.POSITIVE_INFINITY) {
  const lines = [];
  let remaining = value;
  while (remaining.length > 0 && lines.length < lineCap) {
    const fragment = takeDisplayWidth(remaining, width);
    if (fragment === "")
      return [...lines, fitLine(remaining, width)];
    const boundary = fragment.lastIndexOf(" ");
    const line = displayWidth(remaining) <= width || boundary <= 0 ? fragment : fragment.slice(0, boundary);
    lines.push(line);
    remaining = remaining.slice(line.length).trimStart();
  }
  if (remaining.length === 0)
    return lines.map((line) => fitLine(line, width));
  const last = lines.at(-1);
  if (last === undefined)
    return [fitLine("\u2026", width)];
  return [...lines.slice(0, -1), fitLine(`${last}\u2026`, width)];
}
function formatPercentage(value) {
  return `${Math.round(value)}%`;
}

// src/metrics.ts
var WARM_CACHE_PERCENT = 0.75;
var RISK_DROP_THRESHOLD = 0.25;
var ELAPSED_RISK_MINUTES = 15;
var STRONG_HIT_PERCENT = 0.8;
var UTC_MONTH_ABBREVIATIONS = {
  "01": "Jan",
  "02": "Feb",
  "03": "Mar",
  "04": "Apr",
  "05": "May",
  "06": "Jun",
  "07": "Jul",
  "08": "Aug",
  "09": "Sep",
  "10": "Oct",
  "11": "Nov",
  "12": "Dec"
};
function createCacheSample(event) {
  const properties = getStepEndedPayload(event);
  return {
    sessionID: properties.sessionID,
    stepID: properties.assistantMessageID,
    completedAt: normalizeTimestamp(properties.timestamp),
    tokens: {
      input: properties.tokens.input,
      output: properties.tokens.output,
      reasoning: properties.tokens.reasoning,
      cache: {
        read: properties.tokens.cache.read,
        write: properties.tokens.cache.write
      }
    }
  };
}
function getStepEndedPayload(event) {
  const payload = event.data ?? event.properties;
  if (payload === undefined) {
    throw new Error("Missing session.next.step.ended payload");
  }
  return payload;
}
function createMetrics(sample) {
  const cached = sample.tokens.cache?.read ?? 0;
  const write = sample.tokens.cache?.write ?? 0;
  const input = sample.tokens.input;
  const hasCacheTelemetry = sample.tokens.cache !== undefined;
  const inputContext = hasCacheTelemetry ? saturatedAdd(saturatedAdd(input, cached), write) : 0;
  return {
    input,
    cached,
    write,
    inputContext,
    cachePercent: hasCacheTelemetry ? safeCacheRatio(input, cached) : undefined,
    hasCacheTelemetry
  };
}
function formatPercent(value) {
  if (value === undefined)
    return "--";
  return `${Math.round(value * 100)}%`;
}
function formatTokenCount(value) {
  if (value === undefined)
    return "--";
  if (value < 1000)
    return `${value}`;
  if (value < 1e6)
    return `${trimTrailingZero(value / 1000)}K`;
  return `${trimTrailingZero(value / 1e6)}M`;
}
function formatTimestamp(value) {
  const timestamp = new Date(value).toISOString();
  return `${UTC_MONTH_ABBREVIATIONS[timestamp.slice(5, 7)]} ${timestamp.slice(8, 10)}, ${timestamp.slice(11, 16)}Z`;
}
function classifyStatus(samples, now) {
  const current = samples.at(-1);
  if (current === undefined)
    return "unknown";
  const metrics = createMetrics(current);
  if (!metrics.hasCacheTelemetry)
    return "unknown";
  if (metrics.cachePercent === undefined)
    return "unknown";
  if (metrics.cached === 0 && metrics.input > 0)
    return "cold";
  const lastStrongHit = findLastStrongHit(samples);
  if (lastStrongHit !== undefined) {
    const lastStrongMetrics = createMetrics(lastStrongHit);
    const drop = lastStrongMetrics.cachePercent === undefined ? 0 : lastStrongMetrics.cachePercent - metrics.cachePercent;
    const elapsedMinutes = Math.max(0, Math.floor((now.getTime() - new Date(lastStrongHit.completedAt).getTime()) / 60000));
    if (drop >= RISK_DROP_THRESHOLD)
      return "risk";
    if (elapsedMinutes >= ELAPSED_RISK_MINUTES && metrics.cachePercent < WARM_CACHE_PERCENT)
      return "risk";
  }
  if (metrics.cachePercent >= WARM_CACHE_PERCENT)
    return "warm";
  if (metrics.cachePercent >= 0.5)
    return "warm";
  return "risk";
}
function findLastStrongHit(samples) {
  for (let index = samples.length - 1;index >= 0; index -= 1) {
    const candidate = samples[index];
    if (candidate === undefined)
      continue;
    const metrics = createMetrics(candidate);
    if (metrics.cachePercent !== undefined && metrics.cachePercent >= STRONG_HIT_PERCENT) {
      return candidate;
    }
  }
  return;
}
function normalizeTimestamp(timestamp) {
  if (timestamp instanceof Date)
    return timestamp.toISOString();
  if (typeof timestamp === "number")
    return new Date(timestamp).toISOString();
  return new Date(timestamp).toISOString();
}
function trimTrailingZero(value) {
  return Number.isInteger(value) || value >= 1000000000000000000000 ? `${value}` : value.toFixed(1).replace(/\.0$/, "");
}

// src/render.ts
function renderSidebarContent(samples, now, options = {}) {
  const cacheDropRows = options.cacheDropEpisode === undefined ? [] : renderCacheDropRows(options.cacheDropEpisode, options);
  return renderCacheScouter({ ...createSnapshot(samples, now), cacheDropRows }, samples, options);
}
function createSnapshot(samples, now) {
  const current = samples.at(-1);
  const metrics = current === undefined ? undefined : createMetrics(current);
  const action = aggregateUserActions(samples).at(-1);
  return {
    status: classifyStatus(samples, now),
    context: metrics?.hasCacheTelemetry === true ? formatTokenCount(metrics.inputContext) : undefined,
    cached: metrics?.hasCacheTelemetry === true ? metrics.cached : undefined,
    input: metrics?.input,
    write: metrics?.hasCacheTelemetry === true ? metrics.write : undefined,
    percentage: metrics?.cachePercent === undefined ? undefined : formatPercent(metrics.cachePercent),
    timestamp: current === undefined ? undefined : formatTimestamp(current.completedAt),
    action: action === undefined ? undefined : {
      input: formatTokenCount(action.input),
      output: formatTokenCount(action.output),
      cacheRead: action.cache.read === undefined ? undefined : formatTokenCount(action.cache.read),
      cacheWrite: action.cache.write === undefined ? undefined : formatTokenCount(action.cache.write),
      readTelemetry: action.cache.readTelemetry,
      writeTelemetry: action.cache.writeTelemetry,
      reasoning: formatTokenCount(action.reasoning),
      steps: `${action.steps}`,
      timestamp: formatTimestamp(action.completedAt)
    }
  };
}

// src/storage.ts
var KEY_PREFIX = "cache-scouter:v1:session:";
var RETAINED_SAMPLE_CAP = 60;
function sessionKey(sessionID) {
  return `${KEY_PREFIX}${sessionID}`;
}
function readSamples(kv, sessionID) {
  return boundSamples(normalizeSamples(kv.get(sessionKey(sessionID), []), sessionID));
}
function appendSample(kv, sample, retainedCap = RETAINED_SAMPLE_CAP) {
  const current = readSamples(kv, sample.sessionID);
  const next = boundSamples([...current.filter((item) => item.stepID !== sample.stepID), sample], retainedCap);
  kv.set(sessionKey(sample.sessionID), next);
  return next;
}
function boundSamples(samples, retainedCap = RETAINED_SAMPLE_CAP) {
  const retained = [];
  const seenStepIDs = new Set;
  for (let index = samples.length - 1;index >= 0; index -= 1) {
    const sample = samples[index];
    if (sample === undefined || seenStepIDs.has(sample.stepID))
      continue;
    seenStepIDs.add(sample.stepID);
    retained.unshift(sample);
  }
  return retained.length <= retainedCap ? retained : retained.slice(-retainedCap);
}
function normalizeSamples(value, expectedSessionID) {
  if (!Array.isArray(value))
    return [];
  return value.flatMap((item) => {
    const sample = parseSample(item, expectedSessionID);
    return sample === undefined ? [] : [sample];
  });
}
function parseSample(value, expectedSessionID) {
  if (!isRecord(value))
    return;
  const record = value;
  const sessionID = record["sessionID"];
  const stepID = record["stepID"];
  const completedAt = record["completedAt"];
  const tokens = parseTokens(record["tokens"]);
  if (typeof sessionID !== "string" || sessionID !== expectedSessionID)
    return;
  if (typeof stepID !== "string")
    return;
  if (typeof completedAt !== "string" || Number.isNaN(Date.parse(completedAt)))
    return;
  if (tokens === undefined)
    return;
  const actionID = record["actionID"];
  return typeof actionID === "string" ? { sessionID, stepID, completedAt, actionID, tokens } : { sessionID, stepID, completedAt, tokens };
}
function parseTokens(value) {
  if (!isRecord(value))
    return;
  const record = value;
  const input = parseFiniteNumber(record["input"]);
  const output = parseFiniteNumber(record["output"]);
  const reasoning = parseFiniteNumber(record["reasoning"]);
  const cache = parseCache(record["cache"]);
  if (input === undefined || output === undefined || reasoning === undefined)
    return;
  if (cache === null)
    return;
  return { input, output, reasoning, cache };
}
function parseCache(value) {
  if (value === undefined)
    return;
  if (!isRecord(value))
    return null;
  const record = value;
  const read = parseFiniteNumber(record["read"]);
  const write = parseFiniteNumber(record["write"]);
  if (read === undefined || write === undefined)
    return null;
  return { read, write };
}
function parseFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}
function isRecord(value) {
  return typeof value === "object" && value !== null;
}

// src/session-samples.ts
function readSessionSamples(kv, sessionID, messages) {
  const merged = new Map;
  for (const persisted of readSamples(kv, sessionID))
    merged.set(persisted.stepID, persisted);
  for (const live of liveMessageSamples(messages, sessionID)) {
    const persisted = merged.get(live.stepID);
    merged.set(live.stepID, mergeSample(persisted, live));
  }
  return associateSamplesWithUserActions(boundSamples(sortSamples([...merged.values()])), messages);
}
function sampleForStepEndedEvent(event, messages) {
  const sample = createCacheSample(event);
  return associateSamplesWithUserActions([sample], messages)[0] ?? sample;
}
function liveMessageSamples(messages, sessionID) {
  const samples = [];
  for (const message of messages) {
    const sample = liveMessageSample(message, sessionID);
    if (sample !== undefined)
      samples.push(sample);
  }
  return samples;
}
function liveMessageSample(message, sessionID) {
  if (message.role !== "assistant")
    return;
  if (message.id === undefined || message.time.completed === undefined || message.tokens === undefined)
    return;
  return {
    sessionID,
    stepID: message.id,
    completedAt: new Date(message.time.completed).toISOString(),
    tokens: message.tokens
  };
}
function mergeSample(persisted, live) {
  if (persisted?.actionID === undefined)
    return live;
  return { ...live, actionID: persisted.actionID };
}
function sortSamples(samples) {
  return [...samples].sort((left, right) => Date.parse(left.completedAt) - Date.parse(right.completedAt));
}

// src/index.tsx
function registerCacheScouter(api, runtime = {}) {
  const clock = runtime.clock ?? systemClock;
  const [revision, setRevision] = createSignal(0);
  const cacheDropEpisodes = new Map;
  const cleanups = [];
  let disposed = false;
  let unregisterLifecycle;
  const dispose = (unregister) => {
    if (disposed)
      return;
    disposed = true;
    cacheDropEpisodes.clear();
    for (const cleanup of cleanups.reverse())
      cleanup();
    if (unregister && unregisterLifecycle !== undefined) {
      const remove = unregisterLifecycle;
      unregisterLifecycle = undefined;
      safeDispose("lifecycle.onDispose", remove);
    }
  };
  registerEvent(api, cleanups, setRevision);
  registerSlot(api, {
    clock,
    revision,
    cacheDropEpisodes
  });
  try {
    unregisterLifecycle = api.lifecycle.onDispose(() => dispose(false));
  } catch (error) {
    logBoundaryError("setup.lifecycle.onDispose", error);
  }
  return () => dispose(true);
}
async function cacheScouterPlugin(api) {
  try {
    registerCacheScouter(api);
  } catch (error) {
    logBoundaryError("setup.plugin", error);
  }
}
var plugin = {
  id: "cache-scouter",
  tui: cacheScouterPlugin
};
var systemClock = {
  now: () => new Date
};
function registerEvent(api, cleanups, setRevision) {
  try {
    const offEvent = api.event.on("session.next.step.ended", (event) => {
      safeRun("event.session.next.step.ended", () => recordStepEndedEvent(api, event, setRevision));
    });
    cleanups.push(() => safeDispose("event.session.next.step.ended", offEvent));
  } catch (error) {
    logBoundaryError("setup.event.on", error);
  }
}
function registerSlot(api, runtime) {
  try {
    api.slots.register({
      order: 220,
      slots: {
        sidebar_content(_context, {
          session_id
        }) {
          return _$createComponent(CacheScouterSidebar, {
            api,
            sessionID: session_id,
            runtime
          });
        }
      }
    });
    api.renderer?.requestRender();
  } catch (error) {
    logBoundaryError("setup.slots.register", error);
  }
}
function CacheScouterSidebar(props) {
  return safeSidebarSlot("slot.sidebar_content", props.runtime.revision, () => {
    const messages = props.api.state.session.messages(props.sessionID);
    const samples = readSessionSamples(props.api.kv, props.sessionID, messages);
    const previousCacheDropEpisode = props.runtime.cacheDropEpisodes.get(props.sessionID);
    const cacheDropEpisode = detectCacheDropEpisode(samples, {
      ...previousCacheDropEpisode === undefined ? {} : {
        previous: previousCacheDropEpisode
      },
      promptForAction(actionID) {
        const userMessage = messages.find((message) => message.id === actionID && message.role === "user");
        if (userMessage?.text !== undefined)
          return userMessage.text;
        if (userMessage === undefined)
          return;
        return props.api.state.part(actionID).flatMap((part) => part.type === "text" && part.synthetic !== true && part.text !== undefined ? [part.text] : []).join(`

`);
      }
    });
    if (cacheDropEpisode === undefined)
      props.runtime.cacheDropEpisodes.delete(props.sessionID);
    else
      props.runtime.cacheDropEpisodes.set(props.sessionID, cacheDropEpisode);
    return renderSidebarContent(samples, props.runtime.clock.now(), {
      ...cacheDropEpisode === undefined ? {} : {
        cacheDropEpisode
      }
    });
  });
}
function recordStepEndedEvent(api, event, setRevision) {
  const sample = sampleForStepEndedEvent(event, api.state.session.messages(eventSessionID(event)));
  appendSample(api.kv, sample);
  setRevision((previous) => previous + 1);
  api.renderer?.requestRender();
}
function eventSessionID(event) {
  const payload = event.data ?? event.properties;
  if (payload === undefined)
    throw new Error("Missing session.next.step.ended payload");
  return payload.sessionID;
}
function safeSidebarSlot(scope, revision, render) {
  try {
    return (() => {
      var _el$ = _$createElement("box");
      _$setProp(_el$, "flexShrink", 0);
      _$setProp(_el$, "flexDirection", "column");
      _$insert(_el$, () => {
        try {
          revision();
          return render().split(`
`).map((line) => (() => {
            var _el$2 = _$createElement("text");
            _$insert(_el$2, line);
            return _el$2;
          })());
        } catch (error) {
          logBoundaryError(scope, error);
          return [];
        }
      });
      return _el$;
    })();
  } catch (error) {
    logBoundaryError(scope, error);
    return null;
  }
}
export {
  registerCacheScouter,
  plugin,
  plugin as default,
  cacheScouterPlugin
};
