import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import * as workerModule from '../src/worker'
import type {
  BoardSnapshot,
  CloseIssueResult,
  FocusWorkResult,
  IssueDetailPayload,
  IssueImageResult,
  RepoListResult,
  TriggerSweepResult
} from '../src/types'

const AUTOMATION_ID = '29802d6e-81b6-4ac9-a565-890837bdcb1a'

const GH_LIST_JSON = JSON.stringify([
  {
    number: 7,
    title: '暗夜模式相册说明文字偏暗',
    body: '希望提亮暗夜模式照片底部备注。',
    state: 'OPEN',
    stateReason: null,
    author: { login: 'LMLXN' },
    labels: [{ name: 'ui', color: 'a855f7', description: '界面' }],
    createdAt: '2026-12-05T01:00:00Z',
    updatedAt: '2026-12-05T01:15:00Z',
    closedAt: null,
    url: 'https://github.com/LMLXN/sakura-os/issues/7',
    comments: []
  }
])

const ITEM_LIST_JSON = JSON.stringify({
  ok: true,
  result: {
    botName: '情侣空间构建',
    items: [
      {
        uid: 'da048389-cb9b-4034-8452-8e0ac232a672',
        number: 12,
        title: '修复暗夜相册说明文字',
        status: 'in_progress',
        links: [
          { kind: 'url', ref: 'https://github.com/LMLXN/sakura-os/issues/7' },
          {
            kind: 'dispatch',
            ref: 'ctx_live_7777',
            state: 'working',
            title: '修复暗夜相册说明文字 #7',
            startedAt: 1796403200000
          }
        ],
        createdAt: 1796403100000,
        updatedAt: 1796403250000
      }
    ]
  }
})

const ITEM_SHOW_JSON = JSON.stringify({
  ok: true,
  result: {
    item: JSON.parse(ITEM_LIST_JSON).result.items[0],
    events: [
      {
        id: 'e1',
        kind: 'made',
        at: 1796403100000,
        actor: { kind: 'bot' },
        data: { title: '修复暗夜相册说明文字' }
      }
    ]
  }
})

const WORK_LIST_JSON = JSON.stringify({
  ok: true,
  result: {
    items: [
      {
        id: 'w-7',
        title: '修复暗夜相册说明文字 #7',
        agent: 'antigravity',
        state: 'working',
        dispatchId: 'ctx_live_7777',
        workspace: 'main',
        pr: null,
        startedAt: 1796403200000
      }
    ]
  }
})

const WORKER_SHOW_LIVE_JSON = JSON.stringify({
  ok: true,
  result: {
    dispatchId: 'ctx_live_7777',
    taskId: 'task_7',
    state: 'ready',
    stage: 'input_accepted',
    liveness: 'live',
    activity: 'working',
    terminal: 'structworker_live_term',
    terminalState: 'active',
    workspace: 'ws-main'
  }
})

const WORKER_READ_JSON = JSON.stringify({
  ok: true,
  result: {
    dispatchId: 'ctx_live_7777',
    source: 'transcript',
    provider: 'antigravity',
    transcript: {
      limited: false,
      nextCursor: null,
      messages: [
        {
          id: 'legacy:antigravity:11111111-2222-3333-4444-555555555555:item%3Ap%3A1',
          timestamp: 1796403210000,
          role: 'assistant',
          blocks: [
            {
              type: 'tool-call',
              name: 'Diff',
              input: { path: '/D:/Programs/情侣网站/src/client/index.css' },
              callId: 'c1'
            },
            {
              type: 'tool-result',
              output: '+ .caption { opacity: 0.9; }',
              callId: 'c1',
              isError: false
            }
          ]
        }
      ]
    }
  }
})

const AUTOMATIONS_JSON = JSON.stringify({
  ok: true,
  result: {
    automations: [
      {
        id: AUTOMATION_ID,
        name: '每15分钟巡检并处理SakuraOS议题',
        prompt: '巡检 LMLXN/sakura-os',
        agentId: 'antigravity',
        enabled: true,
        nextRunAt: 1796403600000
      }
    ]
  }
})

afterEach(() => {
  workerModule.__setDepsForTests()
})

test('worker fetches fused board, detail, triggers automation, closes issue, and runs with zero refusals', async () => {
  const executed: Array<{ cmd: string; args: readonly string[] }> = []
  let closed = false

  workerModule.__setDepsForTests({
    now: () => 1796403300000,
    execFile: async (cmd, args) => {
      executed.push({ cmd, args })
      if (cmd === 'gh' && args[0] === 'issue' && args[1] === 'list') {
        const list = JSON.parse(GH_LIST_JSON)
        if (closed) list[0].state = 'CLOSED'
        return { stdout: JSON.stringify(list), stderr: '' }
      }
      if (cmd === 'gh' && args[0] === 'issue' && args[1] === 'view') {
        const item = JSON.parse(GH_LIST_JSON)[0]
        if (closed) item.state = 'CLOSED'
        return { stdout: JSON.stringify(item), stderr: '' }
      }
      if (cmd === 'gh' && args[0] === 'issue' && args[1] === 'close') {
        closed = true
        return { stdout: 'Closed issue #7', stderr: '' }
      }
      if (cmd === 'orca' && args[0] === 'bot' && args[1] === 'item' && args[2] === 'list') {
        return { stdout: ITEM_LIST_JSON, stderr: '' }
      }
      if (cmd === 'orca' && args[0] === 'bot' && args[1] === 'item' && args[2] === 'show') {
        return { stdout: ITEM_SHOW_JSON, stderr: '' }
      }
      if (cmd === 'orca' && args[0] === 'bot' && args[1] === 'work' && args[2] === 'list') {
        return { stdout: WORK_LIST_JSON, stderr: '' }
      }
      if (cmd === 'orca' && args[0] === 'orchestration' && args[1] === 'worker-show') {
        return { stdout: WORKER_SHOW_LIVE_JSON, stderr: '' }
      }
      if (cmd === 'orca' && args[0] === 'orchestration' && args[1] === 'worker-read') {
        return { stdout: WORKER_READ_JSON, stderr: '' }
      }
      if (cmd === 'orca' && args[0] === 'automations' && args[1] === 'list') {
        return { stdout: AUTOMATIONS_JSON, stderr: '' }
      }
      if (cmd === 'orca' && args[0] === 'automations' && args[1] === 'run') {
        return { stdout: '{"ok":true}', stderr: '' }
      }
      return { stdout: '{}', stderr: '' }
    }
  })

  const host = mockHost({
    capabilities: [
      'storage:own',
      'settings:own',
      'workspace:read',
      'workspace:write',
      'agent:read',
      'agent:launch',
      'history:read'
    ],
    results: {
      'statusBar.update': { ok: true },
      'workspace.list': {
        workspaces: [
          {
            id: 'ws-main',
            kind: 'folder',
            name: '情侣网站',
            path: 'D:/Programs/情侣网站',
            branch: 'main',
            hostId: 'local'
          }
        ],
        truncated: false
      },
      'agents.list': { agents: [] },
      'terminal.focus': { focused: true },
      'agent.resume': { terminalId: 'term-resumed', started: true },
      'workspace.open': { opened: true },
      'agent.listSessions': { sessions: [], truncated: false }
    }
  })

  const worker = await mountWorker(workerModule, { host })

  const snap = (await worker.request('issues.list', { forceRefresh: true })) as BoardSnapshot
  assert.equal(snap.issues.length, 1)
  assert.equal(snap.issues[0].fusedStatus, 'working')
  assert.equal(snap.counts.working, 1)
  assert.equal(snap.automationId, AUTOMATION_ID)

  // Detail includes parsed process timeline, modified files, focus target
  const detail = (await worker.request('issues.getDetail', { number: 7 })) as IssueDetailPayload
  assert.equal(detail.issue.number, 7)
  assert.equal(detail.fusedStatus, 'working')
  assert.equal(detail.process?.modifiedFiles.length, 1)
  assert.equal(detail.focus.canFocusTerminal, true)
  assert.equal(detail.focus.sessionId, '11111111-2222-3333-4444-555555555555')

  // Focus live terminal
  const focusLive = (await worker.request('issues.focusWork', {
    dispatchId: 'ctx_live_7777',
    terminalId: 'structworker_live_term',
    workspaceId: 'ws-main',
    sessionId: '11111111-2222-3333-4444-555555555555'
  })) as FocusWorkResult
  assert.equal(focusLive.ok, true)
  assert.equal(focusLive.action, 'focused-terminal')
  assert.equal(host.callsOf('terminal.focus').length, 1)

  // Resume session when no live terminal is passed
  const focusResume = (await worker.request('issues.focusWork', {
    workspaceId: 'ws-main',
    sessionId: '11111111-2222-3333-4444-555555555555',
    agent: 'antigravity'
  })) as FocusWorkResult
  assert.equal(focusResume.ok, true)
  assert.equal(focusResume.action, 'resumed-session')
  assert.equal(host.callsOf('agent.resume').length, 1)

  // Open workspace directly when only workspaceId exists
  const focusWs = (await worker.request('issues.focusWork', { workspaceId: 'ws-main' })) as FocusWorkResult
  assert.equal(focusWs.ok, true)
  assert.equal(focusWs.action, 'opened-workspace')
  assert.equal(host.callsOf('workspace.open').length, 1)

  // Trigger automation
  const sweep = (await worker.request('issues.triggerNow', { number: 7 })) as TriggerSweepResult
  assert.equal(sweep.ok, true)
  assert.equal(sweep.automationId, AUTOMATION_ID)
  assert.ok(executed.some((e) => e.cmd === 'orca' && e.args[0] === 'automations' && e.args[1] === 'run'))

  // Reject unconfirmed close, accept confirmed close
  const denied = (await worker.request('issues.closeIssue', { number: 7, confirmed: false })) as CloseIssueResult
  assert.equal(denied.ok, false)

  const closedRes = (await worker.request('issues.closeIssue', {
    number: 7,
    comment: '已修复验收',
    confirmed: true
  })) as CloseIssueResult
  assert.equal(closedRes.ok, true)
  assert.ok(
    executed.some(
      (e) => e.cmd === 'gh' && e.args[1] === 'close' && e.args.includes('--comment') && e.args.includes('已修复验收')
    )
  )

  // Demo mode stays strictly isolated from real CLI calls
  const beforeDemoCount = executed.length
  const demoSnap = (await worker.request('issues.list', { demo: true })) as BoardSnapshot
  assert.equal(demoSnap.isDemo, true)
  assert.ok(demoSnap.issues.length >= 3)
  const demoDetail = (await worker.request('issues.getDetail', { number: 101, demo: true })) as IssueDetailPayload
  assert.equal(demoDetail.isDemo, true)
  assert.equal(executed.length, beforeDemoCount)

  // Commands & events
  const cmdRefresh = await worker.command('sakuraIssues.refresh')
  assert.match(String(cmdRefresh), /已刷新 LMLXN\/sakura-os/)
  const cmdSweep = await worker.command('sakuraIssues.triggerSweep')
  assert.match(String(cmdSweep), /已触发/)

  await worker.emit('agent.status.changed', {
    workspaceId: 'ws-main',
    paneKey: 'tab-1:pane-1',
    state: 'done',
    receivedAt: 1796403305000
  })

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('worker resolves private GitHub issue images via body_html signed URL, caches dataUrl, and rejects unsafe targets', async () => {
  const assetUuid = '19e2aa48-03a5-4b56-9198-b81a7a0e5270'
  const rawAttachmentUrl = `https://github.com/user-attachments/assets/${assetUuid}`
  const signedUrl = `https://private-user-images.githubusercontent.com/364892113/729941115-${assetUuid}.png?jwt=signed_tok`
  let ghApiCalls = 0
  let fetchCalls = 0
  const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

  workerModule.__setDepsForTests({
    now: () => 1796403300000,
    execFile: async (cmd, args) => {
      if (cmd === 'gh' && args[0] === 'api' && args[1] === 'repos/LMLXN/sakura-os/issues/7') {
        ghApiCalls += 1
        return {
          stdout: JSON.stringify({
            body_html: `<p><img src="${signedUrl}" alt="shot.png"></p>`
          }),
          stderr: ''
        }
      }
      if (cmd === 'gh' && args[0] === 'issue' && args[1] === 'list') {
        return { stdout: GH_LIST_JSON, stderr: '' }
      }
      return { stdout: '{}', stderr: '' }
    },
    fetchImage: async (url) => {
      fetchCalls += 1
      if (url === signedUrl) {
        return { status: 200, contentType: 'image/png', bytes: fakePng }
      }
      if (url === 'https://example.com/vector.svg') {
        return { status: 200, contentType: 'image/svg+xml', bytes: new Uint8Array([60, 115, 118, 103]) }
      }
      return { status: 404, contentType: 'text/plain', bytes: new Uint8Array() }
    }
  })

  const host = mockHost({
    capabilities: ['storage:own', 'settings:own', 'workspace:read', 'agent:read'],
    results: {
      'statusBar.update': { ok: true },
      'workspace.list': { workspaces: [], truncated: false },
      'agents.list': { agents: [] }
    }
  })

  const worker = await mountWorker(workerModule, { host })

  const img1 = (await worker.request('issues.getImage', { number: 7, url: rawAttachmentUrl })) as IssueImageResult
  assert.equal(img1.ok, true)
  assert.equal(img1.contentType, 'image/png')
  assert.ok(img1.dataUrl?.startsWith('data:image/png;base64,'))
  assert.equal(ghApiCalls, 1)
  assert.equal(fetchCalls, 1)

  // Second request hits in-memory cache without re-fetching
  const img2 = (await worker.request('issues.getImage', { number: 7, url: rawAttachmentUrl })) as IssueImageResult
  assert.equal(img2.ok, true)
  assert.equal(img2.dataUrl, img1.dataUrl)
  assert.equal(ghApiCalls, 1)
  assert.equal(fetchCalls, 1)

  // Reject unsafe local URL and SVG MIME
  const blockedLocal = (await worker.request('issues.getImage', {
    number: 7,
    url: 'https://127.0.0.1/private.png'
  })) as IssueImageResult
  assert.equal(blockedLocal.ok, false)

  const blockedSvg = (await worker.request('issues.getImage', {
    number: 7,
    url: 'https://example.com/vector.svg'
  })) as IssueImageResult
  assert.equal(blockedSvg.ok, false)

  // Large image (> 512 KiB base64) streams in safe < 1 MiB chunks from cache without extra fetches
  const largeBytes = new Uint8Array(600 * 1024)
  largeBytes.fill(0xab)
  workerModule.__setDepsForTests({
    now: () => 1796403300000,
    execFile: async () => ({ stdout: '{}', stderr: '' }),
    fetchImage: async () => ({ status: 200, contentType: 'image/jpeg', bytes: largeBytes })
  })
  const worker2 = await mountWorker(workerModule, { host })
  const c0 = (await worker2.request('issues.getImage', {
    number: 8,
    url: 'https://example.com/big-photo.jpg',
    chunkIndex: 0
  })) as IssueImageResult
  assert.equal(c0.ok, true)
  assert.equal(c0.dataUrl, null)
  assert.equal(c0.totalChunks, 2)
  assert.equal(c0.chunkIndex, 0)
  assert.ok(c0.chunk && c0.chunk.length <= 512 * 1024)

  const c1 = (await worker2.request('issues.getImage', {
    number: 8,
    url: 'https://example.com/big-photo.jpg',
    chunkIndex: 1
  })) as IssueImageResult
  assert.equal(c1.ok, true)
  assert.equal(c1.chunkIndex, 1)
  assert.ok(c1.chunk && c1.chunk.length > 0)
  assert.equal(`${c0.chunk}${c1.chunk}`, Buffer.from(largeBytes).toString('base64'))

  assert.deepEqual(worker.refusals, [])
  await worker2.deactivate()
  await worker.deactivate()
})

test('worker lists GitHub repos, switches viewed repo without cross-repo false match, and keeps auto-sweep on SakuraOS', async () => {
  const otherRepoIssues = JSON.stringify([
    {
      number: 7,
      title: '插件自身议题 #7',
      body: '插件支持快速切仓库',
      state: 'OPEN',
      stateReason: null,
      author: { login: 'LMLXN' },
      labels: [],
      createdAt: '2026-12-05T05:00:00Z',
      updatedAt: '2026-12-05T06:00:00Z',
      closedAt: null,
      url: 'https://github.com/LMLXN/orca-issues-board/issues/7',
      comments: []
    }
  ])

  workerModule.__setDepsForTests({
    now: () => 1796403300000,
    execFile: async (cmd, args) => {
      if (cmd === 'gh' && args[0] === 'repo' && args[1] === 'list') {
        return {
          stdout: JSON.stringify([
            {
              nameWithOwner: 'LMLXN/orca-issues-board',
              description: 'Orca 议题看板插件',
              isPrivate: true,
              pushedAt: '2026-12-05T06:00:00Z'
            },
            {
              nameWithOwner: 'LMLXN/sakura-os',
              description: 'SakuraOS',
              isPrivate: true,
              pushedAt: '2026-12-05T02:00:00Z'
            }
          ]),
          stderr: ''
        }
      }
      if (cmd === 'gh' && args[0] === 'issue' && args[1] === 'list') {
        const repoIdx = args.indexOf('-R')
        const targetRepo = repoIdx >= 0 ? args[repoIdx + 1] : ''
        if (targetRepo === 'LMLXN/orca-issues-board') {
          return { stdout: otherRepoIssues, stderr: '' }
        }
        return { stdout: GH_LIST_JSON, stderr: '' }
      }
      if (cmd === 'orca' && args[0] === 'bot' && args[1] === 'item' && args[2] === 'list') {
        return { stdout: ITEM_LIST_JSON, stderr: '' }
      }
      if (cmd === 'orca' && args[0] === 'bot' && args[1] === 'work' && args[2] === 'list') {
        return { stdout: WORK_LIST_JSON, stderr: '' }
      }
      if (cmd === 'orca' && args[0] === 'automations' && args[1] === 'list') {
        return { stdout: AUTOMATIONS_JSON, stderr: '' }
      }
      if (cmd === 'orca' && args[0] === 'automations' && args[1] === 'run') {
        return { stdout: '{"ok":true}', stderr: '' }
      }
      return { stdout: '{}', stderr: '' }
    }
  })

  const host = mockHost({
    capabilities: ['storage:own', 'settings:own', 'workspace:read', 'agent:read'],
    results: {
      'statusBar.update': { ok: true },
      'workspace.list': { workspaces: [], truncated: false },
      'agents.list': { agents: [] }
    }
  })

  const worker = await mountWorker(workerModule, { host })

  const repoList = (await worker.request('issues.listRepos', { forceRefresh: true })) as RepoListResult
  assert.equal(repoList.autoRepo, 'LMLXN/sakura-os')
  assert.equal(repoList.activeRepo, 'LMLXN/sakura-os')
  assert.equal(repoList.repos[0].nameWithOwner, 'LMLXN/sakura-os')
  assert.equal(repoList.repos[0].isAutoManaged, true)
  assert.equal(repoList.repos[1].nameWithOwner, 'LMLXN/orca-issues-board')
  assert.equal(repoList.repos[1].isAutoManaged, false)

  // Switch to another repo: should NOT match SakuraOS's #7 item, and autoRepo stays LMLXN/sakura-os
  const switched = (await worker.request('issues.selectRepo', { repo: 'LMLXN/orca-issues-board' })) as BoardSnapshot
  assert.equal(switched.repo, 'LMLXN/orca-issues-board')
  assert.equal(switched.autoRepo, 'LMLXN/sakura-os')
  assert.equal(switched.isAutoManagedRepo, false)
  assert.equal(switched.issues.length, 1)
  assert.equal(switched.issues[0].linked, null)
  assert.equal(switched.issues[0].fusedStatus, 'open')

  // Triggering sweep still targets SakuraOS automation
  const sweep = (await worker.request('issues.triggerNow', {})) as TriggerSweepResult
  assert.equal(sweep.ok, true)
  assert.equal(sweep.automationId, AUTOMATION_ID)
  assert.match(sweep.message, /LMLXN\/sakura-os/)

  // Switch back to SakuraOS
  const back = (await worker.request('issues.selectRepo', { repo: 'LMLXN/sakura-os' })) as BoardSnapshot
  assert.equal(back.repo, 'LMLXN/sakura-os')
  assert.equal(back.isAutoManagedRepo, true)
  assert.equal(back.issues[0].fusedStatus, 'working')

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
