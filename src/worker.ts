import type { OrcaWorkerApi } from 'orca/worker'
import type { JsonValue } from 'orca/host'
import {
  defaultExecFileRunner,
  isGitHubAttachmentUrl,
  isSafeImageUrl,
  isValidAutomationId,
  isValidDispatchId,
  isValidIssueNumber,
  isValidItemRef,
  isValidRepo,
  sanitizeRepo,
  type ExecFileRunner
} from './cli'
import { buildDemoBoardSnapshot, buildDemoIssueDetail } from './demo'
import {
  buildFusedIssues,
  buildStatusBarPatch,
  computeBoardCounts,
  computeFusedStatus,
  FUSED_STATUS_LABELS,
  matchIssueToOrca
} from './fusion'
import {
  buildParsedWorkerProcess,
  matchSignedImageUrl,
  parseAutomationsJson,
  parseBotItemShowJson,
  parseBotItemsJson,
  parseBotItemsText,
  parseBotWorkListJson,
  parseBotWorkListText,
  parseGhHtmlImageUrls,
  parseGhIssueDetailJson,
  parseGhIssuesJson,
  parseGhReposJson,
  parseWorkerReadPageJson,
  parseWorkerShowJson,
  type ParsedGhRepoEntry,
  type RawWorkerReadPage
} from './parsers'
import {
  DEFAULT_SETTINGS,
  type BoardSnapshot,
  type CloseIssueResult,
  type FocusTargetInfo,
  type FocusWorkResult,
  type GitHubIssue,
  type GitHubRepoOption,
  type IssueDetailPayload,
  type IssueImageResult,
  type LiveAgentInfo,
  type LiveWorkspaceInfo,
  type OrcaAutomationInfo,
  type OrcaItemDetail,
  type OrcaItemSummary,
  type OrcaWorkEntry,
  type ParsedWorkerProcess,
  type PluginSettings,
  type RepoListResult,
  type TriggerSweepResult,
  type WorkerRuntimeInfo
} from './types'

const CACHE_STORAGE_KEY = 'sakura.issues.cache.v1'
const ACTIVE_REPO_STORAGE_KEY = 'sakura.issues.activeRepo.v1'
const RECENT_REPOS_STORAGE_KEY = 'sakura.issues.recentRepos.v1'
const REPO_LIST_CACHE_TTL_MS = 120_000
const MAX_RECENT_REPOS = 10
const PREFERRED_AUTOMATION_NAME = '每15分钟巡检并处理SakuraOS议题'
const MAX_ITEM_PAGES = 4
const MAX_WORKER_READ_PAGES = 5
const EVENT_REFRESH_DEBOUNCE_MS = 2_500
const EVENT_REFRESH_MIN_GAP_MS = 10_000
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const IMAGE_CHUNK_CHARS = 512 * 1024
const IMAGE_CACHE_MAX_ITEMS = 24
const IMAGE_CACHE_TTL_MS = 30 * 60_000
const SIGNED_URL_CACHE_TTL_MS = 180_000
const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp'
])

const RESUMABLE_AGENTS = new Set([
  'claude',
  'codebuddy',
  'codex',
  'qoder',
  'qoder-cn',
  'qwen-code',
  'antigravity',
  'opencode',
  'opencode2',
  'pi',
  'mimo-code',
  'droid',
  'grok',
  'devin',
  'omp',
  'prime-agent',
  'copilot',
  'cursor',
  'kimi',
  'muse',
  'zcode',
  'dsh',
  'jcode',
  'kiro',
  'hermes'
] as const)

type ResumableAgent =
  | 'claude'
  | 'codebuddy'
  | 'codex'
  | 'qoder'
  | 'qoder-cn'
  | 'qwen-code'
  | 'antigravity'
  | 'opencode'
  | 'opencode2'
  | 'pi'
  | 'mimo-code'
  | 'droid'
  | 'grok'
  | 'devin'
  | 'omp'
  | 'prime-agent'
  | 'copilot'
  | 'cursor'
  | 'kimi'
  | 'muse'
  | 'zcode'
  | 'dsh'
  | 'jcode'
  | 'kiro'
  | 'hermes'

function toResumableAgent(raw: string | null | undefined): ResumableAgent {
  const normalized = (raw || 'antigravity').trim().toLowerCase()
  if ((RESUMABLE_AGENTS as ReadonlySet<string>).has(normalized)) {
    return normalized as ResumableAgent
  }
  return 'antigravity'
}

export interface FetchedImageBytes {
  status: number
  contentType: string
  bytes: Uint8Array
}

export type ImageFetcher = (url: string, timeoutMs?: number) => Promise<FetchedImageBytes>

const defaultImageFetcher: ImageFetcher = async (url, timeoutMs = 20_000) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal
    })
    const contentType = res.headers.get('content-type') || ''
    const contentLen = Number(res.headers.get('content-length') || '0')
    if (Number.isFinite(contentLen) && contentLen > MAX_IMAGE_BYTES) {
      throw new Error('图片体积超过 8 MB 限制')
    }
    const buf = new Uint8Array(await res.arrayBuffer())
    if (buf.byteLength > MAX_IMAGE_BYTES) {
      throw new Error('图片体积超过 8 MB 限制')
    }
    return { status: res.status, contentType, bytes: buf }
  } finally {
    clearTimeout(timer)
  }
}

export interface WorkerDeps {
  execFile: ExecFileRunner
  fetchImage: ImageFetcher
  now: () => number
}

const defaultDeps: WorkerDeps = {
  execFile: defaultExecFileRunner,
  fetchImage: defaultImageFetcher,
  now: () => Date.now()
}

let activeDeps: WorkerDeps = defaultDeps

export function __setDepsForTests(overrides?: Partial<WorkerDeps>): void {
  activeDeps = overrides ? { ...defaultDeps, ...overrides } : defaultDeps
}

function sanitizeSettings(raw: Record<string, unknown>): PluginSettings {
  const repo = sanitizeRepo(raw.repo, DEFAULT_SETTINGS.repo)
  const rawBot = typeof raw.botName === 'string' ? raw.botName.trim() : ''
  const botName = rawBot && rawBot.length <= 80 && !rawBot.startsWith('-') ? rawBot : DEFAULT_SETTINGS.botName
  const pollRaw = Number(raw.pollIntervalSeconds)
  const pollIntervalSeconds = Number.isFinite(pollRaw)
    ? Math.max(15, Math.min(600, Math.round(pollRaw)))
    : DEFAULT_SETTINGS.pollIntervalSeconds
  const showClosedByDefault =
    typeof raw.showClosedByDefault === 'boolean' ? raw.showClosedByDefault : DEFAULT_SETTINGS.showClosedByDefault

  return { repo, botName, pollIntervalSeconds, showClosedByDefault }
}

function pickSweepAutomation(
  automations: readonly OrcaAutomationInfo[],
  repo: string
): OrcaAutomationInfo | null {
  const exact = automations.find((a) => a.name.trim() === PREFERRED_AUTOMATION_NAME)
  if (exact) return exact
  const lowerRepo = repo.toLowerCase()
  const byRepo = automations.find(
    (a) => a.enabled && (a.prompt.toLowerCase().includes(lowerRepo) || a.name.toLowerCase().includes(lowerRepo))
  )
  if (byRepo) return byRepo
  return (
    automations.find((a) => a.enabled && (/议题|issues?/i.test(a.name) || /gh\s+issue/i.test(a.prompt))) ?? null
  )
}

function workspaceDisplayName(workspaceId: string | null, workspaces: readonly LiveWorkspaceInfo[]): string | null {
  if (!workspaceId) return null
  const hit = workspaces.find((w) => w.id === workspaceId)
  if (hit) return hit.branch ? `${hit.name} (${hit.branch})` : hit.name
  const afterSep = workspaceId.includes('::') ? workspaceId.split('::').pop() || workspaceId : workspaceId
  const segments = afterSep.replace(/\\/g, '/').split('/').filter(Boolean)
  return segments.slice(-2).join('/') || afterSep
}

let activeStop: (() => Promise<void>) | null = null

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  if (activeStop) await activeStop()

  const deps = activeDeps
  let disposed = false
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let eventDebounceTimer: ReturnType<typeof setTimeout> | null = null
  let inFlightRefresh: { repo: string; promise: Promise<BoardSnapshot> } | null = null
  let refreshSeq = 0
  let lastEventRefreshMs = 0
  const disposables: Array<{ dispose(): void }> = []

  let settings: PluginSettings = { ...DEFAULT_SETTINGS }
  try {
    const rawSettings = (await orca.settings.get()) as Record<string, unknown>
    settings = sanitizeSettings(rawSettings)
  } catch {
    settings = { ...DEFAULT_SETTINGS }
  }

  let activeRepo: string = settings.repo
  let recentRepos: string[] = []
  try {
    const storedRepo = await orca.storage.get(ACTIVE_REPO_STORAGE_KEY)
    if (typeof storedRepo === 'string' && isValidRepo(storedRepo)) {
      activeRepo = storedRepo.trim()
    }
    const storedRecent = await orca.storage.get(RECENT_REPOS_STORAGE_KEY)
    if (Array.isArray(storedRecent)) {
      recentRepos = storedRecent
        .filter((x): x is string => typeof x === 'string' && isValidRepo(x))
        .map((x) => x.trim())
        .slice(0, MAX_RECENT_REPOS)
    }
  } catch {
    // Ignore storage read issues on startup
  }

  const isViewingAutoRepo = (repo = activeRepo): boolean =>
    repo.trim().toLowerCase() === settings.repo.trim().toLowerCase()

  let cachedGitHubIssues: GitHubIssue[] = []
  let cachedItems: OrcaItemSummary[] = []
  let cachedWorks: OrcaWorkEntry[] = []
  let cachedAutomations: OrcaAutomationInfo[] = []
  let cachedLiveWorkspaces: LiveWorkspaceInfo[] = []
  let cachedLiveAgents: LiveAgentInfo[] = []
  let cachedGhRepos: { repos: ParsedGhRepoEntry[]; fetchedAtMs: number } | null = null

  const imageDataCache = new Map<string, { base64: string; contentType: string; cachedAtMs: number }>()
  const signedUrlsCache = new Map<string, { urls: string[]; fetchedAtMs: number; includesComments: boolean }>()
  const signedUrlsInFlight = new Map<string, Promise<string[]>>()

  let snapshot: BoardSnapshot = {
    repo: activeRepo,
    autoRepo: settings.repo,
    isAutoManagedRepo: isViewingAutoRepo(activeRepo),
    botName: settings.botName,
    settings,
    issues: [],
    counts: computeBoardCounts([]),
    lastSyncedAtMs: null,
    syncing: false,
    error: null,
    cliWarnings: [],
    automationName: null,
    automationId: null,
    isDemo: false
  }

  // Restore last cached snapshot from plugin storage for instant first paint
  try {
    const stored = await orca.storage.get(CACHE_STORAGE_KEY)
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      const rec = stored as unknown as Partial<BoardSnapshot>
      if (rec.repo === activeRepo && Array.isArray(rec.issues)) {
        snapshot = {
          ...snapshot,
          issues: rec.issues,
          counts: computeBoardCounts(rec.issues),
          lastSyncedAtMs: typeof rec.lastSyncedAtMs === 'number' ? rec.lastSyncedAtMs : null,
          automationName: typeof rec.automationName === 'string' ? rec.automationName : null,
          automationId: typeof rec.automationId === 'string' ? rec.automationId : null,
          isDemo: false
        }
      }
    }
  } catch {
    // Ignore cache read issues on startup
  }

  async function persistRepoSelection(): Promise<void> {
    if (disposed) return
    try {
      await orca.storage.set(ACTIVE_REPO_STORAGE_KEY, activeRepo)
      await orca.storage.set(RECENT_REPOS_STORAGE_KEY, recentRepos as unknown as JsonValue)
    } catch {
      // Ignore storage write issues
    }
  }

  async function persistSnapshot(): Promise<void> {
    if (disposed || snapshot.isDemo) return
    try {
      const compact: Record<string, unknown> = {
        repo: snapshot.repo,
        botName: snapshot.botName,
        issues: snapshot.issues.slice(0, 50),
        lastSyncedAtMs: snapshot.lastSyncedAtMs,
        automationName: snapshot.automationName,
        automationId: snapshot.automationId
      }
      await orca.storage.set(CACHE_STORAGE_KEY, compact as unknown as JsonValue)
    } catch {
      // Storage unavailable during shutdown or restricted host
    }
  }

  async function updateStatusBar(): Promise<void> {
    if (disposed || !orca.host.has('statusBar.update')) return
    const patch = buildStatusBarPatch(snapshot.repo, snapshot.counts, snapshot.error, snapshot.syncing)
    try {
      await orca.host.call('statusBar.update', patch)
    } catch {
      // Status bar unavailable in headless host
    }
  }

  function broadcastSnapshot(): void {
    if (disposed) return
    try {
      orca.panels.post('issues.state', snapshot)
    } catch {
      // No open panel listening
    }
    void updateStatusBar()
  }

  async function readLiveHostState(): Promise<{
    workspaces: LiveWorkspaceInfo[]
    agents: LiveAgentInfo[]
  }> {
    const workspaces: LiveWorkspaceInfo[] = []
    const agents: LiveAgentInfo[] = []

    if (orca.host.has('workspace.list')) {
      try {
        const res = await orca.host.call('workspace.list', { includeStatus: true })
        for (const ws of res.workspaces || []) {
          workspaces.push({
            id: ws.id,
            name: ws.name,
            path: ws.path,
            branch: ws.branch ?? null,
            statusState: ws.status?.state ?? null,
            terminalCount: ws.status?.terminalCount ?? 0,
            lastActivityAt: ws.status?.lastActivityAt ?? null
          })
        }
      } catch {
        // Ignore if workspace.list unavailable
      }
    }

    if (orca.host.has('agents.list')) {
      try {
        const res = await orca.host.call('agents.list')
        for (const ag of res.agents || []) {
          agents.push({
            terminalId: ag.terminalId ?? null,
            title: ag.title ?? null,
            agent: ag.agent ?? null,
            state: ag.state,
            sessionId: ag.sessionId ?? null,
            taskTitle: ag.task?.title ?? null,
            workspaceId: null
          })
        }
      } catch {
        // Ignore if agents.list unavailable
      }
    }

    return { workspaces, agents }
  }

  async function fetchGitHubIssues(repo: string): Promise<GitHubIssue[]> {
    const res = await deps.execFile(
      'gh',
      [
        'issue',
        'list',
        '-R',
        repo,
        '--state',
        'all',
        '--limit',
        '50',
        '--json',
        'number,title,body,state,stateReason,author,labels,createdAt,updatedAt,closedAt,url,comments'
      ],
      { timeoutMs: 25_000 }
    )
    return parseGhIssuesJson(res.stdout)
  }

  async function fetchOrcaItems(botName: string): Promise<OrcaItemSummary[]> {
    const all: OrcaItemSummary[] = []
    let cursor: string | null = null
    for (let page = 0; page < MAX_ITEM_PAGES; page++) {
      const args = ['bot', 'item', 'list', '--bot', botName, '--all', '--limit', '100', '--json']
      if (cursor) args.push('--cursor', cursor)
      try {
        const res = await deps.execFile('orca', args, { timeoutMs: 15_000 })
        const parsed = parseBotItemsJson(res.stdout)
        if (parsed.items.length > 0) {
          all.push(...parsed.items)
        } else if (page === 0 && res.stdout.trim() && !res.stdout.trim().startsWith('{')) {
          all.push(...parseBotItemsText(res.stdout))
          break
        }
        cursor = parsed.nextCursor
        if (!cursor) break
      } catch {
        // Fallback to plain-text mode if --json rejected
        if (page === 0) {
          const fallbackRes = await deps.execFile('orca', ['bot', 'item', 'list', '--bot', botName, '--all'], {
            timeoutMs: 15_000
          })
          return parseBotItemsText(fallbackRes.stdout)
        }
        break
      }
    }
    return all
  }

  async function fetchOrcaWorks(botName: string): Promise<OrcaWorkEntry[]> {
    try {
      const res = await deps.execFile('orca', ['bot', 'work', 'list', '--bot', botName, '--json'], {
        timeoutMs: 15_000
      })
      const parsed = parseBotWorkListJson(res.stdout)
      if (parsed.length > 0 || res.stdout.trim().startsWith('{')) return parsed
      return parseBotWorkListText(res.stdout)
    } catch {
      const fallbackRes = await deps.execFile('orca', ['bot', 'work', 'list', '--bot', botName], {
        timeoutMs: 15_000
      })
      return parseBotWorkListText(fallbackRes.stdout)
    }
  }

  async function fetchAutomations(): Promise<OrcaAutomationInfo[]> {
    const res = await deps.execFile('orca', ['automations', 'list', '--json'], { timeoutMs: 12_000 })
    return parseAutomationsJson(res.stdout)
  }

  async function fetchGitHubRepos(): Promise<ParsedGhRepoEntry[]> {
    const res = await deps.execFile(
      'gh',
      ['repo', 'list', '--limit', '30', '--json', 'nameWithOwner,description,isPrivate,updatedAt,pushedAt'],
      { timeoutMs: 20_000 }
    )
    return parseGhReposJson(res.stdout)
  }

  async function listRepos(forceRefresh = false, demo = false): Promise<RepoListResult> {
    if (demo) {
      return {
        repos: [
          {
            nameWithOwner: settings.repo,
            description: '当前项目自动处理仓库（示例预览）',
            isPrivate: true,
            updatedAt: new Date(deps.now()).toISOString(),
            isAutoManaged: true,
            isCustom: false
          },
          {
            nameWithOwner: 'LMLXN/orca-issues-board',
            description: 'Orca 侧栏 GitHub 议题看板插件（示例）',
            isPrivate: true,
            updatedAt: new Date(deps.now() - 3600_000).toISOString(),
            isAutoManaged: false,
            isCustom: false
          }
        ],
        activeRepo: settings.repo,
        autoRepo: settings.repo,
        error: null
      }
    }

    let ghRepos: ParsedGhRepoEntry[] = cachedGhRepos?.repos ?? []
    let error: string | null = null
    const nowMs = deps.now()
    if (forceRefresh || !cachedGhRepos || nowMs - cachedGhRepos.fetchedAtMs >= REPO_LIST_CACHE_TTL_MS) {
      try {
        ghRepos = await fetchGitHubRepos()
        cachedGhRepos = { repos: ghRepos, fetchedAtMs: deps.now() }
      } catch (err) {
        error = err instanceof Error ? err.message : '读取 GitHub 仓库列表失败'
      }
    }

    const byKey = new Map<string, GitHubRepoOption>()
    for (const r of ghRepos) {
      byKey.set(r.nameWithOwner.toLowerCase(), {
        nameWithOwner: r.nameWithOwner,
        description: r.description,
        isPrivate: r.isPrivate,
        updatedAt: r.updatedAt,
        isAutoManaged: r.nameWithOwner.toLowerCase() === settings.repo.toLowerCase(),
        isCustom: false
      })
    }

    const ensureOption = (repoName: string, isCustom: boolean): void => {
      if (!isValidRepo(repoName)) return
      const key = repoName.toLowerCase()
      const existing = byKey.get(key)
      if (existing) {
        if (key === settings.repo.toLowerCase()) existing.isAutoManaged = true
        return
      }
      byKey.set(key, {
        nameWithOwner: repoName,
        description: '',
        isPrivate: false,
        updatedAt: '',
        isAutoManaged: key === settings.repo.toLowerCase(),
        isCustom
      })
    }

    ensureOption(settings.repo, false)
    ensureOption(activeRepo, true)
    for (const recent of recentRepos) ensureOption(recent, true)

    const repos = Array.from(byKey.values()).sort((a, b) => {
      if (a.isAutoManaged !== b.isAutoManaged) return a.isAutoManaged ? -1 : 1
      const aActive = a.nameWithOwner.toLowerCase() === activeRepo.toLowerCase()
      const bActive = b.nameWithOwner.toLowerCase() === activeRepo.toLowerCase()
      if (aActive !== bActive) return aActive ? -1 : 1
      const tsA = Date.parse(a.updatedAt) || 0
      const tsB = Date.parse(b.updatedAt) || 0
      if (tsB !== tsA) return tsB - tsA
      return a.nameWithOwner.localeCompare(b.nameWithOwner)
    })

    return { repos, activeRepo, autoRepo: settings.repo, error }
  }

  async function selectRepo(rawRepo: string, demo = false): Promise<BoardSnapshot> {
    if (demo) {
      return buildDemoBoardSnapshot(settings, deps.now())
    }
    const trimmed = typeof rawRepo === 'string' ? rawRepo.trim() : ''
    if (!isValidRepo(trimmed)) {
      throw new Error('仓库名称格式不正确，请使用 owner/repo 格式（例如 LMLXN/sakura-os）')
    }

    const changed = trimmed.toLowerCase() !== activeRepo.toLowerCase()
    activeRepo = trimmed
    if (trimmed.toLowerCase() !== settings.repo.toLowerCase()) {
      recentRepos = [trimmed, ...recentRepos.filter((r) => r.toLowerCase() !== trimmed.toLowerCase())].slice(
        0,
        MAX_RECENT_REPOS
      )
    }
    await persistRepoSelection()

    if (changed) {
      cachedGitHubIssues = []
      snapshot = {
        ...snapshot,
        repo: activeRepo,
        autoRepo: settings.repo,
        isAutoManagedRepo: isViewingAutoRepo(activeRepo),
        issues: [],
        counts: computeBoardCounts([]),
        lastSyncedAtMs: null,
        syncing: true,
        error: null,
        cliWarnings: [],
        isDemo: false
      }
      broadcastSnapshot()
    }
    return refreshBoard()
  }

  async function refreshBoard(): Promise<BoardSnapshot> {
    if (disposed) return snapshot
    const targetRepo = activeRepo
    if (inFlightRefresh && inFlightRefresh.repo.toLowerCase() === targetRepo.toLowerCase()) {
      return inFlightRefresh.promise
    }

    const mySeq = ++refreshSeq
    const targetIsAuto = isViewingAutoRepo(targetRepo)

    const run = (async (): Promise<BoardSnapshot> => {
      snapshot = {
        ...snapshot,
        repo: targetRepo,
        autoRepo: settings.repo,
        isAutoManagedRepo: targetIsAuto,
        botName: settings.botName,
        settings,
        syncing: true,
        isDemo: false
      }
      broadcastSnapshot()

      const cliWarnings: string[] = []
      const [ghRes, itemsRes, worksRes, autoRes, liveRes] = await Promise.allSettled([
        fetchGitHubIssues(targetRepo),
        fetchOrcaItems(settings.botName),
        fetchOrcaWorks(settings.botName),
        fetchAutomations(),
        readLiveHostState()
      ])

      if (disposed || mySeq !== refreshSeq) {
        return snapshot
      }

      if (itemsRes.status === 'fulfilled') {
        cachedItems = itemsRes.value
      } else {
        cliWarnings.push(`读取 Orca 任务项失败：${itemsRes.reason instanceof Error ? itemsRes.reason.message : String(itemsRes.reason)}`)
      }

      if (worksRes.status === 'fulfilled') {
        cachedWorks = worksRes.value
      } else {
        cliWarnings.push(`读取 Antigravity 任务列表失败：${worksRes.reason instanceof Error ? worksRes.reason.message : String(worksRes.reason)}`)
      }

      if (autoRes.status === 'fulfilled') {
        cachedAutomations = autoRes.value
      }

      if (liveRes.status === 'fulfilled') {
        cachedLiveWorkspaces = liveRes.value.workspaces
        cachedLiveAgents = liveRes.value.agents
      }

      // Auto-sweep automation is always anchored to settings.repo (the auto-managed project)
      const sweepAuto = pickSweepAutomation(cachedAutomations, settings.repo)

      if (ghRes.status === 'rejected') {
        const errMsg = ghRes.reason instanceof Error ? ghRes.reason.message : '读取 GitHub 议题失败'
        orca.log(`[sakura-issues-board] gh issue list (${targetRepo}) failed: ${errMsg}`)
        snapshot = {
          ...snapshot,
          repo: targetRepo,
          autoRepo: settings.repo,
          isAutoManagedRepo: targetIsAuto,
          syncing: false,
          error: errMsg,
          cliWarnings,
          automationName: sweepAuto?.name ?? null,
          automationId: sweepAuto?.id ?? null
        }
        broadcastSnapshot()
        return snapshot
      }

      cachedGitHubIssues = ghRes.value
      const fused = buildFusedIssues(
        cachedGitHubIssues,
        targetRepo,
        cachedItems,
        cachedWorks,
        cachedLiveAgents,
        cachedLiveWorkspaces,
        targetIsAuto
      )

      snapshot = {
        repo: targetRepo,
        autoRepo: settings.repo,
        isAutoManagedRepo: targetIsAuto,
        botName: settings.botName,
        settings,
        issues: fused,
        counts: computeBoardCounts(fused),
        lastSyncedAtMs: deps.now(),
        syncing: false,
        error: null,
        cliWarnings,
        automationName: sweepAuto?.name ?? null,
        automationId: sweepAuto?.id ?? null,
        isDemo: false
      }

      await persistSnapshot()
      broadcastSnapshot()
      return snapshot
    })().finally(() => {
      if (inFlightRefresh && inFlightRefresh.promise === run) inFlightRefresh = null
    })

    inFlightRefresh = { repo: targetRepo, promise: run }
    return run
  }

  async function fetchWorkerProcess(dispatchId: string): Promise<{
    runtime: WorkerRuntimeInfo | null
    process: ParsedWorkerProcess | null
    sessionId: string | null
    warning: string | null
  }> {
    if (!isValidDispatchId(dispatchId)) {
      return { runtime: null, process: null, sessionId: null, warning: null }
    }

    let runtime: WorkerRuntimeInfo | null = null
    let sessionId: string | null = null
    const warnings: string[] = []

    try {
      const showRes = await deps.execFile(
        'orca',
        ['orchestration', 'worker-show', '--dispatch', dispatchId, '--json'],
        { timeoutMs: 12_000 }
      )
      runtime = parseWorkerShowJson(showRes.stdout)
      if (runtime?.sessionId) sessionId = runtime.sessionId
    } catch (err) {
      warnings.push(`读取助手状态失败：${err instanceof Error ? err.message : String(err)}`)
    }

    const pages: RawWorkerReadPage[] = []
    let cursor: string | null = null
    try {
      for (let i = 0; i < MAX_WORKER_READ_PAGES; i++) {
        const args = [
          'orchestration',
          'worker-read',
          '--dispatch',
          dispatchId,
          '--source',
          'auto',
          '--limit',
          '40',
          '--json'
        ]
        if (cursor) args.push('--cursor', cursor)
        const readRes = await deps.execFile('orca', args, { timeoutMs: 18_000 })
        const page = parseWorkerReadPageJson(readRes.stdout)
        if (!page) break
        pages.push(page)
        if (!sessionId && page.sessionId) sessionId = page.sessionId
        cursor = page.nextCursor
        if (!cursor) break
      }
    } catch (err) {
      warnings.push(`读取修改过程记录失败：${err instanceof Error ? err.message : String(err)}`)
    }

    const parsed = pages.length > 0 ? buildParsedWorkerProcess(pages) : null
    if (runtime && !runtime.sessionId && sessionId) {
      runtime.sessionId = sessionId
    }
    if (runtime && !runtime.agent && parsed?.provider) {
      runtime.agent = parsed.provider
    }

    return {
      runtime,
      process: parsed,
      sessionId,
      warning: warnings.length > 0 ? warnings.join('；') : null
    }
  }

  async function resolveSessionFromHistory(
    workspaceId: string | null,
    dispatchTitle: string | null
  ): Promise<{ sessionId: string; agent: string } | null> {
    if (!orca.host.has('agent.listSessions')) return null
    try {
      const params = workspaceId ? { workspaceId, limit: 30 } : { limit: 30 }
      const res = await orca.host.call('agent.listSessions', params)
      const sessions = res.sessions || []
      if (sessions.length === 0) return null
      if (dispatchTitle) {
        const needle = dispatchTitle.trim().slice(0, 14)
        const hit = sessions.find((s) => s.title && needle && s.title.includes(needle))
        if (hit) return { sessionId: hit.sessionId, agent: hit.agent }
      }
      const running = sessions.find((s) => s.running)
      if (running) return { sessionId: running.sessionId, agent: running.agent }
      return null
    } catch {
      return null
    }
  }

  async function getIssueDetail(issueNumber: number, forceRefresh: boolean, demo: boolean): Promise<IssueDetailPayload> {
    if (demo) {
      const demoDetail = buildDemoIssueDetail(settings.repo, issueNumber, deps.now())
      if (!demoDetail) {
        throw new Error(`未找到示例议题 #${issueNumber}`)
      }
      return demoDetail
    }

    if (!isValidIssueNumber(issueNumber)) {
      throw new Error('议题编号无效')
    }

    const warnings: string[] = []
    if (forceRefresh || cachedGitHubIssues.length === 0) {
      await refreshBoard()
    }

    const targetRepo = activeRepo
    const targetIsAuto = isViewingAutoRepo(targetRepo)

    // Fetch fresh single-issue detail with full comments from GitHub
    let issue = cachedGitHubIssues.find((i) => i.number === issueNumber) ?? null
    try {
      const viewRes = await deps.execFile(
        'gh',
        [
          'issue',
          'view',
          String(issueNumber),
          '-R',
          targetRepo,
          '--json',
          'number,title,body,state,stateReason,author,labels,createdAt,updatedAt,closedAt,url,comments'
        ],
        { timeoutMs: 20_000 }
      )
      const freshIssue = parseGhIssueDetailJson(viewRes.stdout)
      if (freshIssue) issue = freshIssue
    } catch (err) {
      if (!issue) {
        throw new Error(err instanceof Error ? err.message : `读取议题 #${issueNumber} 详情失败`)
      }
      warnings.push(`实时刷新 GitHub 讨论失败，已展示缓存内容：${err instanceof Error ? err.message : String(err)}`)
    }

    if (!issue) {
      throw new Error(`未在仓库 ${targetRepo} 中找到议题 #${issueNumber}`)
    }

    const match = matchIssueToOrca(issue, targetRepo, cachedItems, cachedWorks, targetIsAuto)
    const fusedStatus = computeFusedStatus(issue, match, cachedLiveAgents)

    let itemDetail: OrcaItemDetail | null = null
    if (match?.item) {
      const ref = isValidItemRef(match.item.uid) ? match.item.uid : String(match.item.number)
      if (isValidItemRef(ref)) {
        try {
          const itemRes = await deps.execFile('orca', ['bot', 'item', 'show', ref, '--json'], {
            timeoutMs: 12_000
          })
          itemDetail = parseBotItemShowJson(itemRes.stdout)
        } catch (err) {
          warnings.push(`读取关联任务详情失败：${err instanceof Error ? err.message : String(err)}`)
        }
      }
      if (!itemDetail) {
        itemDetail = { item: match.item, events: [] }
      }
    }

    let workerRuntime: WorkerRuntimeInfo | null = null
    let workerProcess: ParsedWorkerProcess | null = null
    let sessionId: string | null = null

    if (match?.dispatchId) {
      const fetched = await fetchWorkerProcess(match.dispatchId)
      workerRuntime = fetched.runtime
      workerProcess = fetched.process
      sessionId = fetched.sessionId
      if (fetched.warning) warnings.push(fetched.warning)
    }

    // Resolve workspaceId & sessionId for one-click focus / resume
    let workspaceId = workerRuntime?.workspaceId ?? null
    if (!workspaceId && match?.work?.workspace) {
      const wsName = match.work.workspace
      const wsMatch = cachedLiveWorkspaces.find(
        (w) => w.name === wsName || w.branch === wsName || w.id.endsWith(`/${wsName}`) || w.id.endsWith(`\\${wsName}`)
      )
      if (wsMatch) workspaceId = wsMatch.id
    }

    let agentName = workerRuntime?.agent ?? match?.work?.agent ?? workerProcess?.provider ?? null
    if (!sessionId && workspaceId) {
      const hist = await resolveSessionFromHistory(workspaceId, match?.work?.title ?? match?.item?.title ?? null)
      if (hist) {
        sessionId = hist.sessionId
        if (!agentName) agentName = hist.agent
      }
    }

    const isTerminalLive = Boolean(
      workerRuntime?.terminalId &&
        (workerRuntime.liveness === 'live' || workerRuntime.terminalState === 'active')
    )

    const focus: FocusTargetInfo = {
      canFocusTerminal: isTerminalLive,
      canResumeSession: Boolean(!isTerminalLive && workspaceId && sessionId),
      canOpenWorkspace: Boolean(workspaceId),
      terminalId: workerRuntime?.terminalId ?? null,
      workspaceId,
      workspaceLabel: workspaceDisplayName(workspaceId, cachedLiveWorkspaces),
      sessionId,
      agent: agentName,
      dispatchId: match?.dispatchId ?? null
    }

    const reportSubject = match?.dispatchLink?.reportSubject ?? null
    const reportBody = match?.dispatchLink?.reportBody ?? null
    const closeNote = itemDetail?.item.closeNote ?? match?.item?.closeNote ?? null
    const question = itemDetail?.item.question ?? match?.item?.question ?? null
    const waitNote = itemDetail?.item.waitNote ?? match?.item?.waitNote ?? null

    const headline =
      reportSubject ||
      (fusedStatus === 'working'
        ? 'Antigravity 正在实时修改中'
        : fusedStatus === 'needs-you'
          ? '待确认方案'
          : fusedStatus === 'waiting'
            ? '等待外部构建或响应'
            : fusedStatus === 'resolved'
              ? '该议题已处理完成'
              : null)

    const summaryBody = reportBody || workerProcess?.assistantSummary || closeNote || null

    return {
      issue,
      fusedStatus,
      fusedLabel: FUSED_STATUS_LABELS[fusedStatus],
      matchReason: match?.reason ?? null,
      item: itemDetail,
      worker: workerRuntime,
      process: workerProcess,
      resultSummary: {
        headline,
        body: summaryBody,
        closeNote,
        question,
        waitNote
      },
      focus,
      syncedAtMs: deps.now(),
      warnings,
      isDemo: false
    }
  }

  async function focusWork(input: {
    number?: number
    dispatchId?: string | null
    terminalId?: string | null
    workspaceId?: string | null
    sessionId?: string | null
    agent?: string | null
    demo?: boolean
  }): Promise<FocusWorkResult> {
    if (input.demo) {
      return {
        ok: true,
        action: 'none',
        message: '当前是演示示例模式；切换为真实议题后即可一键定位对应的 Antigravity 窗口。'
      }
    }

    let terminalId = typeof input.terminalId === 'string' && input.terminalId.trim() ? input.terminalId.trim() : null
    let workspaceId = typeof input.workspaceId === 'string' && input.workspaceId.trim() ? input.workspaceId.trim() : null
    let sessionId = typeof input.sessionId === 'string' && input.sessionId.trim() ? input.sessionId.trim() : null
    let agent = typeof input.agent === 'string' && input.agent.trim() ? input.agent.trim() : null

    // Re-check live worker runtime if dispatchId provided
    if (input.dispatchId && isValidDispatchId(input.dispatchId)) {
      try {
        const res = await deps.execFile(
          'orca',
          ['orchestration', 'worker-show', '--dispatch', input.dispatchId, '--json'],
          { timeoutMs: 8_000 }
        )
        const runtime = parseWorkerShowJson(res.stdout)
        if (runtime) {
          if (runtime.terminalId && (runtime.liveness === 'live' || runtime.terminalState === 'active')) {
            terminalId = runtime.terminalId
          } else {
            terminalId = null
          }
          if (!workspaceId && runtime.workspaceId) workspaceId = runtime.workspaceId
          if (!sessionId && runtime.sessionId) sessionId = runtime.sessionId
          if (!agent && runtime.agent) agent = runtime.agent
        }
      } catch {
        // Proceed with passed hints
      }
    }

    // 1. Prefer focusing an active terminal pane
    if (terminalId && orca.host.has('terminal.focus')) {
      try {
        const res = await orca.host.call('terminal.focus', { terminalId })
        if (res.focused) {
          return {
            ok: true,
            action: 'focused-terminal',
            message: '已切换到正在运行该议题的 Antigravity 窗口'
          }
        }
      } catch {
        // Fall through to resume / workspace open
      }
    }

    // 2. If session exists and workspace is known, resume the historical session
    if (workspaceId && sessionId && orca.host.has('agent.resume')) {
      try {
        const resumed = await orca.host.call('agent.resume', {
          workspaceId,
          agent: toResumableAgent(agent),
          sessionId
        })
        if (resumed.terminalId && orca.host.has('terminal.focus')) {
          try {
            await orca.host.call('terminal.focus', { terminalId: resumed.terminalId })
          } catch {
            // Focus is best-effort after resume
          }
        }
        return {
          ok: true,
          action: 'resumed-session',
          message: resumed.started
            ? '已在工作区恢复对应的 Antigravity 历史对话'
            : '该历史对话已在窗口中打开并已为你切换过去'
        }
      } catch {
        // Fall through to opening the workspace directly
      }
    }

    // 3. Open the workspace directly
    if (workspaceId && orca.host.has('workspace.open')) {
      try {
        await orca.host.call('workspace.open', { workspaceId })
        return {
          ok: true,
          action: 'opened-workspace',
          message: '已打开该议题对应的代码工作区'
        }
      } catch (err) {
        return {
          ok: false,
          action: 'none',
          message: `打开工作区失败：${err instanceof Error ? err.message : String(err)}`
        }
      }
    }

    return {
      ok: false,
      action: 'none',
      message: '该议题目前没有可跳转的活跃窗口或工作区记录，你可以先点击「立即处理」触发巡检。'
    }
  }

  async function triggerSweep(demo = false): Promise<TriggerSweepResult> {
    if (demo) {
      return {
        ok: true,
        automationId: null,
        automationName: PREFERRED_AUTOMATION_NAME,
        message: '示例模式下不会真的触发后台任务；关闭示例预览即可对真实议题一键触发巡检。'
      }
    }

    let automations: OrcaAutomationInfo[] = []
    try {
      automations = await fetchAutomations()
      cachedAutomations = automations
    } catch (err) {
      return {
        ok: false,
        automationId: null,
        automationName: null,
        message: `读取 Orca 自动巡检列表失败：${err instanceof Error ? err.message : String(err)}`
      }
    }

    const target = pickSweepAutomation(automations, settings.repo)
    if (!target || !isValidAutomationId(target.id)) {
      return {
        ok: false,
        automationId: null,
        automationName: null,
        message: `未找到名为「${PREFERRED_AUTOMATION_NAME}」的自动巡检任务，请先在 Orca 自动化页确认已创建。`
      }
    }

    try {
      await deps.execFile('orca', ['automations', 'run', target.id, '--json'], { timeoutMs: 15_000 })
      const scopeHint = isViewingAutoRepo()
        ? ''
        : `（自动修改仅针对当前项目仓库 ${settings.repo}）`
      return {
        ok: true,
        automationId: target.id,
        automationName: target.name,
        message: `已触发「${target.name}」${scopeHint}，Antigravity 将很快接单处理并同步状态`
      }
    } catch (err) {
      return {
        ok: false,
        automationId: target.id,
        automationName: target.name,
        message: `触发自动巡检失败：${err instanceof Error ? err.message : String(err)}`
      }
    }
  }

  async function closeIssue(input: {
    number: number
    comment?: string
    confirmed: boolean
    demo?: boolean
  }): Promise<CloseIssueResult> {
    if (input.demo) {
      return {
        ok: false,
        number: input.number,
        message: '示例预览数据为只读展示，不会修改真实 GitHub 议题。'
      }
    }

    if (!input.confirmed) {
      return {
        ok: false,
        number: input.number,
        message: '需要先完成二次确认后才能关闭议题。'
      }
    }

    if (!isValidIssueNumber(input.number)) {
      return {
        ok: false,
        number: input.number,
        message: '议题编号无效，无法执行关闭操作。'
      }
    }

    const targetRepo = activeRepo
    const args = ['issue', 'close', String(input.number), '-R', targetRepo, '--reason', 'completed']
    const trimmedComment = typeof input.comment === 'string' ? input.comment.trim() : ''
    if (trimmedComment) {
      args.push('--comment', trimmedComment.slice(0, 4000))
    }

    try {
      await deps.execFile('gh', args, { timeoutMs: 20_000 })
      const updated = await refreshBoard()
      return {
        ok: true,
        number: input.number,
        message: `已将议题 #${input.number} 标记为已解决并关闭`,
        snapshot: updated
      }
    } catch (err) {
      return {
        ok: false,
        number: input.number,
        message: `关闭议题 #${input.number} 失败：${err instanceof Error ? err.message : String(err)}`
      }
    }
  }

  async function resolveSignedImageUrlsForIssue(
    repo: string,
    issueNumber: number,
    includeComments: boolean
  ): Promise<string[]> {
    const cacheKey = `${repo}#${issueNumber}`
    const nowMs = deps.now()
    const cached = signedUrlsCache.get(cacheKey)
    if (cached && nowMs - cached.fetchedAtMs < SIGNED_URL_CACHE_TTL_MS && (!includeComments || cached.includesComments)) {
      return cached.urls
    }

    const flightKey = `${cacheKey}:${includeComments ? 'all' : 'issue'}`
    const existing = signedUrlsInFlight.get(flightKey)
    if (existing) return existing

    const run = (async (): Promise<string[]> => {
      const urls = new Set<string>(cached && nowMs - cached.fetchedAtMs < SIGNED_URL_CACHE_TTL_MS ? cached.urls : [])

      if (!cached || nowMs - cached.fetchedAtMs >= SIGNED_URL_CACHE_TTL_MS) {
        try {
          const issueRes = await deps.execFile(
            'gh',
            [
              'api',
              `repos/${repo}/issues/${issueNumber}`,
              '-H',
              'Accept: application/vnd.github.full+json'
            ],
            { timeoutMs: 20_000 }
          )
          for (const u of parseGhHtmlImageUrls(issueRes.stdout)) urls.add(u)
        } catch {
          // Best-effort; fall through
        }
      }

      if (includeComments) {
        try {
          const commentsRes = await deps.execFile(
            'gh',
            [
              'api',
              `repos/${repo}/issues/${issueNumber}/comments`,
              '-H',
              'Accept: application/vnd.github.full+json'
            ],
            { timeoutMs: 20_000 }
          )
          for (const u of parseGhHtmlImageUrls(commentsRes.stdout)) urls.add(u)
        } catch {
          // Best-effort; fall through
        }
      }

      const list = Array.from(urls)
      signedUrlsCache.set(cacheKey, {
        urls: list,
        fetchedAtMs: deps.now(),
        includesComments: includeComments || Boolean(cached?.includesComments)
      })
      return list
    })().finally(() => {
      signedUrlsInFlight.delete(flightKey)
    })

    signedUrlsInFlight.set(flightKey, run)
    return run
  }

  function normalizeImageMime(rawContentType: string): string | null {
    const base = rawContentType.split(';')[0].trim().toLowerCase()
    if (!ALLOWED_IMAGE_MIMES.has(base)) return null
    return base === 'image/jpg' ? 'image/jpeg' : base
  }

  function sliceImageReply(base64: string, contentType: string, rawChunkIndex?: number): IssueImageResult {
    if (base64.length <= IMAGE_CHUNK_CHARS) {
      return {
        ok: true,
        dataUrl: `data:${contentType};base64,${base64}`,
        contentType,
        chunkIndex: 0,
        totalChunks: 1
      }
    }
    const totalChunks = Math.ceil(base64.length / IMAGE_CHUNK_CHARS)
    const idx =
      typeof rawChunkIndex === 'number' && Number.isInteger(rawChunkIndex) && rawChunkIndex >= 0
        ? rawChunkIndex
        : 0
    if (idx >= totalChunks) {
      return { ok: false, dataUrl: null, contentType: null, error: '图片分片索引越界' }
    }
    const start = idx * IMAGE_CHUNK_CHARS
    return {
      ok: true,
      dataUrl: null,
      contentType,
      chunk: base64.slice(start, start + IMAGE_CHUNK_CHARS),
      chunkIndex: idx,
      totalChunks
    }
  }

  async function getIssueImage(input: {
    number: number
    url: string
    chunkIndex?: number
    demo?: boolean
  }): Promise<IssueImageResult> {
    if (input.demo) {
      return { ok: false, dataUrl: null, contentType: null, error: '示例模式不加载远程图片' }
    }
    if (!isValidIssueNumber(input.number)) {
      return { ok: false, dataUrl: null, contentType: null, error: '议题编号无效' }
    }
    const rawUrl = typeof input.url === 'string' ? input.url.trim() : ''
    if (!isSafeImageUrl(rawUrl)) {
      return { ok: false, dataUrl: null, contentType: null, error: '图片地址不受支持或存在安全限制' }
    }

    const targetRepo = activeRepo
    const cacheKey = `${targetRepo}#${input.number}:${rawUrl}`
    const nowMs = deps.now()
    const hit = imageDataCache.get(cacheKey)
    if (hit && nowMs - hit.cachedAtMs < IMAGE_CACHE_TTL_MS) {
      return sliceImageReply(hit.base64, hit.contentType, input.chunkIndex)
    }

    const tryDownload = async (targetUrl: string): Promise<IssueImageResult | { retryWithSigned: true }> => {
      if (!isSafeImageUrl(targetUrl)) {
        return { ok: false, dataUrl: null, contentType: null, error: '解析后的图片地址不安全' }
      }
      const fetched = await deps.fetchImage(targetUrl, 20_000)
      if (fetched.status === 401 || fetched.status === 403 || fetched.status === 404) {
        return { retryWithSigned: true }
      }
      if (fetched.status < 200 || fetched.status >= 300) {
        return { ok: false, dataUrl: null, contentType: null, error: `图片下载失败（HTTP ${fetched.status}）` }
      }
      const mime = normalizeImageMime(fetched.contentType)
      if (!mime) {
        return { ok: false, dataUrl: null, contentType: null, error: '返回内容不是受支持的图片格式' }
      }
      if (fetched.bytes.byteLength === 0) {
        return { ok: false, dataUrl: null, contentType: null, error: '图片内容为空' }
      }
      const base64 = Buffer.from(fetched.bytes).toString('base64')
      if (imageDataCache.size >= IMAGE_CACHE_MAX_ITEMS) {
        const oldestKey = imageDataCache.keys().next().value
        if (oldestKey) imageDataCache.delete(oldestKey)
      }
      imageDataCache.set(cacheKey, { base64, contentType: mime, cachedAtMs: deps.now() })
      return sliceImageReply(base64, mime, input.chunkIndex)
    }

    try {
      const preferSigned = isGitHubAttachmentUrl(rawUrl)
      if (!preferSigned) {
        const direct = await tryDownload(rawUrl)
        if (!('retryWithSigned' in direct)) return direct
      }

      let signedList = await resolveSignedImageUrlsForIssue(targetRepo, input.number, false)
      let signedUrl = matchSignedImageUrl(rawUrl, signedList)
      if (!signedUrl) {
        signedList = await resolveSignedImageUrlsForIssue(targetRepo, input.number, true)
        signedUrl = matchSignedImageUrl(rawUrl, signedList)
      }
      if (!signedUrl) {
        if (preferSigned) {
          const directFallback = await tryDownload(rawUrl)
          if (!('retryWithSigned' in directFallback)) return directFallback
        }
        return { ok: false, dataUrl: null, contentType: null, error: '未能获取该图片的临时访问签名，可点「在 GitHub 查看」浏览' }
      }

      const signedResult = await tryDownload(signedUrl)
      if ('retryWithSigned' in signedResult) {
        // Cached signed URL may have expired; invalidate once and retry fresh
        signedUrlsCache.delete(`${targetRepo}#${input.number}`)
        const refreshedList = await resolveSignedImageUrlsForIssue(targetRepo, input.number, true)
        const refreshedUrl = matchSignedImageUrl(rawUrl, refreshedList)
        if (!refreshedUrl) {
          return { ok: false, dataUrl: null, contentType: null, error: '图片签名已过期，请点击重试' }
        }
        const retryRes = await tryDownload(refreshedUrl)
        if ('retryWithSigned' in retryRes) {
          return { ok: false, dataUrl: null, contentType: null, error: '无法访问私有仓库图片（无权限或已删除）' }
        }
        return retryRes
      }
      return signedResult
    } catch (err) {
      return {
        ok: false,
        dataUrl: null,
        contentType: null,
        error: err instanceof Error ? err.message : '加载图片失败'
      }
    }
  }

    function unrefTimer(timer: unknown): void {
    if (timer && typeof timer === 'object' && 'unref' in timer && typeof (timer as { unref?: unknown }).unref === 'function') {
      ;(timer as { unref: () => void }).unref()
    }
  }

  function reschedulePoll(): void {
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = setInterval(() => {
      if (!disposed) void refreshBoard()
    }, settings.pollIntervalSeconds * 1000)
    unrefTimer(pollTimer)
  }

  // Register Orca commands
  disposables.push(
    orca.commands.register('sakuraIssues.refresh', async () => {
      const next = await refreshBoard()
      if (next.error) return `刷新失败：${next.error}`
      if (next.counts.total === 0) return `已刷新 ${next.repo}：当前暂无议题`
      return `已刷新 ${next.repo}：共 ${next.counts.total} 条（修改中 ${next.counts.working} / 待确认 ${next.counts.needsYou} / 待处理 ${next.counts.open} / 已解决 ${next.counts.resolved}）`
    })
  )

  disposables.push(
    orca.commands.register('sakuraIssues.triggerSweep', async () => {
      const res = await triggerSweep(false)
      return res.message
    })
  )

  // Register panel RPC handlers
  disposables.push(
    orca.panels.handle('issues.list', async (input) => {
      if (input?.demo) {
        return buildDemoBoardSnapshot(settings, deps.now())
      }
      if (input?.forceRefresh || snapshot.lastSyncedAtMs === null) {
        return refreshBoard()
      }
      return snapshot
    })
  )

  disposables.push(
    orca.panels.handle('issues.getDetail', async (input) => {
      return getIssueDetail(input.number, input.forceRefresh === true, input.demo === true)
    })
  )

  disposables.push(
    orca.panels.handle('issues.focusWork', async (input) => {
      return focusWork(input)
    })
  )

  disposables.push(
    orca.panels.handle('issues.triggerNow', async (input) => {
      return triggerSweep(input?.demo === true)
    })
  )

  disposables.push(
    orca.panels.handle('issues.closeIssue', async (input) => {
      return closeIssue(input)
    })
  )

  disposables.push(
    orca.panels.handle('issues.getImage', async (input) => {
      return getIssueImage(input)
    })
  )

  disposables.push(
    orca.panels.handle('issues.listRepos', async (input) => {
      return listRepos(input?.forceRefresh === true, input?.demo === true)
    })
  )

  disposables.push(
    orca.panels.handle('issues.selectRepo', async (input) => {
      return selectRepo(input.repo, input.demo === true)
    })
  )

  // React to agent status changes with conservative debounce
  disposables.push(
    orca.events.on('agent.status.changed', () => {
      if (disposed) return
      const nowMs = deps.now()
      if (nowMs - lastEventRefreshMs < EVENT_REFRESH_MIN_GAP_MS) return
      if (eventDebounceTimer) clearTimeout(eventDebounceTimer)
      eventDebounceTimer = setTimeout(() => {
        eventDebounceTimer = null
        if (disposed) return
        lastEventRefreshMs = deps.now()
        void refreshBoard()
      }, EVENT_REFRESH_DEBOUNCE_MS)
      unrefTimer(eventDebounceTimer)
    })
  )

  // Listen to Settings changes
  disposables.push(
    orca.settings.onDidChange(async () => {
      if (disposed) return
      try {
        const rawNext = (await orca.settings.get()) as Record<string, unknown>
        const next = sanitizeSettings(rawNext)
        const changedAutoRepo = next.repo !== settings.repo
        const changedBot = next.botName !== settings.botName
        settings = next
        if (changedAutoRepo) {
          activeRepo = settings.repo
          await persistRepoSelection()
        }
        snapshot = {
          ...snapshot,
          repo: activeRepo,
          autoRepo: settings.repo,
          isAutoManagedRepo: isViewingAutoRepo(activeRepo),
          botName: settings.botName,
          settings
        }
        reschedulePoll()
        if (changedAutoRepo || changedBot) {
          await refreshBoard()
        } else {
          broadcastSnapshot()
        }
      } catch {
        // Ignore transient settings read errors
      }
    })
  )

  activeStop = async () => {
    if (disposed) return
    disposed = true
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = null
    if (eventDebounceTimer) clearTimeout(eventDebounceTimer)
    eventDebounceTimer = null
    for (const d of disposables.splice(0)) {
      try {
        d.dispose()
      } catch {
        // Ignore disposal errors
      }
    }
  }

  broadcastSnapshot()
  reschedulePoll()
  void refreshBoard()
}

export async function deactivate(): Promise<void> {
  if (activeStop) {
    const stop = activeStop
    activeStop = null
    await stop()
  }
}
