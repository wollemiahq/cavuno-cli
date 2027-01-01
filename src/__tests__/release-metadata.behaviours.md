# release-metadata: behaviours

What `release-metadata.test.ts` checks. It reads files outside this package, so it runs only in the .

## Release metadata (committed files)
- **CLI-RELEASE-01** (unit; reads committed files).
  The root release manifest's `packages/cli` entry equals `packages/cli/package.json` version, and `packages/cli/CHANGELOG.md`
  contains `## [<that version>]`. Its `packages/board-sdk` entry equals `packages/board-sdk/package.json` version;
  `packages/board-sdk/src/version.ts` contains `SDK_VERSION = '<that version>'`; `packages/board-sdk/CHANGELOG.md` contains
  `## [<that version>]`; and `packages/board-sdk/skills/manifest.json` has `version` equal to it.
