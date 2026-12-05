import { computeBoardCounts, FUSED_STATUS_LABELS } from './fusion'
import type {
  BoardSnapshot,
  FusedIssueSummary,
  IssueDetailPayload,
  PluginSettings
} from './types'

interface DemoRecord {
  summary: FusedIssueSummary
  detail: IssueDetailPayload
}

function buildDemoRecords(repo: string, nowMs: number): DemoRecord[] {
  const iso = (offsetMin: number): string => new Date(nowMs - offsetMin * 60_000).toISOString()
  const baseUrl = `https://github.com/${repo}/issues`

  const records: DemoRecord[] = [
    {
      summary: {
        number: 101,
        title: '【示例】相册夜览模式下照片底部说明文字偏暗，希望提升可读性',
        state: 'OPEN',
        stateReason: null,
        fusedStatus: 'working',
        fusedLabel: FUSED_STATUS_LABELS.working,
        author: 'LMLXN',
        labels: [
          { name: 'ui', color: 'a855f7', description: '界面与样式' },
          { name: 'dark-mode', color: '3b82f6', description: '暗夜模式' }
        ],
        createdAt: iso(42),
        updatedAt: iso(3),
        closedAt: null,
        url: `${baseUrl}/101`,
        commentsCount: 1,
        bodyPreview: '晚上切到暗夜手账模式翻相册时，拍立得照片下方的说明字有点淡，希望提亮一点对比度，同时保持柔和奶油感。',
        linked: {
          matchReason: 'url',
          itemNumber: 101,
          itemStatus: 'in_progress',
          dispatchId: 'ctx_demo_working_101',
          workerState: 'working',
          agent: 'antigravity',
          headline: 'Antigravity 正在修改中 · 已更新 2 个样式文件并准备构建验收',
          reportSubject: null,
          updatedAtMs: nowMs - 2 * 60_000
        },
        isDemo: true
      },
      detail: {
        issue: {
          number: 101,
          title: '【示例】相册夜览模式下照片底部说明文字偏暗，希望提升可读性',
          body: '晚上切到暗夜手账模式翻相册时，拍立得照片下方的说明字有点淡，希望提亮一点对比度，同时保持柔和奶油感。\n\n期望效果：\n- 暗夜模式下说明文字清晰易读，不刺眼\n- 浅色模式保持现有温柔配色不变\n- 电脑端和手机端同步检查一遍',
          state: 'OPEN',
          stateReason: null,
          author: 'LMLXN',
          labels: [
            { name: 'ui', color: 'a855f7', description: '界面与样式' },
            { name: 'dark-mode', color: '3b82f6', description: '暗夜模式' }
          ],
          createdAt: iso(42),
          updatedAt: iso(3),
          closedAt: null,
          url: `${baseUrl}/101`,
          commentsCount: 1,
          comments: [
            {
              id: 'demo-c-101-1',
              author: 'LMLXN',
              body: '手机端看大灯箱里的备注也顺便一起提亮一点吧～',
              createdAt: iso(25),
              updatedAt: iso(25),
              url: `${baseUrl}/101`
            }
          ]
        },
        fusedStatus: 'working',
        fusedLabel: FUSED_STATUS_LABELS.working,
        matchReason: 'url',
        item: {
          item: {
            uid: 'demo-item-101',
            number: 101,
            title: '修复相册暗夜模式说明文字对比度（#101）',
            description: '示例任务项，用于演示实时修改过程与结果展示。',
            doneMeans: '暗夜模式相册与灯箱说明文字提亮、通过 typecheck/build 与双端预览检查。',
            status: 'in_progress',
            chatId: null,
            chatTitle: 'Home · ⏳ 巡检处理议题 #101',
            question: null,
            closeNote: null,
            waitNote: null,
            links: [],
            createdAt: nowMs - 14 * 60_000,
            updatedAt: nowMs - 2 * 60_000,
            closedAt: null
          },
          events: [
            {
              id: 'demo-e1',
              kind: 'made',
              at: nowMs - 14 * 60_000,
              actorKind: 'bot',
              summary: '创建关联任务项',
              detail: '巡检检测到新议题 #101，已自动建项并派发 Antigravity 处理。'
            },
            {
              id: 'demo-e2',
              kind: 'linked',
              at: nowMs - 13 * 60_000,
              actorKind: 'bot',
              summary: '关联记录：dispatch:ctx_demo_working_101',
              detail: null
            }
          ]
        },
        worker: {
          dispatchId: 'ctx_demo_working_101',
          taskId: 'task_demo_101',
          runId: 'run_demo_101',
          state: 'ready',
          stage: 'input_accepted',
          liveness: 'live',
          activity: 'working',
          lastActivity: '刚刚',
          terminalId: null,
          terminalState: 'active',
          workspaceId: null,
          waitingOnHuman: 'no',
          sessionId: null,
          agent: 'antigravity'
        },
        process: {
          dispatchId: 'ctx_demo_working_101',
          provider: 'antigravity',
          source: 'transcript',
          checklist: [
            { title: '检查相册与灯箱暗夜文字颜色配置', status: 'done' },
            { title: '提高暗夜说明文字对比度并保持柔和暖白', status: 'done' },
            { title: '运行类型检查与前端构建验证', status: 'in_progress' },
            { title: '刷新本地双端预览并实测暗夜效果', status: 'pending' }
          ],
          timeline: [
            {
              id: 'demo-s1',
              kind: 'inspect',
              title: '查阅项目代码与配置（2 项）',
              summary: '已阅读 src/client/components/apps/GalleryApp.tsx、src/client/index.css',
              detail: 'src/client/components/apps/GalleryApp.tsx\nsrc/client/index.css',
              timestamp: nowMs - 11 * 60_000,
              status: 'ok',
              filePath: null
            },
            {
              id: 'demo-s2',
              kind: 'edit',
              title: '修改文件：src/client/components/apps/GalleryApp.tsx',
              summary: '已将暗夜说明文字从 text-pink-200/55 调整为 text-pink-100/85，灯箱备注同步提亮',
              detail:
                '--- src/client/components/apps/GalleryApp.tsx\n+++ src/client/components/apps/GalleryApp.tsx\n- const captionClass = isDark ? "text-pink-200/55" : "text-[#7D5C6B]"\n+ const captionClass = isDark ? "text-pink-100/85" : "text-[#7D5C6B]"',
              timestamp: nowMs - 7 * 60_000,
              status: 'ok',
              filePath: 'src/client/components/apps/GalleryApp.tsx'
            },
            {
              id: 'demo-s3',
              kind: 'verify',
              title: 'TypeScript 类型检查（通过）',
              summary: 'npm run typecheck',
              detail: '$ npm run typecheck\nNo errors found.',
              timestamp: nowMs - 4 * 60_000,
              status: 'ok',
              filePath: null
            },
            {
              id: 'demo-s4',
              kind: 'note',
              title: 'Antigravity 阶段汇报',
              summary: '已完成相册卡片与灯箱暗夜文字提亮，正在执行构建与双端本地验收。',
              detail: '已完成相册卡片与灯箱暗夜文字提亮，正在执行构建与双端本地验收。',
              timestamp: nowMs - 2 * 60_000,
              status: 'ok',
              filePath: null
            }
          ],
          modifiedFiles: [
            {
              path: 'src/client/components/apps/GalleryApp.tsx',
              displayPath: 'src/client/components/apps/GalleryApp.tsx',
              action: 'edited'
            },
            {
              path: 'src/client/index.css',
              displayPath: 'src/client/index.css',
              action: 'edited'
            }
          ],
          verifications: [
            {
              label: 'TypeScript 类型检查',
              command: 'npm run typecheck',
              passed: true,
              outputSnippet: 'No errors found.',
              timestamp: nowMs - 4 * 60_000
            }
          ],
          assistantSummary: '已完成相册卡片与灯箱暗夜文字提亮，正在执行构建与双端本地验收。',
          warnings: [],
          truncated: false
        },
        resultSummary: {
          headline: 'Antigravity 正在处理中（已完成 2/4 步）',
          body: '已完成相册卡片与灯箱暗夜文字提亮，正在执行构建与双端本地验收。',
          closeNote: null,
          question: null,
          waitNote: null
        },
        focus: {
          canFocusTerminal: false,
          canResumeSession: false,
          canOpenWorkspace: false,
          terminalId: null,
          workspaceId: null,
          workspaceLabel: '示例工作区（演示模式不跳转）',
          sessionId: null,
          agent: 'antigravity',
          dispatchId: 'ctx_demo_working_101'
        },
        syncedAtMs: nowMs,
        warnings: ['当前为纯内存静态演示示例，不会修改真实 GitHub 或本地数据。'],
        isDemo: true
      }
    },
    {
      summary: {
        number: 102,
        title: '【示例】悄悄话新增“定时拆封”功能时，默认提醒方式怎么选？',
        state: 'OPEN',
        stateReason: null,
        fusedStatus: 'needs-you',
        fusedLabel: FUSED_STATUS_LABELS['needs-you'],
        author: 'LMLXN',
        labels: [{ name: 'feature', color: 'f59e0b', description: '新功能建议' }],
        createdAt: iso(115),
        updatedAt: iso(28),
        closedAt: null,
        url: `${baseUrl}/102`,
        commentsCount: 0,
        bodyPreview: '想给悄悄话加一个到指定日期才自动解锁拆封的小功能，不确定解封时是否要同时发微信/App 提醒。',
        linked: {
          matchReason: 'url',
          itemNumber: 102,
          itemStatus: 'needs_you',
          dispatchId: null,
          workerState: null,
          agent: 'antigravity',
          headline: '待确认：悄悄话定时解锁时默认开启提醒吗？',
          reportSubject: null,
          updatedAtMs: nowMs - 28 * 60_000
        },
        isDemo: true
      },
      detail: {
        issue: {
          number: 102,
          title: '【示例】悄悄话新增“定时拆封”功能时，默认提醒方式怎么选？',
          body: '想给悄悄话加一个到指定日期才自动解锁拆封的小功能，不确定解封时是否要同时发微信/App 提醒。',
          state: 'OPEN',
          stateReason: null,
          author: 'LMLXN',
          labels: [{ name: 'feature', color: 'f59e0b', description: '新功能建议' }],
          createdAt: iso(115),
          updatedAt: iso(28),
          closedAt: null,
          url: `${baseUrl}/102`,
          commentsCount: 0,
          comments: []
        },
        fusedStatus: 'needs-you',
        fusedLabel: FUSED_STATUS_LABELS['needs-you'],
        matchReason: 'url',
        item: {
          item: {
            uid: 'demo-item-102',
            number: 102,
            title: '确认悄悄话定时拆封的默认提醒策略（#102）',
            description: '方案存在体验取舍，等待主人拍板后开始开发。',
            doneMeans: '确认提醒方式后完成实现并上线。',
            status: 'needs_you',
            chatId: null,
            chatTitle: 'Home · ⏳ 等待确认悄悄话方案',
            question: {
              text: '悄悄话到点自动解锁时，希望默认怎么做提醒？',
              options: [
                '仅在首页悄悄话卡片冒出闪烁角标（安静惊喜）',
                '到点同时发送 App / 微信推送提醒（立刻知道）',
                '写悄悄话时由发送人自己勾选是否提醒（推荐）'
              ]
            },
            closeNote: null,
            waitNote: null,
            links: [],
            createdAt: nowMs - 30 * 60_000,
            updatedAt: nowMs - 28 * 60_000,
            closedAt: null
          },
          events: [
            {
              id: 'demo-e102-1',
              kind: 'status',
              at: nowMs - 28 * 60_000,
              actorKind: 'bot',
              summary: '状态变更：处理中 → 待确认',
              detail: '等待确认默认提醒偏好后再改动数据库与前端界面。'
            }
          ]
        },
        worker: null,
        process: null,
        resultSummary: {
          headline: '当前待确认方案细节',
          body: '因为涉及默认通知体验与数据库字段设计，助手已暂停改动，等你选定方案后立即开工。',
          closeNote: null,
          question: {
            text: '悄悄话到点自动解锁时，希望默认怎么做提醒？',
            options: [
              '仅在首页悄悄话卡片冒出闪烁角标（安静惊喜）',
              '到点同时发送 App / 微信推送提醒（立刻知道）',
              '写悄悄话时由发送人自己勾选是否提醒（推荐）'
            ]
          },
          waitNote: null
        },
        focus: {
          canFocusTerminal: false,
          canResumeSession: false,
          canOpenWorkspace: false,
          terminalId: null,
          workspaceId: null,
          workspaceLabel: null,
          sessionId: null,
          agent: null,
          dispatchId: null
        },
        syncedAtMs: nowMs,
        warnings: ['当前为纯内存静态演示示例，不会修改真实 GitHub 或本地数据。'],
        isDemo: true
      }
    },
    {
      summary: {
        number: 100,
        title: '【示例】恋爱时钟默认改为累计天数并换上“♡ 我们相爱了 ♡”文案',
        state: 'CLOSED',
        stateReason: 'COMPLETED',
        fusedStatus: 'resolved',
        fusedLabel: FUSED_STATUS_LABELS.resolved,
        author: 'LMLXN',
        labels: [{ name: 'enhancement', color: '10b981', description: '体验优化' }],
        createdAt: iso(260),
        updatedAt: iso(95),
        closedAt: iso(95),
        url: `${baseUrl}/100`,
        commentsCount: 1,
        bodyPreview: '首页恋爱时钟默认显示累计天数+时分秒，保留按年月显示作为弹窗可切换选项并记住偏好。',
        linked: {
          matchReason: 'url',
          itemNumber: 100,
          itemStatus: 'done',
          dispatchId: 'ctx_demo_done_100',
          workerState: 'completed',
          agent: 'antigravity',
          headline: '恋爱时钟累计天数模式与柔和文案已上线并完成双端验收',
          reportSubject: '恋爱时钟累计天数模式与柔和文案已上线并完成双端验收',
          updatedAtMs: nowMs - 95 * 60_000
        },
        isDemo: true
      },
      detail: {
        issue: {
          number: 100,
          title: '【示例】恋爱时钟默认改为累计天数并换上“♡ 我们相爱了 ♡”文案',
          body: '首页恋爱时钟默认显示累计天数 + 时分秒，文案换成「♡ 我们相爱了 ♡」，原本的「按年月」保留在点开卡片后的设置里并自动记住。',
          state: 'CLOSED',
          stateReason: 'COMPLETED',
          author: 'LMLXN',
          labels: [{ name: 'enhancement', color: '10b981', description: '体验优化' }],
          createdAt: iso(260),
          updatedAt: iso(95),
          closedAt: iso(95),
          url: `${baseUrl}/100`,
          commentsCount: 1,
          comments: [
            {
              id: 'demo-c-100-1',
              author: 'LMLXN',
              body: '已按要求上线：首页默认展示累计天数与「♡ 我们相爱了 ♡」，设置弹窗内可随时切回「按年月」并自动记住偏好；电脑端与手机端均已验收通过。',
              createdAt: iso(95),
              updatedAt: iso(95),
              url: `${baseUrl}/100`
            }
          ]
        },
        fusedStatus: 'resolved',
        fusedLabel: FUSED_STATUS_LABELS.resolved,
        matchReason: 'url',
        item: {
          item: {
            uid: 'demo-item-100',
            number: 100,
            title: '恋爱时钟默认累计天数模式优化（#100）',
            description: null,
            doneMeans: '完成恋爱时钟切换、通过构建与双端预览并发布上线。',
            status: 'done',
            chatId: null,
            chatTitle: '✓ 恋爱时钟优化已上线',
            question: null,
            closeNote: '已完成前端改动、typecheck/build、电脑与 Android 双端预览验收，并纯净推送上线。',
            waitNote: null,
            links: [],
            createdAt: nowMs - 140 * 60_000,
            updatedAt: nowMs - 95 * 60_000,
            closedAt: nowMs - 95 * 60_000
          },
          events: [
            {
              id: 'demo-e100-1',
              kind: 'commented',
              at: nowMs - 96 * 60_000,
              actorKind: 'bot',
              summary: '已完成全部改动、双端验收与线上发布',
              detail: '改了 LoveClockWidget.tsx 与 calendar.ts，保留设置弹窗切换并持久化，线上返回 HTTP 200。'
            },
            {
              id: 'demo-e100-2',
              kind: 'status',
              at: nowMs - 95 * 60_000,
              actorKind: 'bot',
              summary: '状态变更：处理中 → 已完成',
              detail: null
            }
          ]
        },
        worker: {
          dispatchId: 'ctx_demo_done_100',
          taskId: 'task_demo_100',
          runId: 'run_demo_100',
          state: 'succeeded',
          stage: 'settled',
          liveness: 'exited',
          activity: null,
          lastActivity: '95 分钟前',
          terminalId: null,
          terminalState: 'released',
          workspaceId: null,
          waitingOnHuman: 'no',
          sessionId: null,
          agent: 'antigravity'
        },
        process: {
          dispatchId: 'ctx_demo_done_100',
          provider: 'antigravity',
          source: 'transcript',
          checklist: [
            { title: '改造恋爱时钟默认累计天数与周期进度环计算', status: 'done' },
            { title: '保留设置弹窗内的模式切换与本地记忆', status: 'done' },
            { title: '通过 typecheck、build 与桌面/手机双端验收', status: 'done' },
            { title: '发布上线并更新脱敏开发日志', status: 'done' }
          ],
          timeline: [
            {
              id: 'demo-d1',
              kind: 'edit',
              title: '修改文件：src/client/lib/calendar.ts',
              summary: '新增周期进度计算函数 computeMilestoneProgress',
              detail: '+ export function computeMilestoneProgress(totalDays: number, daysLeft: number): number',
              timestamp: nowMs - 120 * 60_000,
              status: 'ok',
              filePath: 'src/client/lib/calendar.ts'
            },
            {
              id: 'demo-d2',
              kind: 'edit',
              title: '修改文件：src/client/components/widgets/LoveClockWidget.tsx',
              summary: '默认展示累计天数与「♡ 我们相爱了 ♡」，新增模式持久化开关',
              detail: '更新文案与模式状态管理，保留旧版按年月模式。',
              timestamp: nowMs - 112 * 60_000,
              status: 'ok',
              filePath: 'src/client/components/widgets/LoveClockWidget.tsx'
            },
            {
              id: 'demo-d3',
              kind: 'verify',
              title: '项目构建校验（通过）',
              summary: 'npm run typecheck && npm run build',
              detail: '✓ tsc 0 errors\n✓ vite build succeeded',
              timestamp: nowMs - 104 * 60_000,
              status: 'ok',
              filePath: null
            },
            {
              id: 'demo-d4',
              kind: 'verify',
              title: '本地双端预览验收（通过）',
              summary: '桌面 ego lite 与 MuMu 模拟器实测通过，0 报错',
              detail: '已核验浅色/暗夜主题与切换记忆持久化。',
              timestamp: nowMs - 99 * 60_000,
              status: 'ok',
              filePath: null
            }
          ],
          modifiedFiles: [
            {
              path: 'src/client/lib/calendar.ts',
              displayPath: 'src/client/lib/calendar.ts',
              action: 'edited'
            },
            {
              path: 'src/client/components/widgets/LoveClockWidget.tsx',
              displayPath: 'src/client/components/widgets/LoveClockWidget.tsx',
              action: 'edited'
            },
            {
              path: 'docs/dev-logs/2026-12-05.md',
              displayPath: 'docs/dev-logs/2026-12-05.md',
              action: 'edited'
            }
          ],
          verifications: [
            {
              label: 'TypeScript 类型检查',
              command: 'npm run typecheck',
              passed: true,
              outputSnippet: '0 errors',
              timestamp: nowMs - 105 * 60_000
            },
            {
              label: '项目构建校验',
              command: 'npm run build',
              passed: true,
              outputSnippet: 'dist built cleanly',
              timestamp: nowMs - 104 * 60_000
            },
            {
              label: '本地双端预览验收',
              command: 'ego-browser & MuMu WebView check',
              passed: true,
              outputSnippet: '0 console errors, light & dark verified',
              timestamp: nowMs - 99 * 60_000
            }
          ],
          assistantSummary: '恋爱时钟默认累计天数模式与柔和文案已全部改造完毕，电脑与手机端验收均通过并发布上线。',
          warnings: [],
          truncated: false
        },
        resultSummary: {
          headline: '恋爱时钟累计天数模式与柔和文案已上线并完成双端验收',
          body: '已完成前端改造、typecheck/build、桌面 ego lite 与 Android 模拟器双端实测，并纯净推送上线与更新开发日志。',
          closeNote: '已完成前端改动、typecheck/build、电脑与 Android 双端预览验收，并纯净推送上线。',
          question: null,
          waitNote: null
        },
        focus: {
          canFocusTerminal: false,
          canResumeSession: false,
          canOpenWorkspace: false,
          terminalId: null,
          workspaceId: null,
          workspaceLabel: null,
          sessionId: null,
          agent: 'antigravity',
          dispatchId: 'ctx_demo_done_100'
        },
        syncedAtMs: nowMs,
        warnings: ['当前为纯内存静态演示示例，不会修改真实 GitHub 或本地数据。'],
        isDemo: true
      }
    }
  ]

  return records
}

export function buildDemoBoardSnapshot(settings: PluginSettings, nowMs: number): BoardSnapshot {
  const records = buildDemoRecords(settings.repo, nowMs)
  const issues = records.map((r) => r.summary)
  return {
    repo: settings.repo,
    autoRepo: settings.repo,
    isAutoManagedRepo: true,
    botName: settings.botName,
    settings,
    issues,
    counts: computeBoardCounts(issues),
    lastSyncedAtMs: nowMs,
    syncing: false,
    error: null,
    cliWarnings: [],
    automationName: '每15分钟巡检并处理SakuraOS议题',
    automationId: null,
    isDemo: true
  }
}

export function buildDemoIssueDetail(repo: string, issueNumber: number, nowMs: number): IssueDetailPayload | null {
  const records = buildDemoRecords(repo, nowMs)
  const hit = records.find((r) => r.summary.number === issueNumber)
  return hit ? hit.detail : null
}
