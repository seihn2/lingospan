import { homedir } from 'node:os'
import { delimiter, isAbsolute, join, posix } from 'node:path'

type ResolveProxy = (url: string) => Promise<string>
let systemProxy: ResolveProxy | undefined

export function setCliProxyResolver(resolve?: ResolveProxy) {
  systemProxy = resolve
}

export function macDesktopPaths(home: string): string[] {
  return ['/Applications', posix.join(home, 'Applications')].flatMap((root) =>
    ['ChatGPT.app', 'Codex.app'].flatMap((app) => {
      const resources = posix.join(root, app, 'Contents', 'Resources')
      return [posix.join(resources, 'codex-cli', 'CodexCLI.app', 'Contents', 'MacOS'), resources]
    })
  )
}

// LaunchServices starts GUI apps with a smaller PATH than Terminal. Respect
// explicit entries first, then try standard per-device installation paths.
export function includeMacCliPaths(env: NodeJS.ProcessEnv) {
  if (process.platform !== 'darwin') return env
  const dirs = new Set([
    ...(env.PATH ?? '').split(delimiter).filter(isAbsolute),
    join(homedir(), '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...macDesktopPaths(homedir())
  ])
  return { ...env, PATH: [...dirs].join(delimiter) }
}

// Use the first OS route for this provider when no environment proxy is set.
// Do not copy PAC files, credentials or device preferences into app storage.
export async function localCliEnvironment(env: NodeJS.ProcessEnv, url: string) {
  const prepared = includeMacCliPaths(env)
  if (
    !systemProxy ||
    Object.keys(prepared).some((key) => /^(HTTP|HTTPS|ALL)_PROXY$/i.test(key) && prepared[key])
  )
    return prepared
  const first = (await systemProxy(url)).split(';', 1)[0].trim()
  if (/^DIRECT$/i.test(first)) return prepared
  const match =
    /^(PROXY|HTTP|HTTPS|SOCKS|SOCKS4|SOCKS5)\s+(\[[a-f0-9:]+\]|[\w.-]+):(\d{1,5})$/i.exec(first)
  // A malformed mandatory proxy must not become an accidental direct request.
  if (!match || Number(match[3]) < 1 || Number(match[3]) > 65535)
    throw new Error('CLI_PROXY_UNAVAILABLE')
  const kind = match[1].toUpperCase()
  const scheme =
    kind === 'HTTPS'
      ? 'https'
      : kind === 'SOCKS5'
        ? 'socks5'
        : kind.startsWith('SOCKS')
          ? 'socks4'
          : 'http'
  const value = scheme + '://' + match[2] + ':' + match[3]
  if (kind.startsWith('SOCKS'))
    return { ...prepared, ALL_PROXY: value, HTTPS_PROXY: value, HTTP_PROXY: value }
  return { ...prepared, HTTPS_PROXY: value, HTTP_PROXY: value }
}
