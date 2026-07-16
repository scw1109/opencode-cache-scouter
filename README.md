# Cache Scouter OpenCode TUI plugin

Cache Scouter is a Bun and TypeScript plugin for the OpenCode TUI. It shows cache usage for the active session in the sidebar and keeps the calculations close to the data OpenCode already emits.

## Source checkout

Use this flow when you have the repository on disk and want to run it locally.

```bash
git clone https://github.com/scw1109/opencode-cache-scouter.git <absolute-path-to-clone>
cd <absolute-path-to-clone>
bun install
bun run build
```

Then point OpenCode at the built entry from your TUI config, usually `.opencode/tui.json` in the repo or `~/.config/opencode/tui.json` globally.

```json
{
  "$schema": "https://opencode.ai/tui.json",
  "plugin": ["<absolute-path-to-clone>/dist/index.js"]
}
```

Restart OpenCode after you change the plugin path.

If and when the package is published to npm, install it through OpenCode's plugin installer with the package name `cache-scouter-opencode-plugin`.

Available only after publication:

```bash
opencode plug cache-scouter-opencode-plugin
```

## Prerequisites

- Bun 1.3.14 or newer
- OpenCode with TUI plugin support

## What it displays

- A plain `Cache Scouter` sidebar header
- The current step and its completed time
- A trend for the last 30 assistant samples
- The current user action summary, grouped between the most recent user message and the next one

## How the numbers work

- `Input = tokens.input`
- `Cached = tokens.cache.read`
- `Write = tokens.cache.write`
- `Input Context = Input + Cached + Write`
- `Cache % = Cached / (Input + Cached)` when the denominator is positive, otherwise `--`
- `Current user action` shows reasoning as a component of output, not an additional output total; it keeps cache read, cache write, and step count separate

Output and reasoning do not count toward Input Context.

## Limits

- TUI only, no server plugin
- No SQLite database, external dashboard, or TokenScouter dependency
- No exact TTL prediction
- No assistant metadata line in v1, the sidebar is the display surface
- Trend rendering uses the latest 30 samples
- Storage keeps retained session samples in OpenCode KV under a plugin prefixed key
- OpenCode does not expose a reliable measured `sidebar_content` width, so runtime rendering uses a conservative fixed width unless a caller passes one
- Initial slot registration and persisted `session.next.step.ended` telemetry request a redraw right away

## Display rules

- The expanded sidebar layout is the only layout
- Rows stay compact and contiguous, with no blank separators
- `Current step` and `User action` timestamps are shown in UTC as `Mon DD, HH:mmZ`, or `--` when absent
- The `Step trend` glyph row starts at column 1
- `Step trend · last 30` ends with the current percentage
- The following `lowest` row shows the lowest valid cache percentage from the same 30 sample window
- Missing telemetry is ignored, zero is still a real value, and `--` appears when all 30 points are missing
- Unicode blocks are the default trend glyphs
- ASCII fallback uses `.` for missing telemetry
- Current action shows `reasoning` with `steps`; reasoning is a subset of the reported output total and is not added to it
- Current action cache totals use `·` when cache telemetry is missing and `+` when a subtotal is partial because another step lacked telemetry

## Privacy and data storage

- Session samples are stored in OpenCode KV under `cache-scouter:v1:session:<session-id>`
- The plugin reads OpenCode session messages so it can attach samples to a user action when the message chain makes that possible
- It does not add its own server, database, or network sync path

## Development commands

```bash
bun install --frozen-lockfile
bun run format:check
bun run lint
bun run typecheck
bun test
bun run build
```

If you prefer the combined gate, `bun run check` covers format checking, linting, type checking, and tests.

This repository keeps `dist/` committed, so rebuild the checked in bundle whenever source changes need to ship together with the docs or code that produced them.

## Contributing and support

- Read [CONTRIBUTING.md](CONTRIBUTING.md) before sending changes
- Use [SUPPORT.md](SUPPORT.md) for bugs and general questions
- Use [SECURITY.md](SECURITY.md) for vulnerabilities

## License

MIT. See [LICENSE](LICENSE).
