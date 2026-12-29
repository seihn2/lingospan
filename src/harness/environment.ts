import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { includeMacCliPaths, localCliEnvironment, macDesktopPaths } from './local-cli-environment'

type Binary = 'codex-app' | 'codex-cli' | 'claude'
const exec = promisify(execFile)
const win = process.platform === 'win32'
const arch = process.arch === 'arm64' ? 'arm64' : 'x64'

export function childEnvironment(kind: Binary | 'agy' | 'audio') {
  // Never inherit the key configured for the HTTP adapter, agent parent state
  // or unrelated credentials when spawning a local tool.
  const allowed =
    /^(?:PATH|PATHEXT|HOME|USER|USERPROFILE|USERNAME|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES(?:\(X86\))?|SYSTEMROOT|WINDIR|SYSTEMDRIVE|HOMEDRIVE|HOMEPATH|COMSPEC|TEMP|TMP|TMPDIR|LANG|LC_[A-Z_]+|XDG_[A-Z_]+|ALL_PROXY|NO_PROXY|HTTPS?_PROXY|SSL_CERT_(?:FILE|DIR)|NODE_EXTRA_CA_CERTS|SSH_AUTH_SOCK)$/i
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (
      allowed.test(key) ||
      (kind.startsWith('codex') && key === 'CODEX_HOME') ||
      (kind === 'claude' &&
        /^(?:CLAUDE_CONFIG_DIR|CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_(?:API_KEY|AUTH_TOKEN|BASE_URL))$/.test(
          key
        ))
    )
      env[key] = value
  }
  env.NO_COLOR = '1'
  return includeMacCliPaths(env)
}

async function firstUsable(paths: string[]) {
  for (const path of new Set(paths)) {
    try {
      if (isAbsolute(path) && (await stat(path)).isFile()) {
        await access(path, constants.X_OK)
        return path
      }
    } catch {
      /* try the next installed binary */
    }
  }
}

// Keep the two Codex installations separate even if they share an account and cache.
async function desktopPaths(signal: AbortSignal): Promise<string[]> {
  if (process.platform === 'darwin') return macDesktopPaths(homedir()).map((d) => join(d, 'codex'))
  if (!win) return []
  const powershell = join(
    process.env.SystemRoot || 'C:/Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  )
  const code = [
    'Get-AppxPackage -Name OpenAI.Codex',
    "Where-Object { $_.PackageFamilyName -eq 'OpenAI.Codex_2p2nqsd0c76g0' -and $_.SignatureKind -eq 'Store' }",
    'Select-Object -First 1 -ExpandProperty InstallLocation'
  ].join(' | ')
  const location = await exec(powershell, ['-NoProfile', '-NonInteractive', '-Command', code], {
    windowsHide: true,
    signal,
    timeout: 9000,
    maxBuffer: 16384
  })
    .then((r) => r.stdout.trim())
    .catch(() => '')
  signal.throwIfAborted()
  return isAbsolute(location) ? [join(location, 'app', 'resources', 'codex.exe')] : []
}

export function cliPaths(kind: 'codex-cli' | 'claude', env = process.env) {
  const name = kind === 'claude' ? 'claude' : 'codex'
  const dirs = (env.PATH ?? '')
    .split(delimiter)
    .map((d) => d.trim().replace(/^"|"$/g, ''))
    .filter(isAbsolute)
  dirs.push(join(homedir(), '.local', 'bin'))
  if (!win) dirs.push('/usr/local/bin', '/opt/homebrew/bin')
  if (win && env.APPDATA) dirs.push(join(env.APPDATA, 'npm'))
  return dirs.flatMap((dir) => {
    if (!win) return [join(dir, name)]
    const files = [join(dir, name + '.exe')]
    if (kind === 'codex-cli') {
      const vendor = join(
        dir,
        'node_modules',
        '@openai',
        'codex',
        'node_modules',
        '@openai',
        'codex-win32-' + arch,
        'vendor',
        (arch === 'arm64' ? 'aarch64' : 'x86_64') + '-pc-windows-msvc'
      )
      files.push(join(vendor, 'bin', 'codex.exe'), join(vendor, 'codex', 'codex.exe'))
    } else {
      const npm = join(dir, 'node_modules', '@anthropic-ai', 'claude-code')
      files.push(
        join(npm, 'bin', 'claude.exe'),
        join(npm, 'node_modules', '@anthropic-ai', 'claude-code-win32-' + arch, 'claude.exe')
      )
    }
    return files
  })
}

// Windows Store discovery launches PowerShell. Recheck the cached file on
// every call. Refresh an expired but still usable installation in the
// background so that a short translation never waits for PowerShell.
let desktopFile: { path: string; until: number } | undefined
let desktopScan: Promise<string | undefined> | undefined
function rescan() {
  if (!desktopScan)
    desktopScan = desktopPaths(AbortSignal.timeout(11000))
      .then(firstUsable)
      .then((binary) => {
        if (binary) desktopFile = { path: binary, until: Date.now() + 60000 }
        return binary
      })
      .finally(() => {
        desktopScan = undefined
      })
  return desktopScan
}
export async function executable(kind: Binary, signal: AbortSignal) {
  signal.throwIfAborted()
  const current = desktopFile
  if (kind === 'codex-app' && current && (await firstUsable([current.path]))) {
    if (current.until <= Date.now()) void rescan().catch(() => {})
    signal.throwIfAborted()
    return current.path
  }
  const binary = kind === 'codex-app' ? await rescan() : await firstUsable(cliPaths(kind))
  signal.throwIfAborted()
  if (!binary) throw new Error('CLI_MISSING')
  return binary
}

export async function runtime(kind: Binary, signal: AbortSignal) {
  const file = await executable(kind, signal)
  const env = await localCliEnvironment(
    childEnvironment(kind),
    kind === 'claude' ? 'https://api.anthropic.com' : 'https://chatgpt.com'
  )
  return { executable: file, env }
}

export async function versionOf(kind: Binary, signal: AbortSignal) {
  const path = await executable(kind, signal)
  const result = await exec(path, ['--version'], {
    windowsHide: true,
    signal,
    timeout: 12000,
    maxBuffer: 16384,
    env: childEnvironment(kind)
  }).catch(() => null)
  return result?.stdout.match(/\b\d+\.\d+\.\d+(?:[-+.][a-zA-Z0-9.-]+)?/)?.[0] || ''
}

export async function claudeAuth(signal: AbortSignal) {
  const binary = await executable('claude', signal)
  const result = await exec(binary, ['auth', 'status', '--json'], {
    windowsHide: true,
    signal,
    timeout: 12000,
    maxBuffer: 32000,
    env: childEnvironment('claude')
  })
    .then((r) => r.stdout)
    .catch((e) => (typeof e?.stdout === 'string' ? e.stdout : ''))
  try {
    const { loggedIn } = JSON.parse(result)
    if (typeof loggedIn === 'boolean') return loggedIn
  } catch {
    /* Earlier versions may lack JSON status; do not infer login. */
  }
  return undefined
}
