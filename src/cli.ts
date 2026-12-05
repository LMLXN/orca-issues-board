import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const REPO_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DISPATCH_PATTERN = /^ctx_[A-Za-z0-9_-]{4,64}$/
const ITEM_REF_PATTERN = /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
const GITHUB_URL_PATTERN = /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(?:\/(?:issues(?:\/\d+|\/new)?|pull\/\d+))?(?:[?#][^\s]*)?$/

export interface ExecCommandOptions {
  timeoutMs?: number
  maxBufferBytes?: number
}

export interface ExecCommandResult {
  stdout: string
  stderr: string
}

export type ExecFileRunner = (
  command: string,
  args: readonly string[],
  options?: ExecCommandOptions
) => Promise<ExecCommandResult>

export interface ResolveCommandContext {
  env?: NodeJS.ProcessEnv
  execPath?: string
  platform?: string
  exists?: (filePath: string) => boolean
}

export function isValidRepo(repo: string): boolean {
  const trimmed = repo.trim()
  if (!REPO_PATTERN.test(trimmed)) return false
  if (trimmed.startsWith('-') || trimmed.includes('..')) return false
  return true
}

export function sanitizeRepo(raw: unknown, fallback = 'LMLXN/sakura-os'): string {
  if (typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  return isValidRepo(trimmed) ? trimmed : fallback
}

export function isSafeGitHubUrl(url: string): boolean {
  return GITHUB_URL_PATTERN.test(url.trim())
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return true
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  if (host === '::1' || host === '0:0:0:0:0:0:0:1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return true
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (ipv4) {
    const a = Number(ipv4[1])
    const b = Number(ipv4[2])
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
  }
  return false
}

export function isSafeImageUrl(raw: string): boolean {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 2048) return false
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') return false
    if (parsed.username || parsed.password) return false
    if (isPrivateOrLocalHostname(parsed.hostname)) return false
    return true
  } catch {
    return false
  }
}

export function isGitHubAttachmentUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim())
    const host = parsed.hostname.toLowerCase()
    if (host === 'github.com' && (parsed.pathname.startsWith('/user-attachments/assets/') || /\/assets\/\d+\//i.test(parsed.pathname))) {
      return true
    }
    if (host === 'private-user-images.githubusercontent.com') return true
    return false
  } catch {
    return false
  }
}

export function isValidDispatchId(id: string): boolean {
  return DISPATCH_PATTERN.test(id.trim())
}

export function isValidItemRef(ref: string | number): boolean {
  return ITEM_REF_PATTERN.test(String(ref).trim())
}

export function isValidAutomationId(id: string): boolean {
  return UUID_PATTERN.test(id.trim())
}

export function isValidIssueNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 9_999_999
}

export function buildCleanEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...baseEnv,
    NO_COLOR: '1',
    GH_PROMPT_DISABLED: '1'
  }
  // Critical: Orca plugin workers run inside Electron with ELECTRON_RUN_AS_NODE=1.
  // Never pass it to child processes so Electron binaries or CLI wrappers behave normally.
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

function normalizeForCompare(filePath: string, isWin: boolean): string {
  const normalized = filePath.replace(/\\/g, '/').replace(/\/+/g, '/')
  return isWin ? normalized.toLowerCase() : normalized
}

function joinDir(dir: string, segments: readonly string[], isWin: boolean): string {
  const sep = isWin ? '\\' : '/'
  const cleanDir = dir.replace(/[\\/]+$/, '')
  return [cleanDir, ...segments].join(sep)
}

function dirNameOf(filePath: string): string {
  const cleaned = filePath.replace(/[\\/]+$/, '')
  const idx = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'))
  return idx > 0 ? cleaned.slice(0, idx) : path.dirname(filePath)
}

export function resolveCommandPath(command: string, ctx: ResolveCommandContext = {}): string {
  if (command !== 'orca') return command

  const env = ctx.env ?? process.env
  const execPath = ctx.execPath ?? process.execPath
  const platform = ctx.platform ?? process.platform
  const exists = ctx.exists ?? existsSync
  const isWin = platform === 'win32'
  const binName = isWin ? 'orca.exe' : 'orca'
  const execNorm = execPath ? normalizeForCompare(execPath, isWin) : ''

  const isElectronHostBinary = (candidate: string): boolean => {
    const norm = normalizeForCompare(candidate, isWin)
    if (execNorm && norm === execNorm) return true
    // Top-level Orca.exe sits right above resources/bin/orca.exe; never invoke the GUI binary as CLI.
    const nestedCli = joinDir(dirNameOf(candidate), ['resources', 'bin', binName], isWin)
    if (normalizeForCompare(nestedCli, isWin) !== norm && exists(nestedCli)) return true
    return false
  }

  const acceptCandidate = (rawCandidate: string | undefined): string | null => {
    const trimmed = rawCandidate?.trim()
    if (!trimmed) return null
    // On Windows, prefer sibling .exe over .cmd/.bat so execFile runs without a shell.
    if (isWin && /\.(?:cmd|bat)$/i.test(trimmed)) {
      const exeSibling = trimmed.replace(/\.(?:cmd|bat)$/i, '.exe')
      if (exists(exeSibling) && !isElectronHostBinary(exeSibling)) return exeSibling
    }
    if (exists(trimmed) && !isElectronHostBinary(trimmed)) return trimmed
    return null
  }

  // 1. Explicit ORCA_CLI_COMMAND override
  const fromEnvVar = acceptCandidate(env.ORCA_CLI_COMMAND)
  if (fromEnvVar) return fromEnvVar

  // 2. Sibling resources/bin/orca(.exe) beside Electron/Node execPath
  if (execPath) {
    const fromExecSibling = acceptCandidate(joinDir(dirNameOf(execPath), ['resources', 'bin', binName], isWin))
    if (fromExecSibling) return fromExecSibling
  }

  // 3. Windows default per-user install location
  if (isWin && env.LOCALAPPDATA) {
    const fromLocalAppData = acceptCandidate(
      joinDir(env.LOCALAPPDATA, ['Programs', 'orca', 'resources', 'bin', 'orca.exe'], true)
    )
    if (fromLocalAppData) return fromLocalAppData
  }

  // 4. Scan PATH entries, preferring resources/bin before any other non-Electron directory
  const rawPath = env.PATH ?? env.Path ?? ''
  if (rawPath) {
    const delimiter = isWin ? ';' : ':'
    const entries = rawPath
      .split(delimiter)
      .map((p) => p.trim().replace(/^"(.*)"$/, '$1'))
      .filter(Boolean)

    for (const dir of entries) {
      if (!/(?:^|[\\/])resources[\\/]bin$/i.test(dir)) continue
      const hit = acceptCandidate(joinDir(dir, [binName], isWin))
      if (hit) return hit
    }

    for (const dir of entries) {
      const hit = acceptCandidate(joinDir(dir, [binName], isWin))
      if (hit) return hit
    }
  }

  return command
}

function summarizeErrorDetail(raw: string): string {
  const withoutAnsi = raw.replace(/\u001b\[[0-9;]*m/g, '')
  const lines = withoutAnsi
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

  const cleanLines = lines.filter((line) => {
    if (/^at\s+/.test(line)) return false
    if (/^node:internal\//i.test(line) || /node:internal\//i.test(line)) return false
    if (/^internal\/modules\//i.test(line)) return false
    if (/^Require stack:/i.test(line)) return false
    if (/^-\s+[A-Za-z]:\\/.test(line)) return false
    if (/^Node\.js\s+v\d+/i.test(line)) return false
    if (/^\^+$/.test(line)) return false
    if (/^code:\s*'MODULE_NOT_FOUND'/.test(line)) return false
    if (/^throw\s+err;?$/i.test(line)) return false
    if (/^[{}[\],;]+$/.test(line)) return false
    return true
  })

  // Prefer the first meaningful Error/description line over a bare "Command failed: ..." header
  let chosen =
    cleanLines.find((l) => !/^Command failed:/i.test(l)) ??
    cleanLines[0] ??
    lines[0] ??
    ''

  chosen = chosen
    .replace(/^Error:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (chosen.length <= 140) return chosen
  return `${chosen.slice(0, 139).trimEnd()}…`
}

export function extractExecErrorMessage(err: unknown, command: string): string {
  if (!err || typeof err !== 'object') return `${command} 执行失败`
  const e = err as {
    code?: string | number
    killed?: boolean
    signal?: string
    stderr?: string | Buffer
    stdout?: string | Buffer
    message?: string
  }
  const stderr =
    typeof e.stderr === 'string'
      ? e.stderr.trim()
      : Buffer.isBuffer(e.stderr)
        ? e.stderr.toString('utf8').trim()
        : ''
  const stdout =
    typeof e.stdout === 'string'
      ? e.stdout.trim()
      : Buffer.isBuffer(e.stdout)
        ? e.stdout.toString('utf8').trim()
        : ''
  if (e.code === 'ENOENT') {
    return command === 'gh'
      ? '未找到 GitHub CLI（gh），请确认已安装并加入 PATH'
      : `未找到命令 ${command}，请确认其在系统 PATH 中可用`
  }
  if (e.killed || e.signal === 'SIGTERM') {
    return `执行 ${command} 超时，请稍后重试`
  }
  const rawDetail = stderr || stdout || e.message || ''
  if (/not logged in|authentication|gh auth login/i.test(rawDetail)) {
    return 'GitHub CLI 尚未登录，请先在终端运行 gh auth login'
  }
  if (/Could not resolve to a Repository|HTTP 404|not found/i.test(rawDetail) && command === 'gh') {
    return `未找到目标 GitHub 仓库或无访问权限（${summarizeErrorDetail(rawDetail)}）`
  }
  if (/Cannot find module|MODULE_NOT_FOUND/i.test(rawDetail)) {
    return `调用 ${command} CLI 路径异常，请检查 Orca 命令行工具配置`
  }
  const summary = summarizeErrorDetail(rawDetail)
  return summary || `${command} 执行失败`
}

export const defaultExecFileRunner: ExecFileRunner = async (command, args, options = {}) => {
  const timeout = options.timeoutMs ?? 20_000
  const maxBuffer = options.maxBufferBytes ?? 16 * 1024 * 1024
  const resolvedCommand = resolveCommandPath(command)
  const env = buildCleanEnv()

  try {
    const res = await execFileAsync(resolvedCommand, [...args], {
      encoding: 'utf8',
      timeout,
      maxBuffer,
      windowsHide: true,
      env
    })
    return {
      stdout: String(res.stdout ?? ''),
      stderr: String(res.stderr ?? '')
    }
  } catch (err) {
    // On Windows, retry once with .exe for bare commands without using a shell.
    const code = err && typeof err === 'object' ? (err as { code?: string }).code : undefined
    if (
      process.platform === 'win32' &&
      code === 'ENOENT' &&
      resolvedCommand === command &&
      !resolvedCommand.endsWith('.exe')
    ) {
      try {
        const res = await execFileAsync(`${resolvedCommand}.exe`, [...args], {
          encoding: 'utf8',
          timeout,
          maxBuffer,
          windowsHide: true,
          env
        })
        return {
          stdout: String(res.stdout ?? ''),
          stderr: String(res.stderr ?? '')
        }
      } catch (retryErr) {
        throw new Error(extractExecErrorMessage(retryErr, command))
      }
    }
    throw new Error(extractExecErrorMessage(err, command))
  }
}
