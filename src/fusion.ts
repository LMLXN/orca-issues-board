import type {
  BoardCounts,
  FusedIssueSummary,
  FusedStatus,
  GitHubIssue,
  LinkedProgressPreview,
  LiveAgentInfo,
  LiveWorkspaceInfo,
  OrcaItemLink,
  OrcaItemSummary,
  OrcaWorkEntry,
  StatusBarTone
} from './types'

export const FUSED_STATUS_LABELS: Record<FusedStatus, string> = {
  working: 'Antigravity 修改中',
  'needs-you': '待确认',
  waiting: '等待构建/外部',
  resolved: '已解决',
  open: '待处理'
}

const ACTIVE_WORKER_STATES = new Set([
  'working',
  'running',
  'ready',
  'live',
  'active',
  'queued',
  'dispatching',
  'starting',
  'in_progress'
])

const BOILERPLATE_WORDS = new Set([
  'sakuraos',
  'sakura',
  'github',
  'issue',
  'issues',
  'orca',
  'antigravity',
  '修复',
  '优化',
  '新增',
  '修改',
  '更新',
  '调整',
  '支持',
  '问题',
  '页面',
  '功能',
  '制作',
  '插件',
  '本地',
  '线上',
  '处理',
  '一下',
  '一个',
  '这个',
  '目前',
  '需要'
])

export interface IssueMatchResult {
  reason: 'url' | 'issue-number' | 'title-similarity'
  item: OrcaItemSummary | null
  work: OrcaWorkEntry | null
  dispatchId: string | null
  dispatchLink: OrcaItemLink | null
}

function normalizeIssueUrl(url: string): string {
  return url
    .trim()
    .toLowerCase()
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '')
}

function expectedIssueUrls(repo: string, issue: GitHubIssue): string[] {
  const urls = new Set<string>()
  if (issue.url) urls.add(normalizeIssueUrl(issue.url))
  if (repo) urls.add(normalizeIssueUrl(`https://github.com/${repo}/issues/${issue.number}`))
  return Array.from(urls)
}

function textContainsIssueNumber(text: string, issueNumber: number, repo: string): boolean {
  if (!text) return false
  const n = String(issueNumber)
  const hashRe = new RegExp(`(?:^|[^\\w/])#${n}(?!\\d)`)
  if (hashRe.test(text)) return true
  const pathRe = new RegExp(`(?:issues/|issue\\s*#?|议题\\s*#?)${n}(?!\\d)`, 'i')
  if (pathRe.test(text)) return true
  if (repo) {
    const escapedRepo = repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const repoHashRe = new RegExp(`${escapedRepo}#${n}(?!\\d)`, 'i')
    if (repoHashRe.test(text)) return true
  }
  return false
}

function tokenizeForMatch(input: string): string[] {
  const lower = input.toLowerCase().replace(/https?:\/\/\S+/g, ' ')
  const tokens = new Set<string>()

  // ASCII/alphanumeric words length >= 3
  const asciiMatches = lower.match(/[a-z0-9_-]{3,}/g) ?? []
  for (const w of asciiMatches) {
    if (!BOILERPLATE_WORDS.has(w)) tokens.add(w)
  }

  // Chinese 2-char bigrams from CJK runs (skipping boilerplate)
  const cjkRuns = lower.match(/[\u4e00-\u9fff]{2,}/g) ?? []
  for (const run of cjkRuns) {
    if (BOILERPLATE_WORDS.has(run)) continue
    if (run.length <= 4) {
      tokens.add(run)
    }
    for (let i = 0; i <= run.length - 2; i++) {
      const gram = run.slice(i, i + 2)
      if (!BOILERPLATE_WORDS.has(gram)) tokens.add(gram)
    }
  }
  return Array.from(tokens)
}

function stripBoilerplateText(input: string): string {
  let out = input.toLowerCase().replace(/[^\u4e00-\u9fffa-z0-9]/g, '')
  for (const word of BOILERPLATE_WORDS) {
    out = out.split(word).join('')
  }
  return out
}

function isConservativeTitleMatch(issueTitle: string, candidateTitle: string): boolean {
  const cleanA = stripBoilerplateText(issueTitle)
  const cleanB = stripBoilerplateText(candidateTitle)
  if (cleanA.length >= 8 && cleanB.length >= 8 && (cleanA.includes(cleanB) || cleanB.includes(cleanA))) {
    return true
  }

  const tokensA = tokenizeForMatch(issueTitle)
  const tokensB = tokenizeForMatch(candidateTitle)
  if (tokensA.length < 2 || tokensB.length < 2) return false
  const setB = new Set(tokensB)
  let shared = 0
  for (const t of tokensA) {
    if (setB.has(t)) shared += 1
  }
  const dice = (2 * shared) / (tokensA.length + tokensB.length)
  return shared >= 3 && dice >= 0.55
}

function pickPrimaryDispatchLink(item: OrcaItemSummary): OrcaItemLink | null {
  const dispatches = item.links.filter((l) => l.kind === 'dispatch' && Boolean(l.latest || l.ref))
  if (dispatches.length === 0) return null
  // Prefer active dispatch, otherwise the most recently started/settled one
  const active = dispatches.find((l) => l.state && ACTIVE_WORKER_STATES.has(l.state.toLowerCase()))
  if (active) return active
  return dispatches.reduce((best, cur) => {
    const bestTs = best.settledAt ?? best.startedAt ?? 0
    const curTs = cur.settledAt ?? cur.startedAt ?? 0
    return curTs >= bestTs ? cur : best
  }, dispatches[0])
}

function findWorkForDispatch(
  dispatchLink: OrcaItemLink | null,
  works: readonly OrcaWorkEntry[]
): OrcaWorkEntry | null {
  if (!dispatchLink) return null
  const targets = [dispatchLink.latest, dispatchLink.ref].filter((x): x is string => Boolean(x))
  for (const id of targets) {
    const hit = works.find((w) => w.dispatchId === id)
    if (hit) return hit
  }
  return null
}

function itemHasExactUrl(item: OrcaItemSummary, targetUrls: readonly string[]): boolean {
  for (const link of item.links) {
    if (link.ref && targetUrls.includes(normalizeIssueUrl(link.ref))) return true
  }
  const combined = `${item.title}\n${item.description ?? ''}\n${item.doneMeans ?? ''}`.toLowerCase()
  return targetUrls.some((u) => combined.includes(u))
}

function itemMentionsIssueNumber(item: OrcaItemSummary, issueNumber: number, repo: string): boolean {
  const fields = [item.title, item.description ?? '', item.doneMeans ?? '', ...item.links.map((l) => l.title ?? '')]
  return fields.some((f) => textContainsIssueNumber(f, issueNumber, repo))
}

function sortItemsByRecency(items: readonly OrcaItemSummary[]): OrcaItemSummary[] {
  return [...items].sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0))
}

function sortWorksByRecency(works: readonly OrcaWorkEntry[]): OrcaWorkEntry[] {
  return [...works].sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
}

function findFallbackWorkForIssue(
  issue: GitHubIssue,
  repo: string,
  targetUrls: readonly string[],
  works: readonly OrcaWorkEntry[]
): OrcaWorkEntry | null {
  const byRef = works.find(
    (w) =>
      targetUrls.some((u) => w.title.toLowerCase().includes(u)) ||
      textContainsIssueNumber(w.title, issue.number, repo)
  )
  if (byRef) return byRef
  return works.find((w) => isConservativeTitleMatch(issue.title, w.title)) ?? null
}

export function matchIssueToOrca(
  issue: GitHubIssue,
  repo: string,
  items: readonly OrcaItemSummary[],
  works: readonly OrcaWorkEntry[],
  allowLooseMatch = true
): IssueMatchResult | null {
  const sortedItems = sortItemsByRecency(items)
  const sortedWorks = sortWorksByRecency(works)
  const targetUrls = expectedIssueUrls(repo, issue)

  const resolveItemMatch = (
    reason: IssueMatchResult['reason'],
    item: OrcaItemSummary
  ): IssueMatchResult => {
    const dispatchLink = pickPrimaryDispatchLink(item)
    const work =
      findWorkForDispatch(dispatchLink, sortedWorks) ??
      (allowLooseMatch ? findFallbackWorkForIssue(issue, repo, targetUrls, sortedWorks) : null)
    const dispatchId = dispatchLink ? dispatchLink.latest || dispatchLink.ref : work?.dispatchId ?? null
    return { reason, item, work, dispatchId, dispatchLink }
  }

  // Priority 1: Exact GitHub Issue URL in item links or fields
  const urlItem = sortedItems.find((item) => itemHasExactUrl(item, targetUrls))
  if (urlItem) return resolveItemMatch('url', urlItem)

  // When browsing a repo other than the auto-managed repo, stop after exact URL matching
  // to avoid falsely associating another project's #1 / similar title with unrelated Orca items.
  if (!allowLooseMatch) {
    const urlWork = sortedWorks.find((w) => targetUrls.some((u) => w.title.toLowerCase().includes(u)))
    if (urlWork) {
      return { reason: 'url', item: null, work: urlWork, dispatchId: urlWork.dispatchId, dispatchLink: null }
    }
    return null
  }

  // Priority 2a: Explicit #number or URL in Item title/description/link titles
  const numItem = sortedItems.find((item) => itemMentionsIssueNumber(item, issue.number, repo))
  if (numItem) return resolveItemMatch('issue-number', numItem)

  // Priority 2b: Explicit #number or URL in standalone Work entry
  const numWork = sortedWorks.find(
    (w) =>
      targetUrls.some((u) => w.title.toLowerCase().includes(u)) ||
      textContainsIssueNumber(w.title, issue.number, repo)
  )
  if (numWork) {
    return { reason: 'issue-number', item: null, work: numWork, dispatchId: numWork.dispatchId, dispatchLink: null }
  }

  // Priority 3: Conservative title similarity fallback
  const simItem = sortedItems.find((item) => isConservativeTitleMatch(issue.title, item.title))
  if (simItem) return resolveItemMatch('title-similarity', simItem)

  const simWork = sortedWorks.find((w) => isConservativeTitleMatch(issue.title, w.title))
  if (simWork) {
    return {
      reason: 'title-similarity',
      item: null,
      work: simWork,
      dispatchId: simWork.dispatchId,
      dispatchLink: null
    }
  }

  return null
}

export function isWorkerActiveState(state: string | null | undefined): boolean {
  if (!state) return false
  return ACTIVE_WORKER_STATES.has(state.trim().toLowerCase())
}

export function computeFusedStatus(
  issue: GitHubIssue,
  match: IssueMatchResult | null,
  liveAgents: readonly LiveAgentInfo[] = []
): FusedStatus {
  const itemStatus = match?.item?.status.toLowerCase() ?? null
  const workState = match?.work?.state.toLowerCase() ?? match?.dispatchLink?.state?.toLowerCase() ?? null

  const matchingLiveAgent = match
    ? liveAgents.find((a) => {
        if (match.work?.title && a.taskTitle && a.taskTitle.includes(match.work.title.slice(0, 12))) return true
        if (match.item?.title && a.taskTitle && a.taskTitle.includes(match.item.title.slice(0, 12))) return true
        return false
      })
    : undefined

  const itemClosed = itemStatus === 'done' || itemStatus === 'cancelled'

  // 1. Active worker working
  if (isWorkerActiveState(workState) || matchingLiveAgent?.state === 'working') {
    return 'working'
  }

  // 2. Item needs human confirmation
  if (
    !itemClosed &&
    (itemStatus === 'needs_you' ||
      itemStatus === 'needs-you' ||
      Boolean(match?.item?.question) ||
      matchingLiveAgent?.state === 'blocked')
  ) {
    return 'needs-you'
  }

  // 3. Item waiting on build / external
  if (!itemClosed && (itemStatus === 'waiting' || Boolean(match?.item?.waitNote))) {
    return 'waiting'
  }

  // 4. Resolved on GitHub or marked Done in Orca
  if (issue.state === 'CLOSED' || itemStatus === 'done') {
    return 'resolved'
  }

  // 5. Open and waiting to be picked up
  return 'open'
}

function buildBodyPreview(body: string): string {
  const plain = body
    .replace(/```[\s\S]*?```/g, ' [代码片段] ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' [图片] ')
    .replace(/<img\b[^>]*>/gi, ' [图片] ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*`_~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (plain.length <= 120) return plain
  return `${plain.slice(0, 119).trimEnd()}…`
}

function buildLinkedHeadline(fusedStatus: FusedStatus, match: IssueMatchResult): string {
  if (fusedStatus === 'working') {
    const agent = match.work?.agent || 'Antigravity'
    return `${agent} 正在处理中 · 点开查看实时步骤`
  }
  if (fusedStatus === 'needs-you') {
    return match.item?.question?.text
      ? `待确认：${match.item.question.text.slice(0, 48)}`
      : '需要你确认方案后继续处理'
  }
  if (fusedStatus === 'waiting') {
    return match.item?.waitNote ? `等待中：${match.item.waitNote.slice(0, 48)}` : '等待外部构建或响应'
  }
  if (match.dispatchLink?.reportSubject) {
    return match.dispatchLink.reportSubject
  }
  if (match.item?.closeNote) {
    return match.item.closeNote.slice(0, 68)
  }
  if (match.work) {
    return `已关联 ${match.work.agent} 任务记录`
  }
  return match.item ? `已关联 Orca 任务 #${match.item.number}` : '已关联处理记录'
}

export function buildFusedIssues(
  issues: readonly GitHubIssue[],
  repo: string,
  items: readonly OrcaItemSummary[],
  works: readonly OrcaWorkEntry[],
  liveAgents: readonly LiveAgentInfo[] = [],
  _liveWorkspaces: readonly LiveWorkspaceInfo[] = [],
  allowLooseMatch = true
): FusedIssueSummary[] {
  const fused = issues.map((issue): FusedIssueSummary => {
    const match = matchIssueToOrca(issue, repo, items, works, allowLooseMatch)
    const fusedStatus = computeFusedStatus(issue, match, liveAgents)
    const linked: LinkedProgressPreview | null = match
      ? {
          matchReason: match.reason,
          itemNumber: match.item?.number ?? null,
          itemStatus: match.item?.status ?? null,
          dispatchId: match.dispatchId,
          workerState: match.work?.state ?? match.dispatchLink?.state ?? null,
          agent: match.work?.agent ?? (match.dispatchId ? 'antigravity' : null),
          headline: buildLinkedHeadline(fusedStatus, match),
          reportSubject: match.dispatchLink?.reportSubject ?? null,
          updatedAtMs:
            match.item?.updatedAt ??
            match.dispatchLink?.settledAt ??
            match.work?.startedAt ??
            match.dispatchLink?.startedAt ??
            null
        }
      : null

    return {
      number: issue.number,
      title: issue.title,
      state: issue.state,
      stateReason: issue.stateReason,
      fusedStatus,
      fusedLabel: FUSED_STATUS_LABELS[fusedStatus],
      author: issue.author,
      labels: issue.labels,
      createdAt: issue.createdAt,
      updatedAt: issue.updatedAt,
      closedAt: issue.closedAt,
      url: issue.url,
      commentsCount: issue.commentsCount,
      bodyPreview: buildBodyPreview(issue.body),
      linked,
      isDemo: false
    }
  })

  // Sort: needs-you > working > open > waiting > resolved, then by updatedAt desc
  const priority: Record<FusedStatus, number> = {
    'needs-you': 0,
    working: 1,
    open: 2,
    waiting: 3,
    resolved: 4
  }

  return fused.sort((a, b) => {
    const pDiff = priority[a.fusedStatus] - priority[b.fusedStatus]
    if (pDiff !== 0) return pDiff
    const tsA = Date.parse(a.updatedAt) || 0
    const tsB = Date.parse(b.updatedAt) || 0
    if (tsB !== tsA) return tsB - tsA
    return b.number - a.number
  })
}

export function computeBoardCounts(issues: readonly FusedIssueSummary[]): BoardCounts {
  const counts: BoardCounts = {
    total: issues.length,
    open: 0,
    working: 0,
    needsYou: 0,
    waiting: 0,
    resolved: 0
  }
  for (const item of issues) {
    if (item.fusedStatus === 'open') counts.open += 1
    else if (item.fusedStatus === 'working') counts.working += 1
    else if (item.fusedStatus === 'needs-you') counts.needsYou += 1
    else if (item.fusedStatus === 'waiting') counts.waiting += 1
    else if (item.fusedStatus === 'resolved') counts.resolved += 1
  }
  return counts
}

export interface StatusBarPatch {
  id: 'issues-status'
  text: string
  icon: 'bug'
  tone: StatusBarTone
  tooltip: string
}

export function buildStatusBarPatch(
  repo: string,
  counts: BoardCounts,
  error: string | null,
  syncing: boolean
): StatusBarPatch {
  if (error) {
    return {
      id: 'issues-status',
      text: '议题 异常',
      icon: 'bug',
      tone: 'danger',
      tooltip: `${repo} 议题同步异常：${error}`
    }
  }

  if (syncing && counts.total === 0) {
    return {
      id: 'issues-status',
      text: '议题 同步中',
      icon: 'bug',
      tone: 'neutral',
      tooltip: `正在同步 ${repo} 的 GitHub 议题与 Antigravity 进度…`
    }
  }

  const parts: string[] = []
  if (counts.working > 0) parts.push(`${counts.working} 条修改中`)
  if (counts.needsYou > 0) parts.push(`${counts.needsYou} 条待确认`)
  if (counts.open > 0) parts.push(`${counts.open} 条待处理`)
  if (counts.waiting > 0) parts.push(`${counts.waiting} 条等待中`)
  if (counts.resolved > 0) parts.push(`${counts.resolved} 条已解决`)
  const summaryLine = parts.length > 0 ? parts.join(' · ') : '当前无未处理议题'

  if (counts.needsYou > 0) {
    return {
      id: 'issues-status',
      text: `议题 ${counts.needsYou} 待确认`,
      icon: 'bug',
      tone: 'warning',
      tooltip: `${repo} · ${summaryLine}（点击刷新）`
    }
  }
  if (counts.working > 0) {
    return {
      id: 'issues-status',
      text: `议题 ${counts.working} 处理中`,
      icon: 'bug',
      tone: 'accent',
      tooltip: `${repo} · ${summaryLine}（点击刷新）`
    }
  }
  if (counts.open > 0) {
    return {
      id: 'issues-status',
      text: `议题 ${counts.open} 待办`,
      icon: 'bug',
      tone: 'accent',
      tooltip: `${repo} · ${summaryLine}（点击刷新）`
    }
  }
  if (counts.waiting > 0) {
    return {
      id: 'issues-status',
      text: `议题 ${counts.waiting} 等待中`,
      icon: 'bug',
      tone: 'accent',
      tooltip: `${repo} · ${summaryLine}（点击刷新）`
    }
  }

  return {
    id: 'issues-status',
    text: '议题 0',
    icon: 'bug',
    tone: 'neutral',
    tooltip: `${repo} · ${summaryLine}（点击刷新）`
  }
}
