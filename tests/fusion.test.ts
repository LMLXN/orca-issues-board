import { assert, test } from 'orca/testing'
import {
  buildFusedIssues,
  buildStatusBarPatch,
  computeBoardCounts,
  computeFusedStatus,
  matchIssueToOrca
} from '../src/fusion'
import type { GitHubIssue, OrcaItemSummary, OrcaWorkEntry } from '../src/types'

function makeIssue(overrides: Partial<GitHubIssue> = {}): GitHubIssue {
  const num = overrides.number ?? 1
  return {
    number: num,
    title: `测试议题 #${num}`,
    body: '描述正文',
    state: 'OPEN',
    stateReason: null,
    author: 'LMLXN',
    labels: [],
    createdAt: '2026-12-05T00:00:00Z',
    updatedAt: '2026-12-05T01:00:00Z',
    closedAt: null,
    url: `https://github.com/LMLXN/sakura-os/issues/${num}`,
    commentsCount: 0,
    comments: [],
    ...overrides
  }
}

function makeItem(overrides: Partial<OrcaItemSummary> = {}): OrcaItemSummary {
  return {
    uid: 'uid-1',
    number: 1,
    title: '任务项',
    description: null,
    doneMeans: null,
    status: 'in_progress',
    chatId: null,
    chatTitle: null,
    question: null,
    closeNote: null,
    waitNote: null,
    links: [],
    createdAt: 1000,
    updatedAt: 2000,
    closedAt: null,
    ...overrides
  }
}

function makeWork(overrides: Partial<OrcaWorkEntry> = {}): OrcaWorkEntry {
  return {
    id: 'w-1',
    title: '后台助手任务',
    agent: 'antigravity',
    state: 'working',
    dispatchId: 'ctx_work_1',
    workspace: 'main',
    pr: null,
    startedAt: 2000,
    sourceTitle: null,
    ...overrides
  }
}

test('matches by priority: exact URL > #number > conservative title similarity', () => {
  const issue = makeIssue({ number: 5, title: '美食轮盘扇区文字支持自适应缩放' })
  const urlItem = makeItem({
    number: 10,
    title: '无关标题但带精确链接',
    links: [
      {
        kind: 'url',
        ref: 'https://github.com/LMLXN/sakura-os/issues/5/',
        latest: null,
        title: null,
        state: null,
        startedAt: null,
        settledAt: null,
        reportSubject: null,
        reportBody: null,
        reason: null,
        pr: null
      }
    ]
  })
  const numItem = makeItem({ number: 11, title: '处理 #5 的文字缩放', updatedAt: 9999 })

  const hit1 = matchIssueToOrca(issue, 'LMLXN/sakura-os', [numItem, urlItem], [])
  assert.ok(hit1)
  assert.equal(hit1.reason, 'url')
  assert.equal(hit1.item?.number, 10)

  const hit2 = matchIssueToOrca(issue, 'LMLXN/sakura-os', [numItem], [])
  assert.ok(hit2)
  assert.equal(hit2.reason, 'issue-number')
  assert.equal(hit2.item?.number, 11)
})

test('does not confuse #1 with #10 or false-match boilerplate SakuraOS titles', () => {
  const issue1 = makeIssue({ number: 1, title: '优化 SakuraOS 页面功能' })
  const item10 = makeItem({ number: 20, title: '处理 #10 并优化 SakuraOS 首页页面功能' })
  const work10 = makeWork({ title: '同步更新 SakuraOS 项目规则与页面' })

  const hit = matchIssueToOrca(issue1, 'LMLXN/sakura-os', [item10], [work10])
  assert.equal(hit, null)

  // Genuine distinctive phrase match should succeed conservatively
  const distinctiveIssue = makeIssue({ number: 2, title: '拍立得剪贴手账胶带居中错位修复' })
  const distinctiveItem = makeItem({ number: 21, title: '修复拍立得剪贴手账胶带居中错位问题' })
  const hit2 = matchIssueToOrca(distinctiveIssue, 'LMLXN/sakura-os', [distinctiveItem], [])
  assert.ok(hit2)
  assert.equal(hit2.reason, 'title-similarity')
})

test('disables loose #number and title matching when browsing another repository', () => {
  const otherIssue = makeIssue({
    number: 1,
    title: '拍立得剪贴手账胶带居中错位修复',
    url: 'https://github.com/LMLXN/orca-issues-board/issues/1'
  })
  const sakuraItem = makeItem({
    number: 10,
    title: '修复 #1 拍立得剪贴手账胶带居中错位问题',
    links: [
      {
        kind: 'url',
        ref: 'https://github.com/LMLXN/sakura-os/issues/1',
        latest: null,
        title: null,
        state: null,
        startedAt: null,
        settledAt: null,
        reportSubject: null,
        reportBody: null,
        reason: null,
        pr: null
      }
    ]
  })

  // Loose match disabled for non-auto repo -> must NOT match SakuraOS's #1 item
  const noCrossHit = matchIssueToOrca(otherIssue, 'LMLXN/orca-issues-board', [sakuraItem], [], false)
  assert.equal(noCrossHit, null)

  // Exact URL match for the other repo still works even when allowLooseMatch is false
  const exactOtherItem = makeItem({
    number: 11,
    title: '其他仓库精确链接任务',
    links: [
      {
        kind: 'url',
        ref: 'https://github.com/LMLXN/orca-issues-board/issues/1',
        latest: null,
        title: null,
        state: null,
        startedAt: null,
        settledAt: null,
        reportSubject: null,
        reportBody: null,
        reason: null,
        pr: null
      }
    ]
  })
  const exactHit = matchIssueToOrca(otherIssue, 'LMLXN/orca-issues-board', [sakuraItem, exactOtherItem], [], false)
  assert.ok(exactHit)
  assert.equal(exactHit.reason, 'url')
  assert.equal(exactHit.item?.number, 11)
})

test('computes all five fused statuses accurately', () => {
  const openIssue = makeIssue({ number: 1, state: 'OPEN' })
  const closedIssue = makeIssue({ number: 2, state: 'CLOSED' })

  // open
  assert.equal(computeFusedStatus(openIssue, null), 'open')

  // working
  const workingMatch = {
    reason: 'url' as const,
    item: makeItem({ status: 'in_progress' }),
    work: makeWork({ state: 'working' }),
    dispatchId: 'ctx_work_1',
    dispatchLink: null
  }
  assert.equal(computeFusedStatus(openIssue, workingMatch), 'working')

  // needs-you
  const needsMatch = {
    reason: 'url' as const,
    item: makeItem({ status: 'needs_you', question: { text: '选哪个方案？', options: ['A', 'B'] } }),
    work: makeWork({ state: 'completed' }),
    dispatchId: 'ctx_work_1',
    dispatchLink: null
  }
  assert.equal(computeFusedStatus(openIssue, needsMatch), 'needs-you')

  // waiting
  const waitingMatch = {
    reason: 'url' as const,
    item: makeItem({ status: 'waiting', waitNote: '等待 GitHub Actions 构建' }),
    work: null,
    dispatchId: null,
    dispatchLink: null
  }
  assert.equal(computeFusedStatus(openIssue, waitingMatch), 'waiting')

  // resolved (by GitHub CLOSED or Item Done)
  assert.equal(computeFusedStatus(closedIssue, null), 'resolved')
  const doneMatch = {
    reason: 'url' as const,
    item: makeItem({ status: 'done' }),
    work: makeWork({ state: 'completed' }),
    dispatchId: 'ctx_work_1',
    dispatchLink: null
  }
  assert.equal(computeFusedStatus(openIssue, doneMatch), 'resolved')
})

test('sorts fused issues by priority and builds accurate status bar patches', () => {
  const issues = [
    makeIssue({ number: 1, state: 'CLOSED', title: '已关闭问题' }),
    makeIssue({ number: 2, state: 'OPEN', title: '待办问题' }),
    makeIssue({ number: 3, state: 'OPEN', title: '正在修改的问题 #3' }),
    makeIssue({ number: 4, state: 'OPEN', title: '等你确认的问题 #4' })
  ]
  const items = [
    makeItem({ number: 30, title: '处理 #3', status: 'in_progress' }),
    makeItem({ number: 40, title: '确认 #4', status: 'needs_you', question: { text: '确认？', options: [] } })
  ]
  const works = [makeWork({ title: '正在处理 #3', state: 'working', dispatchId: 'ctx_w3' })]

  const fused = buildFusedIssues(issues, 'LMLXN/sakura-os', items, works)
  assert.deepEqual(
    fused.map((f) => f.fusedStatus),
    ['needs-you', 'working', 'open', 'resolved']
  )

  const counts = computeBoardCounts(fused)
  assert.equal(counts.total, 4)
  assert.equal(counts.needsYou, 1)
  assert.equal(counts.working, 1)
  assert.equal(counts.open, 1)
  assert.equal(counts.resolved, 1)

  const patchNeeds = buildStatusBarPatch('LMLXN/sakura-os', counts, null, false)
  assert.equal(patchNeeds.text, '议题 1 待确认')
  assert.equal(patchNeeds.tone, 'warning')

  const patchOpen = buildStatusBarPatch(
    'LMLXN/sakura-os',
    { total: 2, open: 1, working: 0, needsYou: 0, waiting: 0, resolved: 1 },
    null,
    false
  )
  assert.equal(patchOpen.text, '议题 1 待办')
  assert.equal(patchOpen.tone, 'accent')

  const patchZero = buildStatusBarPatch(
    'LMLXN/sakura-os',
    { total: 0, open: 0, working: 0, needsYou: 0, waiting: 0, resolved: 0 },
    null,
    false
  )
  assert.equal(patchZero.text, '议题 0')
  assert.equal(patchZero.tone, 'neutral')

  const patchErr = buildStatusBarPatch('LMLXN/sakura-os', counts, '未登录 gh', false)
  assert.equal(patchErr.tone, 'danger')
})
