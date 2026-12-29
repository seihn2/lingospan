const messages: Record<string, string> = {
  AGY_PROXY_UNAVAILABLE: '请先启动 v2rayN 并检查本机代理。为避免直连，已停止启动 agy。',
  AGY_LOGIN_REQUIRED: '请在终端完成 agy 登录或账号验证，再重试。',
  CLAUDE_LOGIN_REQUIRED: '请在终端运行 claude 并登录后重试。',
  CODEX_LOGIN_REQUIRED: '请先用 ChatGPT 登录所选的 Codex 版本。',
  CLI_MISSING: '没有找到所选程序。请安装后刷新，或切换模型服务。',
  CLI_FAILED: '本机工具没有完成请求。请检查登录、网络和工具版本。',
  CLI_PROXY_UNAVAILABLE: '本机代理不可用，请检查网络设置。',
  CLI_EMPTY: '模型没有返回文字，请重试或切换模型。',
  CLI_MODEL_UNAVAILABLE: '当前工具或账号无法使用这个模型，试试默认模型。',
  CLI_TIMEOUT: '等待回复超时。可以重新发送，或切换服务。',
  CLI_LIMIT: '当前模型暂时没有可用额度，请检查用量或稍后再试。',
  API_ORIGIN: '请填写 HTTPS 接口地址。本机 localhost 或 127.0.0.1 可以使用 HTTP。',
  API_MODEL: '请在设置里填写服务提供的模型 ID。',
  API_KEY: '请检查 API 密钥和模型访问权限。',
  API_NOT_FOUND: '找不到该接口或模型。请检查基础地址、接口类型和模型 ID。',
  API_BAD_REQUEST: '服务未接受请求。请核对模型和接口类型，或关闭字幕检索工具。',
  API_FAILED: '模型服务连接失败，请检查地址、代理和服务状态。',
  VAULT: '系统安全存储不可用。请恢复系统凭据，或使用无需密钥的本地服务。',
  CONFIG: '设置没有保存，请检查输入后重试。',
  INPUT: '请输入问题，或重新选择一段文字。',
  LIMIT: '内容太长，请缩小选区后再试。',
  BUSY: '回答仍在生成，请等它完成或先点停止。',
  ABORT: '已停止。',
  NO_SELECTION: '未能读取选区。可以复制后粘贴到输入框，或开启兼容取词。',
  EXCLUDED: '该应用已从划词范围排除。',
  SELECTION_PERMISSION: '无法启用划词。请检查系统辅助功能权限后重试。',
  DOWNLOAD_FAILED: '模型下载中断。请检查网络后重试，或导入已下载的模型文件夹。',
  MODEL_INVALID: '未找到匹配的模型文件，或文件校验未通过。',
  MODEL_LOAD: '本地语音识别无法启动，请检查模型和系统版本。',
  AUDIO_PERMISSION: '请在系统设置里允许访问系统音频，再重新启动应用。',
  AUDIO_UNSUPPORTED: '系统音频转写需要 Windows x64 或 macOS 14.2 及以上版本。',
  AUDIO_FAILED: '获取系统音频失败。请检查播放设备与系统权限。',
  AUDIO_BACKLOG: '本机识别速度跟不上播放，转写已暂停。已处理的字幕仍可导出。',
  HISTORY: '无法读取或保存本机对话记录。',
  EXPORT: '导出失败，请选择其他保存位置。',
  WAV_FORMAT: '请使用 16 kHz、16 位、单声道的 PCM WAV 文件。',
  LOCAL_TRANSLATION: '本机翻译未能完成。请检查语言包。原文将继续转写，不会自动切换到在线服务。',
  TRANSLATION_FORMAT: '译文没有保留行号，已保留原文。请更换模型或缩短文字后重试。',
  TRANSLATION_BACKLOG: '译文等待过久，已暂停传译，原文转写继续。',
  SCREEN_CAPTURE: '获取屏幕失败。请检查屏幕录制权限及显示器连接。',
  OCR_EMPTY: '没有识别到可翻译的文字。可手动选择原文语言再试。',
  OCR_FAILURE: '系统文字识别未能启动，请检查语言包和应用安装。',
  OCR_LANGUAGE: '系统没有安装所选的识别语言，请更换原文语言或安装对应的系统语言包。',
  INVALID_SKILL: '未能读取技能内容。请检查名称、用途和指令后重试。',
  SKILL_EXISTS: '已存在同名 Skill。原文件没有改动，请使用其他名称。',
  SKILL_WRITE: '无法保存技能，请检查目标文件夹权限。',
  PIN_LIMIT: '划词浮条最多固定三个 Skill，请先取消固定其中一个。',
  INTERNAL: '操作未完成，请重试。'
}
export function errorCode(e: unknown, fallback = 'INTERNAL') {
  if (e instanceof Error && e.name === 'TimeoutError') return 'CLI_TIMEOUT'
  if (e instanceof Error && e.name === 'AbortError') return 'ABORT'
  const code = e instanceof Error ? e.message : String(e)
  return Object.hasOwn(messages, code) ? code : fallback
}
export function message(code: string) {
  return messages[errorCode(code)]
}
