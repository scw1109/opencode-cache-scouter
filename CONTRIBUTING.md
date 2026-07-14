# Contributing

Thanks for taking the time to help.

## Setup

```bash
git clone https://github.com/scw1109/opencode-cache-scouter.git <absolute-path-to-clone>
cd <absolute-path-to-clone>
bun install --frozen-lockfile
```

## Quality gates

- Run `bun run format`
- Run `bun run check`
- Run `bun run build`
- Recheck the OpenCode TUI path in `.opencode/tui.json` if your change touches behavior the plugin shows
- Update `README.md` when the public surface changes
- Add a changelog note under `Unreleased` for user visible changes

## Committed dist policy

- This repository commits `dist/`
- Source changes that affect the shipped plugin must include the rebuilt `dist/` output in the same change
- Keep the checked in bundle aligned with the source that produced it

## Pull requests

- Keep changes small and focused
- Describe the user facing effect, not just the files touched
- Link the changelog entry when one applies
