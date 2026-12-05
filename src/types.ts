export type FusedStatus = 'working' | 'needs-you' | 'waiting' | 'resolved' | 'open'

export type StatusBarTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

export interface PluginSettings {
  repo: string
  botName: string
  pollIntervalSeconds: number
  showClosedByDefault: boolean
}

export const DEFAULT_SETTINGS: PluginSettings = {
  repo: 'LMLXN/sakura-os',
  botName: '情侣空间构建',
  pollIntervalSeconds: 60,
  showClosedByDefault: true
}

export interface GitHubLabel {
  name: string
  color: string
  description: string
}

export interface GitHubRepoOption {
  nameWithOwner: string
  description: string
  isPrivate: boolean
  updatedAt: string
  isAutoManaged: boolean
  isCustom: boolean
}

export interface RepoListResult {
  repos: GitHubRepoOption[]
  activeRepo: string
  autoRepo: string
  error: string | null
}

export interface GitHubComment {
  id: string
  author: string
  body: string
  createdAt: string
  updatedAt: string
  url: string
}

export interface GitHubIssue {
  number: number
  title: string
  body: string
  state: 'OPEN' | 'CLOSED'
  stateReason: string | null
  author: string
  labels: GitHubLabel[]
  createdAt: string
  updatedAt: string
  closedAt: string | null
  url: string
  commentsCount: number
  comments: GitHubComment[]
}

export interface OrcaItemLink {
  kind: string
  ref: string
  latest: string | null
  title: string | null
  state: string | null
  startedAt: number | null
  settledAt: number | null
  reportSubject: string | null
  reportBody: string | null
  reason: string | null
  pr: string | null
}

export interface OrcaItemQuestion {
  text: string
  options: string[]
}

export interface OrcaItemSummary {
  uid: string
  number: number
  title: string
  description: string | null
  doneMeans: string | null
  status: string
  chatId: string | null
  chatTitle: string | null
  question: OrcaItemQuestion | null
  closeNote: string | null
  waitNote: string | null
  links: OrcaItemLink[]
  createdAt: number | null
  updatedAt: number | null
  closedAt: number | null
}

export interface OrcaItemEvent {
  id: string
  kind: string
  at: number
  actorKind: string
  summary: string
  detail: string | null
}

export interface OrcaItemDetail {
  item: OrcaItemSummary
  events: OrcaItemEvent[]
}

export interface OrcaWorkEntry {
  id: string
  title: string
  agent: string
  state: string
  dispatchId: string
  workspace: string | null
  pr: string | null
  startedAt: number | null
  sourceTitle: string | null
}

export interface WorkerRuntimeInfo {
  dispatchId: string
  taskId: string | null
  runId: string | null
  state: string
  stage: string | null
  liveness: string
  activity: string | null
  lastActivity: string | null
  terminalId: string | null
  terminalState: string | null
  workspaceId: string | null
  waitingOnHuman: string | null
  sessionId: string | null
  agent: string | null
}

export interface ChecklistStep {
  title: string
  status: 'pending' | 'in_progress' | 'done' | 'skipped' | 'failed'
}

export type ProcessStepKind = 'plan' | 'edit' | 'verify' | 'command' | 'inspect' | 'note' | 'error'

export interface ProcessTimelineStep {
  id: string
  kind: ProcessStepKind
  title: string
  summary: string
  detail: string | null
  timestamp: number | null
  status: 'ok' | 'running' | 'error'
  filePath: string | null
}

export interface ModifiedFileEntry {
  path: string
  displayPath: string
  action: 'edited' | 'created' | 'diff'
}

export interface VerificationEntry {
  label: string
  command: string
  passed: boolean
  outputSnippet: string | null
  timestamp: number | null
  attempts?: number
  priorFailures?: number
}

export interface ParsedWorkerProcess {
  dispatchId: string
  provider: string | null
  source: 'transcript' | 'terminal' | 'none'
  checklist: ChecklistStep[]
  timeline: ProcessTimelineStep[]
  modifiedFiles: ModifiedFileEntry[]
  verifications: VerificationEntry[]
  assistantSummary: string | null
  warnings: string[]
  truncated: boolean
}

export interface LiveWorkspaceInfo {
  id: string
  name: string
  path: string
  branch: string | null
  statusState: string | null
  terminalCount: number
  lastActivityAt: number | null
}

export interface LiveAgentInfo {
  terminalId: string | null
  title: string | null
  agent: string | null
  state: string
  sessionId: string | null
  taskTitle: string | null
  workspaceId: string | null
}

export interface FocusTargetInfo {
  canFocusTerminal: boolean
  canResumeSession: boolean
  canOpenWorkspace: boolean
  terminalId: string | null
  workspaceId: string | null
  workspaceLabel: string | null
  sessionId: string | null
  agent: string | null
  dispatchId: string | null
}

export interface LinkedProgressPreview {
  matchReason: 'url' | 'issue-number' | 'title-similarity'
  itemNumber: number | null
  itemStatus: string | null
  dispatchId: string | null
  workerState: string | null
  agent: string | null
  headline: string
  reportSubject: string | null
  updatedAtMs: number | null
}

export interface FusedIssueSummary {
  number: number
  title: string
  state: 'OPEN' | 'CLOSED'
  stateReason: string | null
  fusedStatus: FusedStatus
  fusedLabel: string
  author: string
  labels: GitHubLabel[]
  createdAt: string
  updatedAt: string
  closedAt: string | null
  url: string
  commentsCount: number
  bodyPreview: string
  linked: LinkedProgressPreview | null
  isDemo: boolean
}

export interface BoardCounts {
  total: number
  open: number
  working: number
  needsYou: number
  waiting: number
  resolved: number
}

export interface BoardSnapshot {
  repo: string
  autoRepo: string
  isAutoManagedRepo: boolean
  botName: string
  settings: PluginSettings
  issues: FusedIssueSummary[]
  counts: BoardCounts
  lastSyncedAtMs: number | null
  syncing: boolean
  error: string | null
  cliWarnings: string[]
  automationName: string | null
  automationId: string | null
  isDemo: boolean
}

export interface IssueDetailPayload {
  issue: GitHubIssue
  fusedStatus: FusedStatus
  fusedLabel: string
  matchReason: 'url' | 'issue-number' | 'title-similarity' | null
  item: OrcaItemDetail | null
  worker: WorkerRuntimeInfo | null
  process: ParsedWorkerProcess | null
  resultSummary: {
    headline: string | null
    body: string | null
    closeNote: string | null
    question: OrcaItemQuestion | null
    waitNote: string | null
  }
  focus: FocusTargetInfo
  syncedAtMs: number
  warnings: string[]
  isDemo: boolean
}

export interface FocusWorkResult {
  ok: boolean
  action: 'focused-terminal' | 'resumed-session' | 'opened-workspace' | 'none'
  message: string
}

export interface TriggerSweepResult {
  ok: boolean
  automationId: string | null
  automationName: string | null
  message: string
}

export interface CloseIssueResult {
  ok: boolean
  number: number
  message: string
  snapshot?: BoardSnapshot
}

export interface IssueImageResult {
  ok: boolean
  dataUrl: string | null
  contentType: string | null
  chunk?: string
  chunkIndex?: number
  totalChunks?: number
  error?: string
}

export interface OrcaAutomationInfo {
  id: string
  name: string
  prompt: string
  agentId: string | null
  enabled: boolean
  nextRunAt: number | null
}

declare module 'orca' {
  interface PluginRequests {
    'issues.list': {
      input: { forceRefresh?: boolean; demo?: boolean } | undefined
      output: BoardSnapshot
    }
    'issues.getDetail': {
      input: { number: number; forceRefresh?: boolean; demo?: boolean }
      output: IssueDetailPayload
    }
    'issues.focusWork': {
      input: {
        number?: number
        dispatchId?: string | null
        terminalId?: string | null
        workspaceId?: string | null
        sessionId?: string | null
        agent?: string | null
        demo?: boolean
      }
      output: FocusWorkResult
    }
    'issues.triggerNow': {
      input: { number?: number; demo?: boolean } | undefined
      output: TriggerSweepResult
    }
    'issues.closeIssue': {
      input: { number: number; comment?: string; confirmed: boolean; demo?: boolean }
      output: CloseIssueResult
    }
    'issues.getImage': {
      input: { number: number; url: string; chunkIndex?: number; demo?: boolean }
      output: IssueImageResult
    }
    'issues.listRepos': {
      input: { forceRefresh?: boolean; demo?: boolean } | undefined
      output: RepoListResult
    }
    'issues.selectRepo': {
      input: { repo: string; demo?: boolean }
      output: BoardSnapshot
    }
  }
  interface PluginPanelEvents {
    'issues.state': BoardSnapshot
  }
}
