# NOTICE

LingoSpan project code by seihn2 is licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/legalcode.en). See [LICENSE](LICENSE) and [licenses/Penumbra-LICENSE.txt](licenses/Penumbra-LICENSE.txt) for the license texts.

Attribution and descriptions of changes do not imply endorsement. Third-party software and optional user-downloaded models retain their own licenses and are not relicensed by this repository. No model weights are shipped.

## Upstream Attributions

| LingoSpan Files | Upstream Source | Changes |
| --- | --- | --- |
| `src/harness/codex.ts`, `src/harness/agy.ts`, and `src/harness/local-cli-environment.ts` | [Penumbra](https://github.com/seihn2/penumbra) version 3.5 by seihn2 (private, access may be restricted), adapted from `src/main/services/codex-answer-stream.ts`, `src/main/services/agy-screenshot-answer.ts`, and `src/main/services/local-cli-environment.ts`, respectively | Text and transcript adaptation, new branding, separate runtime detection, and Windows proxy enforcement. Runtime discovery was also informed by `local-screenshot-answer.ts`. |
| `resources/native/SystemAudioCapture.swift` | Audio-only port from Penumbra via seihn2 at [LingoBar](https://github.com/seihn2/lingobar/tree/e3b75d45288133116ae587fa3a41f4ee32a1222e), with original upstream reference Penumbra `0d5cd439e7eb2b6ae314cf473c287962d42adfdb` | Changed names, identifiers, and module paths. |
| `src/audio/native-capture.ts` | Audio-only port from Penumbra via seihn2 at [LingoBar](https://github.com/seihn2/lingobar/tree/e3b75d45288133116ae587fa3a41f4ee32a1222e), originally `src/main/services/native-system-audio.ts` at Penumbra `0d5cd439e7eb2b6ae314cf473c287962d42adfdb` | Changed names, identifiers, and module paths. |
| `src/audio/native-protocol.ts` | Audio-only port from Penumbra via seihn2 at [LingoBar](https://github.com/seihn2/lingobar/tree/e3b75d45288133116ae587fa3a41f4ee32a1222e), originally `src/shared/native-system-audio.ts` at Penumbra `0d5cd439e7eb2b6ae314cf473c287962d42adfdb` | Changed names, identifiers, and module paths. |
| `resources/native/windows` and Windows build script | Audio-only port from Penumbra via seihn2 at [LingoBar](https://github.com/seihn2/lingobar/tree/e3b75d45288133116ae587fa3a41f4ee32a1222e), with original upstream reference Penumbra `1b023aad26fc601045fc7948fe16666272d37661` | Changed branding and CMake discovery. |
| `scripts/build-native.cjs` | [LingoBar](https://github.com/seihn2/lingobar/tree/e3b75d45288133116ae587fa3a41f4ee32a1222e) by seihn2 | Derived from LingoBar and renamed. |
| `src/shared/accent.ts` | `src/shared/accent-color.ts` from [Penumbra](https://github.com/seihn2/penumbra) 3.5 (private) by seihn2 | Adapted for workbench and floating window color schemes. |
| `src/main/ocr.ts` | `src/main/take-screenshot.ts` from [Penumbra](https://github.com/seihn2/penumbra) 3.5 (private) by seihn2 | Referenced the display selection by display ID and screenshot capture logic, reworked into an in-memory bitmap for the matching display and local OCR. No other parts were copied. |

LingoSpan includes @browsermt/bergamot-translator 0.4.9 under the MPL-2.0 license from https://github.com/browsermt/bergamot-translator, adapted for offline use via scripts/bergamot.cjs. The original source and WASM files are available from https://registry.npmjs.org/@browsermt/bergamot-translator/-/bergamot-translator-0.4.9.tgz, and a copy of the license is stored at licenses/Bergamot-MPL-2.0.txt. At runtime, users may optionally download language packs from Mozilla Remote Settings (source at https://github.com/mozilla/translations). This repository does not include any models.

## Japanese lookups

The separately packaged Japanese-Chinese definitions come from [LingoShelf's Japanese dictionary](https://github.com/seihn2/lingoshelf/releases/tag/dictionary-packs-v1), Chinese Wiktionary contributors ([entry histories](https://zh.wiktionary.org/)), and the [Wiktextract](https://kaikki.org/dictionary/rawdata.html) extraction by Tatu Ylönen and contributors. Definitions are indexed with synonyms and without phonetics. The adapted definitions (glosses.dat) remain under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See japanese/ATTRIBUTION.txt and SOURCES.txt.

Inflected forms and readings (ipadic.dat) are reindexed from the IPADIC data of [kuromoji.js 0.1.2](https://github.com/takuyaa/kuromoji.js), © Takuya Asano, Atilika Inc. and contributors. See japanese/NOTICE.md for the full IPADIC terms and japanese/LICENSE-2.0.txt. The build tools are not required at runtime.
