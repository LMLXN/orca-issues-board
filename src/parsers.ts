import type {
  ChecklistStep,
  GitHubComment,
  GitHubIssue,
  GitHubLabel,
  ModifiedFileEntry,
  OrcaAutomationInfo,
  OrcaItemDetail,
  OrcaItemEvent,
  OrcaItemLink,
  OrcaItemQuestion,
  OrcaItemSummary,
  OrcaWorkEntry,
  ParsedWorkerProcess,
  ProcessTimelineStep,
  VerificationEntry,
  WorkerRuntimeInfo
} from './types'

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNullableString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

function asNullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function safeJsonParse(raw: string): unknown {
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    // Handle occasional leading/trailing non-JSON log noise around a JSON envelope
    const firstObj = trimmed.indexOf('{')
    const firstArr = trimmed.indexOf('[')
    const start =
      firstObj >= 0 && firstArr >= 0 ? Math.min(firstObj, firstArr) : Math.max(firstObj, firstArr)
    if (start < 0) return null
    const endChar = trimmed[start] === '[' ? ']' : '}'
    const end = trimmed.lastIndexOf(endChar)
    if (end <= start) return null
    try {
      return JSON.parse(trimmed.slice(start, end + 1))
    } catch {
      return null
    }
  }
}

function truncateText(text: string, maxLen: number): string {
  const normalized = text.replace(/\r\n/g, '\n').trim()
  if (normalized.length <= maxLen) return normalized
  return `${normalized.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`
}

function normalizeDisplayPath(rawPath: string): string {
  const cleaned = rawPath.trim().replace(/^\/(?=[A-Za-z]:[\\/])/, '').replace(/\\/g, '/')
  const marker = '/情侣网站/'
  const idx = cleaned.indexOf(marker)
  if (idx >= 0) return cleaned.slice(idx + marker.length)
  const parts = cleaned.split('/').filter(Boolean)
  if (parts.length <= 3) return parts.join('/') || cleaned
  return parts.slice(-3).join('/')
}

function parseGitHubAuthor(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) return raw.trim()
  const obj = asRecord(raw)
  if (!obj) return '未知用户'
  return asString(obj.login) || asString(obj.name) || '未知用户'
}

function parseGitHubLabels(raw: unknown): GitHubLabel[] {
  if (!Array.isArray(raw)) return []
  const labels: GitHubLabel[] = []
  for (const item of raw) {
    const obj = asRecord(item)
    if (!obj) continue
    const name = asString(obj.name).trim()
    if (!name) continue
    const color = asString(obj.color).replace(/^#/, '').trim()
    labels.push({
      name,
      color: /^[0-9a-fA-F]{6}$/.test(color) ? color : '64748b',
      description: asString(obj.description)
    })
  }
  return labels
}

function parseGitHubComments(raw: unknown): GitHubComment[] {
  if (!Array.isArray(raw)) return []
  const comments: GitHubComment[] = []
  for (let i = 0; i < raw.length; i++) {
    const obj = asRecord(raw[i])
    if (!obj) continue
    comments.push({
      id: asString(obj.id) || `comment-${i + 1}`,
      author: parseGitHubAuthor(obj.author),
      body: asString(obj.body),
      createdAt: asString(obj.createdAt),
      updatedAt: asString(obj.updatedAt) || asString(obj.createdAt),
      url: asString(obj.url)
    })
  }
  return comments
}

function normalizeGitHubIssue(raw: unknown): GitHubIssue | null {
  const obj = asRecord(raw)
  if (!obj) return null
  const num = Number(obj.number)
  if (!Number.isInteger(num) || num <= 0) return null
  const rawState = asString(obj.state, 'OPEN').toUpperCase()
  const state: 'OPEN' | 'CLOSED' = rawState === 'CLOSED' ? 'CLOSED' : 'OPEN'
  const comments = parseGitHubComments(obj.comments)
  return {
    number: num,
    title: asString(obj.title, `议题 #${num}`),
    body: asString(obj.body),
    state,
    stateReason: asNullableString(obj.stateReason),
    author: parseGitHubAuthor(obj.author),
    labels: parseGitHubLabels(obj.labels),
    createdAt: asString(obj.createdAt),
    updatedAt: asString(obj.updatedAt) || asString(obj.createdAt),
    closedAt: asNullableString(obj.closedAt),
    url: asString(obj.url),
    commentsCount: comments.length,
    comments
  }
}

export function parseGhIssuesJson(raw: string): GitHubIssue[] {
  const parsed = safeJsonParse(raw)
  if (!Array.isArray(parsed)) return []
  const out: GitHubIssue[] = []
  for (const row of parsed) {
    const issue = normalizeGitHubIssue(row)
    if (issue) out.push(issue)
  }
  return out
}

export function parseGhIssueDetailJson(raw: string): GitHubIssue | null {
  const parsed = safeJsonParse(raw)
  return normalizeGitHubIssue(parsed)
}

export interface ParsedGhRepoEntry {
  nameWithOwner: string
  description: string
  isPrivate: boolean
  updatedAt: string
}

export function parseGhReposJson(raw: string): ParsedGhRepoEntry[] {
  const parsed = safeJsonParse(raw)
  if (!Array.isArray(parsed)) return []
  const out: ParsedGhRepoEntry[] = []
  const seen = new Set<string>()
  for (const row of parsed) {
    const obj = asRecord(row)
    if (!obj) continue
    const nameWithOwner = asString(obj.nameWithOwner).trim()
    if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(nameWithOwner)) continue
    const key = nameWithOwner.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      nameWithOwner,
      description: truncateText(asString(obj.description), 120),
      isPrivate: obj.isPrivate === true || asString(obj.visibility).toUpperCase() === 'PRIVATE',
      updatedAt: asString(obj.pushedAt) || asString(obj.updatedAt)
    })
  }
  return out
}

function parseOrcaItemQuestion(raw: unknown): OrcaItemQuestion | null {
  if (!raw) return null
  if (typeof raw === 'string' && raw.trim()) {
    return { text: raw.trim(), options: [] }
  }
  const obj = asRecord(raw)
  if (!obj) return null
  const text =
    asNullableString(obj.text) ||
    asNullableString(obj.ask) ||
    asNullableString(obj.question) ||
    asNullableString(obj.prompt)
  const rawOpts = Array.isArray(obj.options) ? obj.options : []
  const options = rawOpts
    .map((o) => {
      if (typeof o === 'string') return o.trim()
      const rec = asRecord(o)
      return rec ? asString(rec.label || rec.text || rec.value).trim() : ''
    })
    .filter(Boolean)
  if (!text && options.length === 0) return null
  return { text: text || '等待你确认下一步方案', options }
}

function parseOrcaItemLinks(raw: unknown): OrcaItemLink[] {
  if (!Array.isArray(raw)) return []
  const links: OrcaItemLink[] = []
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.trim()) {
      const ref = entry.trim()
      const kind = ref.startsWith('dispatch:') ? 'dispatch' : /^https?:\/\//i.test(ref) ? 'url' : 'link'
      links.push({
        kind,
        ref: kind === 'dispatch' ? ref.slice('dispatch:'.length) : ref,
        latest: null,
        title: null,
        state: null,
        startedAt: null,
        settledAt: null,
        reportSubject: null,
        reportBody: null,
        reason: null,
        pr: null
      })
      continue
    }
    const obj = asRecord(entry)
    if (!obj) continue
    const ref = asString(obj.ref || obj.url || obj.target).trim()
    if (!ref) continue
    const report = asRecord(obj.report)
    links.push({
      kind: asString(obj.kind, 'link'),
      ref,
      latest: asNullableString(obj.latest),
      title: asNullableString(obj.title),
      state: asNullableString(obj.state),
      startedAt: asNullableNumber(obj.startedAt),
      settledAt: asNullableNumber(obj.settledAt),
      reportSubject: report ? asNullableString(report.subject) : null,
      reportBody: report ? asNullableString(report.body) : null,
      reason: asNullableString(obj.reason),
      pr: asNullableString(obj.pr)
    })
  }
  return links
}

function normalizeOrcaItem(raw: unknown): OrcaItemSummary | null {
  const obj = asRecord(raw)
  if (!obj) return null
  const num = Number(obj.number)
  if (!Number.isInteger(num) || num <= 0) return null
  const chat = asRecord(obj.chat)
  const wait = asRecord(obj.wait)
  const waitNote =
    typeof obj.wait === 'string'
      ? asNullableString(obj.wait)
      : wait
        ? asNullableString(wait.note || wait.reason || wait.label)
        : null
  return {
    uid: asString(obj.uid) || String(num),
    number: num,
    title: asString(obj.title, `任务 #${num}`),
    description: asNullableString(obj.description),
    doneMeans: asNullableString(obj.doneMeans),
    status: asString(obj.status, 'in_progress').toLowerCase(),
    chatId: chat ? asNullableString(chat.id) : null,
    chatTitle: chat ? asNullableString(chat.title) : null,
    question: parseOrcaItemQuestion(obj.question),
    closeNote: asNullableString(obj.closeNote),
    waitNote,
    links: parseOrcaItemLinks(obj.links),
    createdAt: asNullableNumber(obj.createdAt),
    updatedAt: asNullableNumber(obj.updatedAt),
    closedAt: asNullableNumber(obj.closedAt)
  }
}

export function parseBotItemsJson(raw: string): { items: OrcaItemSummary[]; nextCursor: string | null } {
  const parsed = asRecord(safeJsonParse(raw))
  if (!parsed) return { items: [], nextCursor: null }
  const result = asRecord(parsed.result) ?? parsed
  const rows = Array.isArray(result.items) ? result.items : []
  const items: OrcaItemSummary[] = []
  for (const row of rows) {
    const item = normalizeOrcaItem(row)
    if (item) items.push(item)
  }
  return {
    items,
    nextCursor: asNullableString(result.nextCursor)
  }
}

export function parseBotItemsText(raw: string): OrcaItemSummary[] {
  const items: OrcaItemSummary[] = []
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  for (const line of lines) {
    const m = line.match(/^\s*(\d+)\s{2,}(In progress|Needs you|Waiting|Planned|Done|Cancelled)\s{2,}(.+?)(?:\s{2,}\S.*)?$/i)
    if (!m) continue
    const num = Number(m[1])
    const statusRaw = m[2].toLowerCase().replace(/\s+/g, '_')
    const title = m[3].replace(/\s*·\s*\d+\s*workers?\s*$/i, '').trim()
    items.push({
      uid: String(num),
      number: num,
      title,
      description: null,
      doneMeans: null,
      status: statusRaw,
      chatId: null,
      chatTitle: null,
      question: null,
      closeNote: null,
      waitNote: null,
      links: [],
      createdAt: null,
      updatedAt: null,
      closedAt: null
    })
  }
  return items
}

function summarizeItemEvent(kind: string, data: Record<string, unknown> | null): { summary: string; detail: string | null } {
  if (kind === 'made') {
    return {
      summary: '创建关联任务项',
      detail: data ? asNullableString(data.doneMeans) || asNullableString(data.title) : null
    }
  }
  if (kind === 'linked') {
    const links = Array.isArray(data?.links) ? data.links.map(String) : []
    return {
      summary: links.length ? `关联记录：${links.join(', ')}` : '添加关联记录',
      detail: null
    }
  }
  if (kind === 'commented') {
    const text = data ? asString(data.text) : ''
    const firstLine = text.split('\n').find((l) => l.trim()) || '新增进展说明'
    return {
      summary: truncateText(firstLine, 90),
      detail: text.trim() ? truncateText(text, 2400) : null
    }
  }
  if (kind === 'status') {
    const from = data ? asString(data.from) : ''
    const to = data ? asString(data.to) : ''
    const mapStatus = (s: string): string => {
      switch (s.toLowerCase()) {
        case 'in_progress':
          return '处理中'
        case 'needs_you':
        case 'needs-you':
          return '待确认'
        case 'waiting':
          return '等待中'
        case 'done':
          return '已完成'
        case 'cancelled':
          return '已取消'
        default:
          return s || '未知'
      }
    }
    return {
      summary: from ? `状态变更：${mapStatus(from)} → ${mapStatus(to)}` : `状态更新为：${mapStatus(to)}`,
      detail: data ? asNullableString(data.note || data.reason || data.closeNote) : null
    }
  }
  return {
    summary: `任务更新（${kind}）`,
    detail: data ? truncateText(JSON.stringify(data), 400) : null
  }
}

export function parseBotItemShowJson(raw: string): OrcaItemDetail | null {
  const parsed = asRecord(safeJsonParse(raw))
  if (!parsed) return null
  const result = asRecord(parsed.result) ?? parsed
  const item = normalizeOrcaItem(result.item)
  if (!item) return null
  const rawEvents = Array.isArray(result.events) ? result.events : []
  const events: OrcaItemEvent[] = []
  for (let i = 0; i < rawEvents.length; i++) {
    const ev = asRecord(rawEvents[i])
    if (!ev) continue
    const kind = asString(ev.kind, 'update')
    const actor = asRecord(ev.actor)
    const data = asRecord(ev.data)
    const { summary, detail } = summarizeItemEvent(kind, data)
    events.push({
      id: asString(ev.id) || `ev-${i + 1}`,
      kind,
      at: asNullableNumber(ev.at) ?? 0,
      actorKind: actor ? asString(actor.kind, 'bot') : 'bot',
      summary,
      detail
    })
  }
  return { item, events }
}

export function parseBotWorkListJson(raw: string): OrcaWorkEntry[] {
  const parsed = asRecord(safeJsonParse(raw))
  if (!parsed) return []
  const result = asRecord(parsed.result) ?? parsed
  const rows = Array.isArray(result.items) ? result.items : []
  const entries: OrcaWorkEntry[] = []
  for (const row of rows) {
    const obj = asRecord(row)
    if (!obj) continue
    const dispatchId = asString(obj.dispatchId).trim()
    if (!dispatchId) continue
    const source = asRecord(obj.source)
    entries.push({
      id: asString(obj.id) || dispatchId,
      title: asString(obj.title, dispatchId),
      agent: asString(obj.agent, 'antigravity'),
      state: asString(obj.state, 'unknown').toLowerCase(),
      dispatchId,
      workspace: asNullableString(obj.workspace),
      pr: asNullableString(obj.pr),
      startedAt: asNullableNumber(obj.startedAt),
      sourceTitle: source ? asNullableString(source.title) : null
    })
  }
  return entries
}

export function parseBotWorkListText(raw: string): OrcaWorkEntry[] {
  const entries: OrcaWorkEntry[] = []
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  for (const line of lines) {
    const dispatchMatch = line.match(/dispatch:(ctx_[A-Za-z0-9_-]+)/)
    if (!dispatchMatch) continue
    const dispatchId = dispatchMatch[1]
    const headMatch = line.match(/^([0-9a-f-]{8,})\s+(.+?)\s+\(([^)]+)\)\s+·\s+([^·]+)/i)
    if (!headMatch) continue
    entries.push({
      id: headMatch[1],
      title: headMatch[2].trim(),
      agent: headMatch[3].trim(),
      state: headMatch[4].trim().toLowerCase() === 'finished' ? 'completed' : headMatch[4].trim().toLowerCase(),
      dispatchId,
      workspace: null,
      pr: null,
      startedAt: null,
      sourceTitle: null
    })
  }
  return entries
}

export function parseWorkerShowJson(raw: string): WorkerRuntimeInfo | null {
  const parsed = asRecord(safeJsonParse(raw))
  if (!parsed) return null
  const result = asRecord(parsed.result) ?? parsed
  const dispatchId = asString(result.dispatchId).trim()
  if (!dispatchId) return null
  return {
    dispatchId,
    taskId: asNullableString(result.taskId),
    runId: asNullableString(result.runId),
    state: asString(result.state, 'unknown').toLowerCase(),
    stage: asNullableString(result.stage),
    liveness: asString(result.liveness, 'unknown').toLowerCase(),
    activity: asNullableString(result.activity),
    lastActivity: asNullableString(result.lastActivity),
    terminalId: asNullableString(result.terminal),
    terminalState: asNullableString(result.terminalState),
    workspaceId: asNullableString(result.workspace),
    waitingOnHuman: asNullableString(result.waitingOnHuman),
    sessionId: asNullableString(result.sessionId),
    agent: asNullableString(result.agent || result.provider)
  }
}

const VERIFY_CMD_PATTERNS: Array<{ re: RegExp; label: string }> = [
  {
    re: /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?typecheck\b|(?:^|[;&|\n]\s*)(?:npx\s+)?tsc\b/i,
    label: 'TypeScript 类型检查'
  },
  {
    re: /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build\b|\bvite\s+build\b|\bgradle(?:w)?\b|assembleLocalPreview/i,
    label: '项目构建校验'
  },
  {
    re: /\borca\s+plugin\s+test\b|\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b|\bvitest\b|\bnode\s+--test\b/i,
    label: '自动化测试'
  },
  { re: /\borca\s+plugin\s+(?:validate|check)\b/i, label: '插件规范校验' },
  { re: /\bego-browser\s+nodejs\b/i, label: '桌面浏览器预览验收' },
  {
    re: /verify-mumu|webview_devtools_remote|\badb(?:\.exe)?\b[\s\S]*\b(?:am\s+start|install\b)/i,
    label: '手机模拟器预览验收'
  },
  { re: /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?deploy\b|\bwrangler\s+deploy\b/i, label: '线上发布部署' },
  { re: /\blive-smoke\b|\bsmoke\.(?:py|mjs|ts|js)\b/i, label: '线上可用性检查' },
  { re: /(?:^|[;&|\n]\s*)git\s+push\b/i, label: '推送至 GitHub' }
]

const VERIFY_LABEL_ORDER = new Map<string, number>(
  VERIFY_CMD_PATTERNS.map((item, idx) => [item.label, idx])
)

function isEnvProbeCommand(command: string): boolean {
  return /\bego-browser\s+skill\b|\badb(?:\.exe)?\s+(?:devices|version|reverse\s+--list)\b|\bGet-NetTCPConnection\b|\bnetstat\b|\bGet-CimInstance\b|\bGet-Date\b|--help\b/i.test(
    command
  )
}

export function detectVerificationLabels(command: string): string[] {
  const labels: string[] = []
  for (const item of VERIFY_CMD_PATTERNS) {
    if (!item.re.test(command)) continue
    // Exclude pure GitHub issue screenshot inspection scripts from desktop preview verification
    if (
      item.label === '桌面浏览器预览验收' &&
      /(?:issue-\d+-inspect|github\.com\/)/i.test(command) &&
      !/(?:verify|refresh|preview|shots|8797)/i.test(command)
    ) {
      continue
    }
    labels.push(item.label)
  }
  return labels
}

function resolveVerificationOutcomes(
  labels: readonly string[],
  passed: boolean,
  output: string
): Array<{ label: string; passed: boolean }> {
  if (
    !passed &&
    labels.includes('TypeScript 类型检查') &&
    labels.includes('项目构建校验')
  ) {
    const hasTsError = /\berror TS\d+\b/i.test(output)
    const buildStarted = /\bvite\s+build\b|building for production|assembleLocalPreview/i.test(output)
    if (hasTsError && !buildStarted) {
      return labels
        .filter((l) => l !== '项目构建校验')
        .map((label) => ({ label, passed: false }))
    }
    if (buildStarted && !hasTsError) {
      return labels.map((label) => ({
        label,
        passed: label === 'TypeScript 类型检查'
      }))
    }
  }
  return labels.map((label) => ({ label, passed }))
}

function isCommandOutputPassing(output: string, isError: boolean, state: string): boolean {
  if (isError || state === 'failed') return false
  if (/exited with code [1-9]/i.test(output)) return false
  if (/\bERR!\b|\bFAIL\b|AssertionError|error TS\d+/i.test(output) && !/0 errors|No errors found/i.test(output)) {
    return false
  }
  return true
}

function extractSessionIdFromMessageId(id: string): string | null {
  const m = id.match(/^legacy:[^:]+:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):/i)
  return m ? m[1] : null
}

function extractCommandString(input: Record<string, unknown> | null): string {
  if (!input) return ''
  return (
    asString(input.command) ||
    asString(input.CommandLine) ||
    asString(input.cmd) ||
    asString(input.code) ||
    ''
  ).trim()
}

function extractPathFromInput(input: Record<string, unknown> | null): string | null {
  if (!input) return null
  return asNullableString(input.Path || input.path || input.filePath || input.targetPath)
}

export interface RawWorkerReadPage {
  dispatchId: string
  source: 'transcript' | 'terminal' | 'none'
  provider: string | null
  messages: Record<string, unknown>[]
  terminalLines: string[]
  nextCursor: string | null
  limited: boolean
  warnings: string[]
  sessionId: string | null
}

export function parseWorkerReadPageJson(raw: string): RawWorkerReadPage | null {
  const parsed = asRecord(safeJsonParse(raw))
  if (!parsed) return null
  const result = asRecord(parsed.result) ?? parsed
  const dispatchId = asString(result.dispatchId).trim()
  if (!dispatchId) return null

  const sourceRaw = asString(result.source, 'none')
  const source: 'transcript' | 'terminal' | 'none' =
    sourceRaw === 'transcript' ? 'transcript' : sourceRaw === 'terminal' ? 'terminal' : 'none'
  const provider = asNullableString(result.provider)
  const warnings = Array.isArray(result.warnings) ? result.warnings.map(String) : []

  const transcript = asRecord(result.transcript)
  const rawMessages = transcript && Array.isArray(transcript.messages) ? transcript.messages : []
  const messages: Record<string, unknown>[] = []
  let sessionId: string | null = null

  for (const row of rawMessages) {
    const rec = asRecord(row)
    if (!rec) continue
    messages.push(rec)
    if (!sessionId) {
      sessionId = extractSessionIdFromMessageId(asString(rec.id))
    }
    if (!sessionId && asString(rec.role) === 'user' && Array.isArray(rec.blocks)) {
      for (const b of rec.blocks) {
        const block = asRecord(b)
        const text = block ? asString(block.text) : ''
        const sm = text.match(/Your Orca session ID is:\s*orca_session_id:([0-9a-f-]+)/i)
        if (sm) {
          sessionId = sm[1]
          break
        }
      }
    }
  }

  const terminal = asRecord(result.terminal)
  const terminalLines: string[] = []
  if (terminal) {
    if (Array.isArray(terminal.lines)) {
      for (const line of terminal.lines) terminalLines.push(String(line))
    } else if (typeof terminal.text === 'string') {
      terminalLines.push(...terminal.text.replace(/\r\n/g, '\n').split('\n'))
    }
  } else if (typeof result.output === 'string') {
    terminalLines.push(...result.output.replace(/\r\n/g, '\n').split('\n'))
  }

  const nextCursor =
    (transcript ? asNullableString(transcript.nextCursor) : null) || asNullableString(result.nextCursor)
  const limited = Boolean(transcript?.limited || result.limited)

  return {
    dispatchId,
    source,
    provider,
    messages,
    terminalLines,
    nextCursor,
    limited,
    warnings,
    sessionId
  }
}

export function buildParsedWorkerProcess(pages: readonly RawWorkerReadPage[]): ParsedWorkerProcess {
  const first = pages[0]
  if (!first) {
    return {
      dispatchId: '',
      provider: null,
      source: 'none',
      checklist: [],
      timeline: [],
      modifiedFiles: [],
      verifications: [],
      assistantSummary: null,
      warnings: [],
      truncated: false
    }
  }

  const checklistMap: ChecklistStep[] = []
  let latestChecklist: ChecklistStep[] = []
  const timeline: ProcessTimelineStep[] = []
  const fileMap = new Map<string, ModifiedFileEntry>()
  const verificationMap = new Map<
    string,
    {
      entry: VerificationEntry
      attempts: number
      totalFailures: number
      order: number
    }
  >()
  let verifySeq = 0
  const warningSet = new Set<string>()
  let assistantSummary: string | null = null
  let stepSeq = 0
  let inspectBatchCount = 0
  let inspectFiles: string[] = []

  const flushInspectBatch = (ts: number | null): void => {
    if (inspectBatchCount === 0) return
    stepSeq += 1
    const preview = inspectFiles.slice(0, 4).join('、')
    const more = inspectFiles.length > 4 ? ` 等 ${inspectFiles.length} 个文件` : ''
    timeline.push({
      id: `step-${stepSeq}`,
      kind: 'inspect',
      title: `查阅项目代码与配置（${inspectBatchCount} 项）`,
      summary: preview ? `已阅读 ${preview}${more}` : `已查阅 ${inspectBatchCount} 项文件`,
      detail: inspectFiles.length ? inspectFiles.join('\n') : null,
      timestamp: ts,
      status: 'ok',
      filePath: null
    })
    inspectBatchCount = 0
    inspectFiles = []
  }

  for (const page of pages) {
    for (const w of page.warnings) warningSet.add(w)
    if (page.source === 'terminal' && page.terminalLines.length > 0 && page.messages.length === 0) {
      const cleaned = page.terminalLines.map((l) => l.trimEnd()).filter((l) => l.trim())
      if (cleaned.length > 0) {
        stepSeq += 1
        timeline.push({
          id: `step-${stepSeq}`,
          kind: 'command',
          title: '终端执行日志',
          summary: `捕获到 ${cleaned.length} 行终端输出`,
          detail: truncateText(cleaned.slice(-80).join('\n'), 3200),
          timestamp: null,
          status: 'ok',
          filePath: null
        })
      }
      continue
    }

    for (const msg of page.messages) {
      const role = asString(msg.role)
      const timestamp = asNullableNumber(msg.timestamp)
      const blocks = Array.isArray(msg.blocks) ? msg.blocks : []
      if (role === 'user' || role === 'reasoning') continue

      // Match tool-calls with their sibling tool-result blocks by callId
      const resultByCallId = new Map<string, { output: string; isError: boolean }>()
      for (const rawBlock of blocks) {
        const b = asRecord(rawBlock)
        if (!b || b.type !== 'tool-result') continue
        const callId = asString(b.callId)
        if (callId) {
          resultByCallId.set(callId, {
            output: asString(b.output),
            isError: Boolean(b.isError)
          })
        }
      }

      for (const rawBlock of blocks) {
        const b = asRecord(rawBlock)
        if (!b) continue
        const bType = asString(b.type)

        if (bType === 'text') {
          const text = asString(b.text).trim()
          if (!text) continue
          flushInspectBatch(timestamp)
          assistantSummary = truncateText(text, 2200)
          const firstLine = text.split('\n').find((l) => l.trim()) || text
          stepSeq += 1
          timeline.push({
            id: `step-${stepSeq}`,
            kind: 'note',
            title: 'Antigravity 阶段汇报',
            summary: truncateText(firstLine.replace(/^#+\s*/, ''), 110),
            detail: truncateText(text, 2400),
            timestamp,
            status: 'ok',
            filePath: null
          })
          continue
        }

        if (bType !== 'tool-call') continue
        const name = asString(b.name)
        const input = asRecord(b.input)
        const state = asString(b.state, 'completed').toLowerCase()
        const callId = asString(b.callId)
        const result = callId ? resultByCallId.get(callId) : undefined
        const outputText = result?.output ?? ''
        const isError = Boolean(result?.isError || state === 'failed')

        if (name === 'update_steps') {
          const rawSteps = input && Array.isArray(input.steps) ? input.steps : []
          const parsedSteps: ChecklistStep[] = []
          for (const st of rawSteps) {
            const rec = asRecord(st)
            if (!rec) continue
            const title = asString(rec.title).trim()
            if (!title) continue
            const rawStatus = asString(rec.status, 'pending')
            const normalizedStatus: ChecklistStep['status'] =
              rawStatus === 'done' ||
              rawStatus === 'in_progress' ||
              rawStatus === 'skipped' ||
              rawStatus === 'failed'
                ? rawStatus
                : 'pending'
            parsedSteps.push({ title, status: normalizedStatus })
          }
          if (parsedSteps.length > 0) {
            latestChecklist = parsedSteps
            if (checklistMap.length === 0) checklistMap.push(...parsedSteps)
          }
          continue
        }

        if (name === 'read_file') {
          const filePath = extractPathFromInput(input)
          inspectBatchCount += 1
          if (filePath) {
            const disp = normalizeDisplayPath(filePath)
            if (!inspectFiles.includes(disp)) inspectFiles.push(disp)
          }
          continue
        }

        if (name === 'Diff' || name === 'edit_file' || name === 'write_file') {
          flushInspectBatch(timestamp)
          const rawPath = extractPathFromInput(input)
          const cleanPath = rawPath ? rawPath.replace(/^\/(?=[A-Za-z]:[\\/])/, '') : null
          const displayPath = cleanPath ? normalizeDisplayPath(cleanPath) : null
          const action: ModifiedFileEntry['action'] =
            name === 'write_file' ? 'created' : name === 'Diff' ? 'diff' : 'edited'

          if (cleanPath && displayPath) {
            const existing = fileMap.get(displayPath)
            if (!existing || (existing.action === 'diff' && action !== 'diff')) {
              fileMap.set(displayPath, { path: cleanPath, displayPath, action })
            }
          }

          // Avoid double entries when edit_file immediately precedes a Diff of the same file
          const prev = timeline[timeline.length - 1]
          if (
            name === 'Diff' &&
            prev &&
            prev.kind === 'edit' &&
            (!prev.filePath || prev.filePath === displayPath)
          ) {
            if (displayPath) {
              prev.filePath = displayPath
              prev.title = `修改文件：${displayPath}`
            }
            if (outputText.trim()) {
              prev.detail = truncateText(outputText, 2400)
            }
            continue
          }

          stepSeq += 1
          const verb = name === 'write_file' ? '写入文件' : '修改文件'
          timeline.push({
            id: `step-${stepSeq}`,
            kind: isError ? 'error' : 'edit',
            title: displayPath ? `${verb}：${displayPath}` : `${verb}`,
            summary: isError
              ? truncateText(outputText || '文件写入失败', 140)
              : displayPath
                ? `已更新 ${displayPath}`
                : '已完成代码编辑',
            detail: outputText.trim() ? truncateText(outputText, 2400) : null,
            timestamp,
            status: isError ? 'error' : 'ok',
            filePath: displayPath
          })
          continue
        }

        if (
          name === 'execute' ||
          name === 'run_command' ||
          name === 'bash' ||
          name === 'shell' ||
          name === 'codemode'
        ) {
          flushInspectBatch(timestamp)
          const cmd = extractCommandString(input)
          // Skip noisy orchestration self-signaling commands unless they failed
          if (/orca\s+orchestration\s+(?:task-update|check)\b/i.test(cmd) && !isError) continue

          const verifyLabels = cmd ? detectVerificationLabels(cmd) : []
          const passed = isCommandOutputPassing(outputText, isError, state)

          if (verifyLabels.length > 0) {
            const outcomes = resolveVerificationOutcomes(verifyLabels, passed, outputText)
            const compactCmd = truncateText(cmd.replace(/\s+/g, ' '), 240)
            const snippet = outputText.trim() ? truncateText(outputText, 600) : null
            for (const outcome of outcomes) {
              const prev = verificationMap.get(outcome.label)
              const attempts = (prev?.attempts ?? 0) + 1
              const totalFailures = (prev?.totalFailures ?? 0) + (outcome.passed ? 0 : 1)
              const priorFailures = outcome.passed ? totalFailures : Math.max(0, totalFailures - 1)
              const entry: VerificationEntry = {
                label: outcome.label,
                command: compactCmd,
                passed: outcome.passed,
                outputSnippet: snippet,
                timestamp,
                attempts,
                priorFailures
              }
              verificationMap.set(outcome.label, {
                entry,
                attempts,
                totalFailures,
                order: prev?.order ?? ++verifySeq
              })
            }
          }

          const toolName = input ? asNullableString(input.ToolName) : null
          const summaryCmd = cmd
            ? truncateText(cmd.replace(/\s+/g, ' '), 110)
            : toolName
              ? `调用工具 ${toolName}`
              : '执行命令'

          const isProbe = verifyLabels.length === 0 && Boolean(cmd && isEnvProbeCommand(cmd))
          const stepTitle =
            verifyLabels.length > 0
              ? `${verifyLabels.join(' + ')}${passed ? '（通过）' : '（失败）'}`
              : isProbe
                ? passed
                  ? '环境与状态检查'
                  : '环境检查（未通过）'
                : isError || !passed
                  ? '命令执行异常'
                  : '执行命令检查'

          stepSeq += 1
          timeline.push({
            id: `step-${stepSeq}`,
            kind: isError ? 'error' : verifyLabels.length > 0 ? 'verify' : 'command',
            title: stepTitle,
            summary: summaryCmd,
            detail:
              cmd || outputText
                ? truncateText(
                    [cmd ? `$ ${cmd}` : '', outputText ? `\n${outputText}` : ''].filter(Boolean).join('\n'),
                    2400
                  )
                : null,
            timestamp,
            status: passed ? 'ok' : 'error',
            filePath: null
          })
        }
      }
    }
  }

  flushInspectBatch(null)

  const verifications = Array.from(verificationMap.values())
    .sort((a, b) => {
      const pa = VERIFY_LABEL_ORDER.get(a.entry.label) ?? 999
      const pb = VERIFY_LABEL_ORDER.get(b.entry.label) ?? 999
      if (pa !== pb) return pa - pb
      return a.order - b.order
    })
    .map((item) => item.entry)

  const lastPage = pages[pages.length - 1]
  return {
    dispatchId: first.dispatchId,
    provider: first.provider,
    source: first.source,
    checklist: latestChecklist,
    timeline: timeline.slice(-60),
    modifiedFiles: Array.from(fileMap.values()),
    verifications: verifications.slice(-20),
    assistantSummary,
    warnings: Array.from(warningSet),
    truncated: Boolean(lastPage?.nextCursor)
  }
}

export function parseAutomationsJson(raw: string): OrcaAutomationInfo[] {
  const parsed = asRecord(safeJsonParse(raw))
  if (!parsed) return []
  const result = asRecord(parsed.result) ?? parsed
  const rows = Array.isArray(result.automations) ? result.automations : []
  const out: OrcaAutomationInfo[] = []
  for (const row of rows) {
    const obj = asRecord(row)
    if (!obj) continue
    const id = asString(obj.id).trim()
    const name = asString(obj.name).trim()
    if (!id || !name) continue
    out.push({
      id,
      name,
      prompt: asString(obj.prompt),
      agentId: asNullableString(obj.agentId),
      enabled: obj.enabled !== false,
      nextRunAt: asNullableNumber(obj.nextRunAt)
    })
  }
  return out
}

function unescapeHtmlAttr(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .trim()
}

export function extractHtmlImageUrls(html: string): string[] {
  if (!html) return []
  const urls: string[] = []
  const seen = new Set<string>()
  const imgRe = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/gi
  let m: RegExpExecArray | null
  while ((m = imgRe.exec(html)) !== null) {
    const raw = unescapeHtmlAttr(m[1] || m[2] || '')
    if (!raw || !/^https:\/\//i.test(raw)) continue
    if (seen.has(raw)) continue
    seen.add(raw)
    urls.push(raw)
  }
  return urls
}

export function parseGhHtmlImageUrls(rawJson: string): string[] {
  const parsed = safeJsonParse(rawJson)
  const urls: string[] = []
  const seen = new Set<string>()
  const addFromRecord = (rec: Record<string, unknown> | null): void => {
    if (!rec) return
    const html = asString(rec.body_html)
    if (!html) return
    for (const url of extractHtmlImageUrls(html)) {
      if (seen.has(url)) continue
      seen.add(url)
      urls.push(url)
    }
  }
  if (Array.isArray(parsed)) {
    for (const row of parsed) addFromRecord(asRecord(row))
  } else {
    addFromRecord(asRecord(parsed))
  }
  return urls
}

export function matchSignedImageUrl(rawUrl: string, signedUrls: readonly string[]): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed || signedUrls.length === 0) return null

  // 1. Exact URL match
  const exact = signedUrls.find((u) => u === trimmed)
  if (exact) return exact

  // 2. Match by GitHub attachment UUID (e.g. user-attachments/assets/<uuid> -> private-user-images/.../<id>-<uuid>.png?jwt=...)
  const uuidMatch = trimmed.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
  if (uuidMatch) {
    const uuidLower = uuidMatch[0].toLowerCase()
    const byUuid = signedUrls.find((u) => u.toLowerCase().includes(uuidLower))
    if (byUuid) return byUuid
  }

  // 3. Match by last path segment (filename/asset id)
  try {
    const parsed = new URL(trimmed)
    const seg = parsed.pathname.split('/').filter(Boolean).pop() || ''
    if (seg.length >= 6) {
      const segLower = seg.toLowerCase()
      const bySeg = signedUrls.find((u) => {
        try {
          return new URL(u).pathname.toLowerCase().includes(segLower)
        } catch {
          return false
        }
      })
      if (bySeg) return bySeg
    }
  } catch {
    // Ignore malformed URL
  }

  return null
}
