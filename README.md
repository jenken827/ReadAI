<p align="center">
  <img src="packages/app/public/logo.svg" alt="ReadAI Logo" width="120" height="120">
</p>

<h1 align="center">ReadAI</h1>

<p align="center">
  <strong>Local-first AI e-book reader</strong><br>
  <sub>Android and Windows</sub>
</p>

## About

ReadAI is an e-book reader that keeps your library, reading progress and notes on your own
devices, with AI assistance built in.

The code started from [ReadAny](https://github.com/codedogQBY/ReadAny) 1.3.6.

## Why this project exists

ReadAI is not meant to replace ReadAny. Upstream releases slowly, so this project exists first
of all for the author's own use, and as a stopgap for people who run into problems in ReadAny
that stay unsolved for a long time. Should upstream ever stop maintenance, this project will
keep going.

Development and maintenance are mostly done by AI agents.

## Downloads

| Platform | Asset |
|---|---|
| Android (arm64-v8a, Android 8+) | `ReadAI-<version>-arm64-v8a.apk` |
| Windows (x64) | `ReadAI_<version>_x64-setup.exe` |

See [Releases](https://github.com/jenken827/ReadAI/releases). Desktop builds use the
`latest.json` feed in the same release; Android looks for a newer `arm64` APK.

No macOS, iOS or Linux builds for now.

### Before you install

ReadAI has its own application id (`com.shifangyuan.readai`) and signing key, so it installs
next to a ReadAny build. The flip side: it cannot upgrade an existing install in place, and
local data is not carried over automatically.

To keep your library and notes, configure WebDAV sync (or export your data) in the app you use
now, then restore from the same remote after switching.

## Reporting issues

- Still using ReadAny 1.3.6? You are welcome to open an issue in this repository.
- Using ReadAI? Please report it here, not upstream. Problems introduced by this project should
  not end up in ReadAny's tracker.

## Build from source

Requires Node.js 22, pnpm 9.15, JDK 17, Android SDK/NDK (Android) or Rust (desktop).
For the exact commands and release steps, see the same-named project document in the local docs repository.

```bash
pnpm install
pnpm --filter @readai/app-expo run build:reader   # Android reader assets
pnpm tauri build                                   # desktop app
```

The offline dictionary pack is downloaded at runtime from the `dict-v2` release asset
(Chinese definitions and pinyin, English translations, and an English-to-Chinese index;
about 19 MB). Set `EXPO_PUBLIC_READAI_DICT_MIRROR` to a comma-separated list of mirror
base URLs to try before the GitHub release URL (handy where GitHub is slow or
unreachable); the GitHub URL is always the last entry and unset builds keep the
original behaviour. AI definitions are optional: the lookup card never calls a model
until the "Explain with AI" button is pressed.

## Versioning

Versions are bumped with `node scripts/bump-version.js x.y.z`; releases are tagged
`readai-v<version>` (for example `readai-v1.3.6`). Release details live in the same-named project document in the local docs repository.

## License and attribution

ReadAI is based on ReadAny 1.3.6 and is licensed under **GPL-3.0-or-later** (see
[LICENSE](./LICENSE)). Upstream copyright notices are kept; changes made here are released
under the same license.

The offline dictionary pack is built from [CC-CEDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict)
(CC BY-SA 4.0), [chinese-dictionary](https://github.com/mapull/chinese-dictionary) (MIT) and
[ECDICT](https://github.com/skywind3000/ECDICT) (MIT).

<p align="center">
  <sub>GPL-3.0 · no warranty</sub>
</p>
