import { assert, test } from 'orca/testing'
import {
  buildCleanEnv,
  extractExecErrorMessage,
  isGitHubAttachmentUrl,
  isSafeGitHubUrl,
  isSafeImageUrl,
  isValidAutomationId,
  isValidDispatchId,
  isValidIssueNumber,
  isValidItemRef,
  isValidRepo,
  resolveCommandPath,
  sanitizeRepo
} from '../src/cli'
import {
  buildParsedWorkerProcess,
  detectVerificationLabels,
  extractHtmlImageUrls,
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
  parseWorkerShowJson
} from '../src/parsers'

const SAMPLE_GH_ISSUES = JSON.stringify([
  {
    number: 12,
    title: '夜览模式相册说明文字偏暗',
    body: '希望暗夜模式把照片底部备注调亮一点。',
    state: 'OPEN',
    stateReason: null,
    author: { login: 'LMLXN' },
    labels: [{ name: 'ui', color: 'a855f7', description: '界面样式' }],
    createdAt: '2026-12-05T01:00:00Z',
    updatedAt: '2026-12-05T01:20:00Z',
    closedAt: null,
    url: 'https://github.com/LMLXN/sakura-os/issues/12',
    comments: [
      {
        id: 'IC_1',
        author: { login: 'LMLXN' },
        body: '灯箱里的文字也顺便提亮一下',
        createdAt: '2026-12-05T01:10:00Z',
        updatedAt: '2026-12-05T01:10:00Z',
        url: 'https://github.com/LMLXN/sakura-os/issues/12#issuecomment-1'
      }
    ]
  }
])

const SAMPLE_ORCA_ITEMS_JSON = JSON.stringify({
  ok: true,
  result: {
    botName: '情侣空间构建',
    items: [
      {
        uid: 'da048389-cb9b-4034-8452-8e0ac232a672',
        number: 9,
        title: '修复相册暗夜说明文字（#12）',
        description: null,
        doneMeans: '完成修复并通过双端预览',
        status: 'in_progress',
        chat: { id: 'cf25f290-5fef-494f-93f9-415742e79335', title: '⏳ 处理议题 #12' },
        question: null,
        closeNote: null,
        wait: null,
        links: [
          { kind: 'url', ref: 'https://github.com/LMLXN/sakura-os/issues/12' },
          {
            kind: 'dispatch',
            ref: 'ctx_8eb4b0710293',
            latest: null,
            title: '修复夜览相册说明文字',
            state: 'completed',
            startedAt: 1796397334000,
            settledAt: 1796398832672,
            report: {
              subject: '已完成相册暗夜说明文字提亮并通过双端验证',
              body: '已修改 GalleryApp.tsx 与 index.css，typecheck 和 build 全部通过。'
            }
          }
        ],
        createdAt: 1796403165537,
        updatedAt: 1796403237887,
        closedAt: null
      }
    ],
    nextCursor: '1796402726937:7'
  }
})

const SAMPLE_WORKER_READ_PAGE = JSON.stringify({
  ok: true,
  result: {
    dispatchId: 'ctx_8eb4b0710293',
    source: 'transcript',
    provider: 'antigravity',
    warnings: ['Oversized tool input was clipped.'],
    transcript: {
      limited: false,
      nextCursor: null,
      messages: [
        {
          id: 'legacy:antigravity:06d7ff8e-a57f-4ff4-9963-e760e342b529:item%3Ap%3A1',
          timestamp: 1796397350000,
          role: 'assistant',
          blocks: [
            {
              type: 'tool-call',
              name: 'update_steps',
              input: {
                steps: [
                  { title: '阅读相册组件代码', status: 'done' },
                  { title: '修改暗夜说明颜色', status: 'done' },
                  { title: '运行构建验证', status: 'in_progress' }
                ]
              },
              state: 'completed',
              callId: 'c1'
            }
          ]
        },
        {
          id: 'legacy:antigravity:06d7ff8e-a57f-4ff4-9963-e760e342b529:item%3Ap%3A2',
          timestamp: 1796397355000,
          role: 'assistant',
          blocks: [
            {
              type: 'tool-call',
              name: 'read_file',
              input: { Path: 'D:/Programs/情侣网站/src/client/components/apps/GalleryApp.tsx' },
              state: 'completed',
              callId: 'c2'
            },
            {
              type: 'tool-call',
              name: 'read_file',
              input: { Path: 'D:/Programs/情侣网站/src/client/index.css' },
              state: 'completed',
              callId: 'c3'
            }
          ]
        },
        {
          id: 'legacy:antigravity:06d7ff8e-a57f-4ff4-9963-e760e342b529:item%3Ap%3A3',
          timestamp: 1796397365000,
          role: 'assistant',
          blocks: [
            {
              type: 'tool-call',
              name: 'edit_file',
              input: { Edits: [{ Replacement: 'text-pink-100/85' }] },
              state: 'completed',
              callId: 'c4'
            },
            {
              type: 'tool-call',
              name: 'Diff',
              input: { path: '/D:/Programs/情侣网站/src/client/components/apps/GalleryApp.tsx' },
              callId: 'c5'
            },
            {
              type: 'tool-result',
              output: '--- GalleryApp.tsx\n+++ GalleryApp.tsx\n- old\n+ new',
              callId: 'c5',
              isError: false
            }
          ]
        },
        {
          id: 'legacy:antigravity:06d7ff8e-a57f-4ff4-9963-e760e342b529:item%3Ap%3A4',
          timestamp: 1796397380000,
          role: 'assistant',
          blocks: [
            {
              type: 'tool-call',
              name: 'execute',
              input: { command: 'npm run typecheck; npm run build' },
              state: 'completed',
              callId: 'c6'
            },
            {
              type: 'tool-result',
              output: 'TypeScript: No errors found\nvite build completed',
              callId: 'c6',
              isError: false
            }
          ]
        },
        {
          id: 'legacy:antigravity:06d7ff8e-a57f-4ff4-9963-e760e342b529:item%3Ap%3A5',
          timestamp: 1796397400000,
          role: 'assistant',
          blocks: [{ type: 'text', text: '已完成暗夜说明文字提亮并验证通过。' }]
        }
      ]
    }
  }
})

test('validates safe repos, GitHub URLs, IDs and rejects injection patterns', () => {
  assert.equal(isValidRepo('LMLXN/sakura-os'), true)
  assert.equal(isValidRepo('--repo=evil/repo'), false)
  assert.equal(isValidRepo('owner/repo; rm -rf /'), false)
  assert.equal(sanitizeRepo('bad repo', 'LMLXN/sakura-os'), 'LMLXN/sakura-os')

  assert.equal(isSafeGitHubUrl('https://github.com/LMLXN/sakura-os/issues/12'), true)
  assert.equal(isSafeGitHubUrl('https://github.com/LMLXN/sakura-os/issues/new'), true)
  assert.equal(isSafeGitHubUrl('javascript:alert(1)'), false)
  assert.equal(isSafeGitHubUrl('https://evil.com/LMLXN/sakura-os/issues/12'), false)

  assert.equal(isValidDispatchId('ctx_8eb4b0710293'), true)
  assert.equal(isValidDispatchId('--bad'), false)
  assert.equal(isValidAutomationId('29802d6e-81b6-4ac9-a565-890837bdcb1a'), true)
  assert.equal(isValidAutomationId('not-a-uuid'), false)
  assert.equal(isValidIssueNumber(12), true)
  assert.equal(isValidIssueNumber(0), false)
  assert.equal(isValidItemRef('da048389-cb9b-4034-8452-8e0ac232a672'), true)
  assert.equal(isValidItemRef('9'), true)
  assert.equal(isValidItemRef('../etc'), false)
})

test('parses gh issue list and single issue detail JSON accurately', () => {
  const issues = parseGhIssuesJson(SAMPLE_GH_ISSUES)
  assert.equal(issues.length, 1)
  assert.equal(issues[0].number, 12)
  assert.equal(issues[0].author, 'LMLXN')
  assert.equal(issues[0].labels[0].name, 'ui')
  assert.equal(issues[0].commentsCount, 1)
  assert.equal(issues[0].comments[0].body, '灯箱里的文字也顺便提亮一下')

  const single = parseGhIssueDetailJson(JSON.stringify(JSON.parse(SAMPLE_GH_ISSUES)[0]))
  assert.ok(single)
  assert.equal(single.number, 12)
})

test('parses real Orca 1.4.289 bot item list JSON, text fallback, and item show', () => {
  const res = parseBotItemsJson(SAMPLE_ORCA_ITEMS_JSON)
  assert.equal(res.items.length, 1)
  assert.equal(res.nextCursor, '1796402726937:7')
  assert.equal(res.items[0].links.length, 2)
  assert.equal(res.items[0].links[1].reportSubject, '已完成相册暗夜说明文字提亮并通过双端验证')

  const textItems = parseBotItemsText(
    '9  In progress  修复相册问题 · 1 worker  ⏳ 任务  1m\n3  Done  恋爱时钟优化  ✓ 完成  1h'
  )
  assert.equal(textItems.length, 2)
  assert.equal(textItems[0].number, 9)
  assert.equal(textItems[0].status, 'in_progress')
  assert.equal(textItems[1].status, 'done')

  const shown = parseBotItemShowJson(
    JSON.stringify({
      ok: true,
      result: {
        item: JSON.parse(SAMPLE_ORCA_ITEMS_JSON).result.items[0],
        events: [
          { id: 'e1', kind: 'made', at: 1796403165537, actor: { kind: 'bot' }, data: { title: '测试' } },
          { id: 'e2', kind: 'status', at: 1796403200000, actor: { kind: 'bot' }, data: { from: 'in_progress', to: 'done' } }
        ]
      }
    })
  )
  assert.ok(shown)
  assert.equal(shown.events.length, 2)
  assert.match(shown.events[1].summary, /处理中 → 已完成/)
})

test('parses real Orca 1.4.289 work list JSON, text fallback, worker-show, and automations', () => {
  const works = parseBotWorkListJson(
    JSON.stringify({
      ok: true,
      result: {
        items: [
          {
            id: '054cbabc-aa1e-4c1b-a53d-ac71e728c191',
            title: '修复夜览相册说明文字 #12',
            agent: 'antigravity',
            state: 'working',
            dispatchId: 'ctx_ca5a6554aa0e',
            workspace: 'main',
            pr: null,
            startedAt: 1796403237000,
            source: { source: 'app', title: 'Home · ⏳ 巡检' }
          }
        ]
      }
    })
  )
  assert.equal(works.length, 1)
  assert.equal(works[0].dispatchId, 'ctx_ca5a6554aa0e')
  assert.equal(works[0].state, 'working')

  const textWorks = parseBotWorkListText(
    '3d12c910-9922-4df5-b602-1c2aa9be669c 修复问题 (antigravity) · finished · main · 2h · dispatch:ctx_8eb4b0710293'
  )
  assert.equal(textWorks.length, 1)
  assert.equal(textWorks[0].state, 'completed')

  const show = parseWorkerShowJson(
    JSON.stringify({
      ok: true,
      result: {
        dispatchId: 'ctx_747772e84c07',
        taskId: 'task_392eccc66b17',
        state: 'ready',
        stage: 'input_accepted',
        liveness: 'live',
        activity: 'working',
        terminal: 'structworker_57000915-183a-49cc-9a53-faeca01c074e',
        terminalState: 'active',
        workspace: '72a032cc-24f7-48b6-97f4-4e7d742c8d79::D:/Programs/情侣网站'
      }
    })
  )
  assert.ok(show)
  assert.equal(show.liveness, 'live')
  assert.equal(show.terminalId, 'structworker_57000915-183a-49cc-9a53-faeca01c074e')

  const autos = parseAutomationsJson(
    JSON.stringify({
      ok: true,
      result: {
        automations: [
          {
            id: '29802d6e-81b6-4ac9-a565-890837bdcb1a',
            name: '每15分钟巡检并处理SakuraOS议题',
            prompt: 'gh issue list -R LMLXN/sakura-os',
            agentId: 'antigravity',
            enabled: true,
            nextRunAt: 1796403600000
          }
        ]
      }
    })
  )
  assert.equal(autos.length, 1)
  assert.equal(autos[0].name, '每15分钟巡检并处理SakuraOS议题')
})

test('extracts structured checklist, deduplicated edits, files, verifications and sessionId from worker-read transcript', () => {
  const page = parseWorkerReadPageJson(SAMPLE_WORKER_READ_PAGE)
  assert.ok(page)
  assert.equal(page.sessionId, '06d7ff8e-a57f-4ff4-9963-e760e342b529')

  const process = buildParsedWorkerProcess([page])
  assert.equal(process.source, 'transcript')
  assert.equal(process.checklist.length, 3)
  assert.equal(process.checklist[0].status, 'done')
  assert.equal(process.modifiedFiles.length, 1)
  assert.equal(process.modifiedFiles[0].displayPath, 'src/client/components/apps/GalleryApp.tsx')
  assert.equal(process.verifications.length, 2)
  assert.deepEqual(
    process.verifications.map((v) => v.label),
    ['TypeScript 类型检查', '项目构建校验']
  )
  assert.equal(process.verifications[0].passed, true)
  assert.equal(process.verifications[1].passed, true)
  assert.equal(process.assistantSummary, '已完成暗夜说明文字提亮并验证通过。')
  // edit_file + adjacent Diff merged into 1 edit step, plus inspect batch + verify + note = 4 steps
  assert.equal(process.timeline.length, 4)
  assert.equal(process.timeline[1].kind, 'edit')
  assert.match(process.timeline[1].detail || '', /\+ new/)
})

test('supports terminal fallback when worker-read returns terminal output without transcript', () => {
  const page = parseWorkerReadPageJson(
    JSON.stringify({
      ok: true,
      result: {
        dispatchId: 'ctx_term_1',
        source: 'terminal',
        terminal: { lines: ['running tests...', 'all 8 passed'] }
      }
    })
  )
  assert.ok(page)
  const proc = buildParsedWorkerProcess([page])
  assert.equal(proc.source, 'terminal')
  assert.equal(proc.timeline.length, 1)
  assert.match(proc.timeline[0].detail || '', /all 8 passed/)
})

test('strips ELECTRON_RUN_AS_NODE in clean child env and resolves true orca CLI without hitting Electron Orca.exe', () => {
  const cleaned = buildCleanEnv({
    PATH: 'C:\\Windows\\System32',
    ELECTRON_RUN_AS_NODE: '1',
    CUSTOM_KEEP: 'ok'
  })
  assert.equal('ELECTRON_RUN_AS_NODE' in cleaned, false)
  assert.equal(cleaned.CUSTOM_KEEP, 'ok')
  assert.equal(cleaned.NO_COLOR, '1')
  assert.equal(cleaned.GH_PROMPT_DISABLED, '1')

  const electronExe = 'C:\\Users\\Demo\\AppData\\Local\\Programs\\orca\\Orca.exe'
  const realCliExe = 'C:\\Users\\Demo\\AppData\\Local\\Programs\\orca\\resources\\bin\\orca.exe'
  const realCliCmd = 'C:\\Users\\Demo\\AppData\\Local\\Programs\\orca\\resources\\bin\\orca.cmd'
  const customCli = 'D:\\Tools\\orca\\orca.exe'

  // 1. Explicit ORCA_CLI_COMMAND wins (and .cmd prefers sibling .exe)
  assert.equal(
    resolveCommandPath('orca', {
      platform: 'win32',
      execPath: electronExe,
      env: { ORCA_CLI_COMMAND: customCli },
      exists: (p) => p === customCli || p === realCliExe || p === electronExe
    }),
    customCli
  )
  assert.equal(
    resolveCommandPath('orca', {
      platform: 'win32',
      execPath: electronExe,
      env: { ORCA_CLI_COMMAND: realCliCmd },
      exists: (p) => p === realCliCmd || p === realCliExe || p === electronExe
    }),
    realCliExe
  )

  // 2. Sibling resources\bin\orca.exe beside Electron Orca.exe
  assert.equal(
    resolveCommandPath('orca', {
      platform: 'win32',
      execPath: electronExe,
      env: {},
      exists: (p) => p === realCliExe || p === electronExe
    }),
    realCliExe
  )

  // 3. LOCALAPPDATA fallback when execPath is external system node.exe
  assert.equal(
    resolveCommandPath('orca', {
      platform: 'win32',
      execPath: 'C:\\Program Files\\nodejs\\node.exe',
      env: { LOCALAPPDATA: 'C:\\Users\\Demo\\AppData\\Local' },
      exists: (p) => p === realCliExe || p === electronExe
    }),
    realCliExe
  )

  // 4. PATH scan skips Electron top-level dir and picks resources\bin
  assert.equal(
    resolveCommandPath('orca', {
      platform: 'win32',
      execPath: 'C:\\Program Files\\nodejs\\node.exe',
      env: {
        PATH: 'C:\\Users\\Demo\\AppData\\Local\\Programs\\orca;C:\\Users\\Demo\\AppData\\Local\\Programs\\orca\\resources\\bin'
      },
      exists: (p) => p === realCliExe || p === electronExe
    }),
    realCliExe
  )

  // Non-orca commands pass through unchanged
  assert.equal(resolveCommandPath('gh', { platform: 'win32', execPath: electronExe, env: {} }), 'gh')
})

test('filters Node internal stack traces into concise single-line Chinese error summaries', () => {
  const rawStack = [
    'node:internal/modules/cjs/loader:1247',
    '  throw err;',
    '  ^',
    "Error: Cannot find module 'C:\\Users\\VOS-User\\AppData\\Local\\Programs\\orca\\bot'",
    '    at Function._resolveFilename (node:internal/modules/cjs/loader:1244:15)',
    '    at Function._load (node:internal/modules/cjs/loader:1070:27)',
    'Node.js v22.14.0'
  ].join('\n')

  const msgModule = extractExecErrorMessage({ stderr: rawStack }, 'orca')
  assert.equal(msgModule.includes('\n'), false)
  assert.equal(msgModule.includes('node:internal/'), false)
  assert.match(msgModule, /路径异常/)

  const genericStack = [
    'Command failed: orca bot item list',
    'Error: Runtime daemon is starting up, please retry in a moment',
    '    at ChildProcess.exithandler (node:child_process:422:12)',
    '    at node:internal/process/task_queues:95:5'
  ].join('\n')
  const msgGeneric = extractExecErrorMessage({ stderr: genericStack }, 'orca')
  assert.equal(msgGeneric, 'Runtime daemon is starting up, please retry in a moment')
})

test('validates safe image URLs and matches GitHub private attachment UUIDs to signed body_html URLs', () => {
  assert.equal(isSafeImageUrl('https://github.com/user-attachments/assets/19e2aa48-03a5-4b56-9198-b81a7a0e5270'), true)
  assert.equal(isSafeImageUrl('http://example.com/a.png'), false)
  assert.equal(isSafeImageUrl('https://127.0.0.1/secret.png'), false)
  assert.equal(isSafeImageUrl('https://localhost:8797/a.png'), false)
  assert.equal(isSafeImageUrl('https://169.254.169.254/latest/meta-data'), false)
  assert.equal(isSafeImageUrl('https://user:pass@example.com/a.png'), false)
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false)

  assert.equal(
    isGitHubAttachmentUrl('https://github.com/user-attachments/assets/19e2aa48-03a5-4b56-9198-b81a7a0e5270'),
    true
  )
  assert.equal(isGitHubAttachmentUrl('https://example.com/photo.jpg'), false)

  const html =
    '<p>文本<img src="https://private-user-images.githubusercontent.com/1/2-19e2aa48-03a5-4b56-9198-b81a7a0e5270.png?jwt=abc&amp;x=1" alt="shot"></p>'
  const extracted = extractHtmlImageUrls(html)
  assert.equal(extracted.length, 1)
  assert.equal(
    extracted[0],
    'https://private-user-images.githubusercontent.com/1/2-19e2aa48-03a5-4b56-9198-b81a7a0e5270.png?jwt=abc&x=1'
  )

  const fromJson = parseGhHtmlImageUrls(JSON.stringify({ body_html: html }))
  assert.deepEqual(fromJson, extracted)

  const matched = matchSignedImageUrl(
    'https://github.com/user-attachments/assets/19e2aa48-03a5-4b56-9198-b81a7a0e5270',
    fromJson
  )
  assert.equal(matched, extracted[0])
})

test('parses gh repo list JSON cleanly and skips invalid names', () => {
  const repos = parseGhReposJson(
    JSON.stringify([
      {
        nameWithOwner: 'LMLXN/sakura-os',
        description: 'SakuraOS',
        isPrivate: true,
        pushedAt: '2026-12-05T02:00:00Z'
      },
      {
        nameWithOwner: 'LMLXN/orca-issues-board',
        description: 'Orca plugin',
        isPrivate: true,
        updatedAt: '2026-12-05T05:00:00Z'
      },
      { nameWithOwner: 'bad repo name', description: 'invalid', isPrivate: false }
    ])
  )
  assert.equal(repos.length, 2)
  assert.equal(repos[0].nameWithOwner, 'LMLXN/sakura-os')
  assert.equal(repos[0].isPrivate, true)
  assert.equal(repos[1].nameWithOwner, 'LMLXN/orca-issues-board')
})

test('filters pre-flight env probes, splits desktop/mobile verifications, and aggregates retries by latest status', () => {
  // 1. Pre-flight environment probes & server restarts must NOT be misclassified as verification cards
  assert.deepEqual(
    detectVerificationLabels(
      'Write-Host "TEMP=$env:TEMP"; ego-browser skill; Get-NetTCPConnection -LocalPort 8797; adb devices -l'
    ),
    []
  )
  assert.deepEqual(
    detectVerificationLabels('Get-CimInstance Win32_Process; adb reverse --list'),
    []
  )
  assert.deepEqual(
    detectVerificationLabels('orca terminal send --terminal t1 --text "npm run preview:synced" --enter'),
    []
  )
  assert.deepEqual(
    detectVerificationLabels('adb -s 127.0.0.1:16416 shell screencap -p /sdcard/a.png; adb pull /sdcard/a.png'),
    []
  )
  assert.deepEqual(
    detectVerificationLabels('git commit -m "fix typecheck warning"'),
    []
  )

  // 2. Real verification commands map accurately
  assert.deepEqual(
    detectVerificationLabels('npm run typecheck; if ($LASTEXITCODE -ne 0) { exit 1 }; npm run build'),
    ['TypeScript 类型检查', '项目构建校验']
  )
  assert.deepEqual(
    detectVerificationLabels('ego-browser nodejs -e "await import(\'file:///C:/ego/round-08-final-refresh.mjs\')"'),
    ['桌面浏览器预览验收']
  )
  assert.deepEqual(
    detectVerificationLabels('D:\\Android\\platform-tools\\adb.exe -s 127.0.0.1:16416 shell am start -n com.sakuraos.app.preview/com.sakuraos.app.MainActivity'),
    ['手机模拟器预览验收']
  )

  // 3. Full transcript: failed env probe + failed retry + later pass + unrecovered failure
  const page = parseWorkerReadPageJson(
    JSON.stringify({
      ok: true,
      result: {
        dispatchId: 'ctx_agg_1',
        source: 'transcript',
        provider: 'antigravity',
        transcript: {
          limited: false,
          nextCursor: null,
          messages: [
            {
              id: 'm1',
              timestamp: 1000,
              role: 'assistant',
              blocks: [
                {
                  type: 'tool-call',
                  name: 'run_command',
                  input: { CommandLine: 'ego-browser skill; adb devices -l' },
                  state: 'completed',
                  callId: 'c1'
                },
                {
                  type: 'tool-result',
                  callId: 'c1',
                  output: "Command exited with code 1.\nadb : The term 'adb' is not recognized",
                  isError: false
                }
              ]
            },
            {
              id: 'm2',
              timestamp: 2000,
              role: 'assistant',
              blocks: [
                {
                  type: 'tool-call',
                  name: 'run_command',
                  input: { CommandLine: 'ego-browser nodejs -e "await import(\'file:///round-05-verify.mjs\')"' },
                  state: 'completed',
                  callId: 'c2'
                },
                {
                  type: 'tool-result',
                  callId: 'c2',
                  output: 'Command exited with code 1.\nElementResolutionError',
                  isError: false
                }
              ]
            },
            {
              id: 'm3',
              timestamp: 3000,
              role: 'assistant',
              blocks: [
                {
                  type: 'tool-call',
                  name: 'run_command',
                  input: { CommandLine: 'ego-browser nodejs -e "await import(\'file:///round-08-final-refresh.mjs\')"' },
                  state: 'completed',
                  callId: 'c3'
                },
                {
                  type: 'tool-result',
                  callId: 'c3',
                  output: 'Command exited with code 0.\nFINAL DESKTOP: ok',
                  isError: false
                }
              ]
            },
            {
              id: 'm4',
              timestamp: 4000,
              role: 'assistant',
              blocks: [
                {
                  type: 'tool-call',
                  name: 'run_command',
                  input: { CommandLine: 'npm run typecheck; npm run build' },
                  state: 'completed',
                  callId: 'c4'
                },
                {
                  type: 'tool-result',
                  callId: 'c4',
                  output: 'Command exited with code 1.\nsrc/a.ts(1,1): error TS2322: Type mismatch',
                  isError: false
                }
              ]
            }
          ]
        }
      }
    })
  )
  assert.ok(page)
  const proc = buildParsedWorkerProcess([page])

  // Env probe is kept in timeline as neutral env check, NOT in verifications
  assert.equal(proc.timeline[0].title, '环境检查（未通过）')
  assert.equal(proc.timeline[0].kind, 'command')

  // Verifications contain: TypeScript (failed, build skipped because TS failed first) + Desktop (recovered pass)
  assert.deepEqual(
    proc.verifications.map((v) => ({
      label: v.label,
      passed: v.passed,
      attempts: v.attempts,
      priorFailures: v.priorFailures
    })),
    [
      { label: 'TypeScript 类型检查', passed: false, attempts: 1, priorFailures: 0 },
      { label: '桌面浏览器预览验收', passed: true, attempts: 2, priorFailures: 1 }
    ]
  )
})
