# Releasing

This project follows SemVer.

Release tags use annotated Git tags in the form `vX.Y.Z`.

`package.json` is the source of truth for the package version.

## Before the first npm publication

- Verify the `repository`, `homepage`, and `bugs` metadata in `package.json`
- Keep the published package name stable
- Make sure the README install path reflects the npm package name and not a local clone path

## Release checklist

1. Set the release version in `package.json`
2. Move the release notes from `Unreleased` to `## [X.Y.Z] - YYYY-MM-DD` in `CHANGELOG.md`
3. Commit the version and changelog changes, then confirm the working tree is clean
4. Run a frozen install

```bash
bun install --frozen-lockfile
```

5. Run the quality checks

```bash
bun run check
bun run build
```

6. Confirm tracked and untracked `dist/` output is synchronized with the source you are about to release

```bash
git diff --exit-code -- dist
git status --short -- dist
```

7. Run a pack check

```bash
bun pm pack --dry-run
```

8. Create an annotated tag from the package version

```bash
VERSION=$(bun -p 'require("./package.json").version')
git tag -a "v${VERSION}" -m "v${VERSION}"
```

9. Verify the tag is `vX.Y.Z` for the same `X.Y.Z` recorded in `package.json` and `CHANGELOG.md`
10. Push the commit and the tag after review

This repository does not automate publishing. If you publish to npm later, do it as a deliberate manual step after the checks above pass.
