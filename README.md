# LingoSpan

![LingoSpan 工作台](docs/desk.png)

LingoSpan 是一款面向 Windows x64 和 Apple Silicon Mac 的桌面划词与视频字幕助手。界面默认采用黑色主题与紫色点缀，支持切换主题色、浅色外观或跟随系统。关闭主窗口时应用不会退出，仅隐藏到托盘或菜单栏。

## 模型与服务

输入框边可选择 Codex App 或 Codex CLI，软件分别探测两套运行程序，使用 ChatGPT 登录和各自的模型列表，每次建立临时只读文本会话，不导入 Codex 既有聊天。Fast 为单次请求覆盖，默认跟随本机。

软件同时支持 Claude Code（需先在终端登录）以及 Antigravity 即 agy（基于 ACP，Windows 每次启动前验证本机 v2rayN 代理，不可用则停止）。

自定义 API 支持 OpenAI 格式的 Chat Completions 或 Responses，基础地址填到 `/v1`，支持 HTTPS 或本机 HTTP。配置模型 ID 后，密钥经系统加密保存，修改基础地址需重新填写密钥。

可选的字幕检索工具只搜索本次附带的字幕，使用 Vercel AI SDK 的 ToolLoopAgent，最多运行 3 轮。

## 划词操作

在首页点击「开启划词浮条」即可启用。之后在受支持应用中选中文字并松开鼠标，选区旁会出现单行横条，提供翻译、解释、总结、润色、提问及最多三个固定 Skill。结果小窗支持追问、切换服务和带回主窗口。单纯选中文字不会向模型发送内容。

不开启自动模式也能按快捷键唤起，Windows 使用 Ctrl+Shift+Space，Mac 使用 ⌘⇧Space。Windows 需把光标停在选文处，Mac 需先授权辅助功能。可选兼容取词会临时操作剪贴板，默认关闭。

![划词浮条](docs/bar.png)

## 全屏翻译

全屏翻译用于单次截图翻译鼠标所在屏幕，无后台自动连续截图。首次按 `Ctrl+Shift+Y`（Mac 为 `⌘⇧Y`）打开流程面板，可选择仅翻译一次、保存，或设为通过快捷键直接运行。图层显示期间按同一个快捷键可刷新，按 `Ctrl+Shift+L`（Mac 为 `⌘⇧L`）或通过托盘关闭。

图层显示时底层仍可点击和滚动，页面变化后需重新刷新才能对齐。可设置原文识别语言（依赖系统可用 OCR 语言，Mac 需屏幕录制权限）、目标语言、译文底色不透明度和自然语言要求。内置自然翻译、技术文档和日语精读，支持另存。

使用前请先隐藏敏感内容。软件在本机识别文字位置，仅将识别到的文字发给模型，可能存在误识别或漏译。

## 视频字幕与实时传译

首次使用视频字幕需下载或导入约 239MB 的 SenseVoice 模型。程序采集系统播放混音而非麦克风，通知声可能混入，在本地识别中英日韩粤。请留意权限提示，macOS 14.2+ 需授予系统音频许可。

字幕浮窗自动启用鼠标穿透，可在视频字幕页点滑杆图标调节底色和文字透明度。浮窗显示时，按 Ctrl+Alt+Shift+T 或 Mac ⌘⌥⇧T 可切换穿透，托盘菜单也能操作。

实时传译需手动打开，只翻译此后定稿的句子。本机英语→简中或繁中需先下载 52MB 或 49MB 语言包，离线处理且不会自动转云。选模型传译会将定稿文字发给当前服务，延迟和额度依赖服务。字幕可选句提问、用 Skill 或总结并另行手动发送，导出 SRT/VTT/TXT 会包含已有译文。

详见 [字幕技术方案与实测](docs/captions.md)。

本地模型可从 [Hugging Face 模型仓库](https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/tree/2365baeacb507f821a0c8120fcee3d484dba7a07) 获取，导入含 `model.int8.onnx` 和 `tokens.txt` 的文件夹，并遵守 [SenseVoiceSmall 模型许可](https://huggingface.co/FunAudioLLM/SenseVoiceSmall)。

## 自定义 Skill

在 Skill 页输入一句话描述后按一键创建，软件会用当前模型生成本机文本文件 `SKILL.md`，例如「遇到日语词汇，给出假名、中文释义和两句带翻译的例句」。

生成的 Skill 可马上使用、编辑、导入和导出，在输入框中输入 `/` 调用，至多可将 3 个固定到划词栏。仅在用户主动选择安装后，Skill 才会写入 `~/.agents/skills` 供 Codex 使用，现有同名目录不会被覆盖。请先检查内容再使用，软件不运行生成的脚本。

## 隐私与数据

点击操作前，软件不会自动发送选文。执行操作时，选文和近期上下文会送给当前服务，服务可能按其政策保留。历史默认退出不保存，开启后在本机加密保存。

## 开发与构建

开发需要 Node.js 22.12+，Windows 需 Visual Studio 2022 C++ 桌面工具和 CMake，Mac 需 Xcode 命令行工具。常用命令包括 `npm ci`、`npm run prepareApp`、`npm start`、`npm run dev`、`npm run package:win` 或 `npm run package:mac`、`npm test`。`npm run build:cli` 只构建命令行。

## 命令行示例

构建命令行后，可通过 `node out/cli.cjs` 调用各项功能。

```bash
node out/cli.cjs doctor
node out/cli.cjs models --engine codex-cli
node out/cli.cjs translate --engine codex-app --target English 早安
node out/cli.cjs ask 这段视频有哪些要点 --context notes.srt --json
node out/cli.cjs transcribe sample.wav --model-dir ./sense --format srt
node out/cli.cjs create-skill "遇到日语单词，给出假名和例句" --engine codex-app --out ./my-skills
node out/cli.cjs ask "木漏れ日" --engine codex-cli --skill ./my-skills/生成的目录名/SKILL.md
```

`transcribe` 要求 16kHz PCM16 单声道输入。执行最后一条示例时，请将 `生成的目录名` 替换为实际目录。可选 `--engine api` 及 `--base-url`、`--model`、`--protocol chat` 或 `responses`，密钥通过环境变量 `LINGOSPAN_API_KEY` 传入，注意不要打印实际密钥。

## 设计参考

- [ChatGPT App Server 文档](https://learn.chatgpt.com/docs/app-server)
- [Vercel AI SDK Building Agents](https://ai-sdk.dev/docs/agents/building-agents)
- [Agent Client Protocol 概览](https://agentclientprotocol.com/protocol/v1/overview)
- [selection-hook](https://github.com/0xfullex/selection-hook)
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)

## 许可与复用

LingoSpan 复用了 Penumbra 和 LingoBar 模块。本项目源码公开，采用 CC BY-NC 4.0 非商业许可，详情见 [LICENSE](LICENSE) 和 [NOTICE.md](NOTICE.md)。第三方依赖适用各自许可。
