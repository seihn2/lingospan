# 视频字幕的技术方案

LingoSpan 可以把电脑正在播放的视频、播客和网课声音转成字幕，即使片源没有字幕也能使用。整个流程只读取音频输出流，不读取画面，也不读取网页字幕轨。

## 看视频时怎么用

播放内容后，用户手动开始采集即可看到浮窗字幕。程序捕获的是全机输出设备的混音，不含麦克风，也不会把音频保存成文件。打开视频字幕页的滑杆图标，可以分别调整底色和文字透明度，默认底色透明 58%，文字透明 0%。

浮窗默认开启鼠标穿透，方便直接点击下面的播放器。关闭穿透后，就能拖动调整浮窗位置。仅在浮窗显示时，可通过快捷键切换穿透状态，Windows 按 Ctrl+Alt+Shift+T，Mac 按 ⌘⌥⇧T。如果遇到快捷键冲突，也能从主窗口或托盘与菜单栏切换。导出的 SRT、VTT 和 TXT 会包含已经生成的译文，选句、总结和 Skill 则需另外手动发送。

![字幕浮窗设置](captions.png)

## 简洁的数据流

整条链路分成采集、识别和传译三段，各环节相对独立。

1. 音频捕获 → 经适配复用的 Penumbra 音频辅助程序在 Windows x64 使用 WASAPI 回放捕获，在 Mac Apple Silicon 14.2+ 使用 Core Audio Tap（需系统授权）。
2. 格式统一 → 将音频规整为 16kHz、16 位有符号、单声道 PCM。
3. 语音分句与识别 → 分段后交给 sherpa-onnx 独立子进程运行 SenseVoice，输出草稿和定稿。
4. 可选传译 → 仅将定稿送入独立队列，译完按编号回写到界面与导出内容。

## 为什么字幕会变

程序以 20ms RMS 自适应音量阈值判断是否有语音，开头最多保留 240ms，减少吞掉首音的情况。累积到足够语音后，大约每 1.1 秒重新识别一次当前片段。随着后面词语补全，草稿会不断修订，因此不能称作逐字实时。

片段通常在静音 400ms 后定稿。如果说话一直不断，达到 5.4 秒后可以借着 100ms 的短停顿提前切开，到约 8 秒则强制切段。时间戳按音频时钟打点，过时的草稿会被合并，定稿排队过长时会明确暂停转写，避免持续滞后。

## 原文与两条传译路径

原文识别全部在本机完成。首次按需下载或导入约 239MB 的 SenseVoice INT8 模型，由 sherpa-onnx 独立子进程以 CPU 双线程运行，可自动识别普通话、粤语、英语、日语和韩语。

实时传译默认关闭，开启后只翻译已经定稿的句子。两条路径各自分离，失败也不会相互切换。

- 本机路径支持英语转简中或繁中。首次另下约 52MB 或 49MB 的 Mozilla 语言包，经过 SHA256 核验后交由 Bergamot WASM 独立进程执行。预热完成后不向外发数据，失败也不会自动转云。
- 模型路径服务其他语言，可选当前模型，包括 Codex App/CLI、Claude Code、agy 和第三方 API。开启后只发送定稿文字和指令，不发送音频。实际表现取决于网络与额度，响应变慢会产生积压。

传译使用单独队列并按编号回写，每批最多 8 句。当待译队列已有 32 句时又来新句，程序会停掉传译，仅保留原文显示。

## 实测表

下表数据来自 Windows 隔离测试，按真实播放速度向程序注入三句合成英文 PCM，完整走通真实 ASR、本地翻译和 UI。测试不包含物理设备回采耗时，不能算作通用延迟承诺。

| 测试项 | 实测结果 | 备注 |
| --- | --- | --- |
| 打开服务到就绪 | 约 3.51 秒 | 本地服务启动 |
| 就绪后首条草稿 | 1.27 秒 | 音频持续注入 |
| 三句定稿时刻 | 2.569、5.717、9.395 秒 | 均从就绪起算 |
| 本机简中译文 | 分别晚 51、31、34 毫秒 | 相对该句定稿 |
| 草稿修订样例 | Bird Mike 改为 bird migration | 上下文补全修正 |
| Codex App 繁中 | 首句定稿后又等约 63 秒 | 另一次同样三句测试 |

实测里本机译文紧跟定稿返回，云端模型耗时差异较大。需要跟读时建议走本机路线，避免按统一延迟预期。

## 局限

当前仅捕获全机混音，系统通知和其他标签页的声音可能混入，不支持指定单个进程或分离说话人。程序不能把画面内的纯文字当成语音转写，音乐也可能干扰识别。本机翻译目前仅覆盖英转简中与繁中。此外，Mac 版本仅完成构建，实机尚未验证。

## 源码链接

核心实现分布在以下源码文件中。

- [src/audio/segments.ts](../src/audio/segments.ts) 分段
- [src/audio/offline.ts](../src/audio/offline.ts) 模型加载与解码
- [src/audio/recognizer.ts](../src/audio/recognizer.ts) 独立语音识别进程
- [src/audio/session.ts](../src/audio/session.ts) 捕获与识别调度
- [src/audio/interpreter.ts](../src/audio/interpreter.ts) 本地翻译引擎
- [src/harness/translate.ts](../src/harness/translate.ts) 待译队列与模型翻译
- [src/main/windows.ts](../src/main/windows.ts) 浮窗与穿透控制

用到的开源项目和模型包括 [SenseVoice](https://huggingface.co/FunAudioLLM/SenseVoiceSmall)、[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)、[Mozilla Translations](https://github.com/mozilla/translations) 和 [Bergamot](https://github.com/browsermt/bergamot-translator)。
