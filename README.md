# Orca GitHub 议题看板（`orca-issues-board`）

一个为 [Orca](https://orca.app) 打造的侧栏与状态栏扩展插件，用于在 Orca 内实时查看任意 GitHub 仓库的 Issues 列表、融合展示后台助手的修改过程与验证结果，并支持直接浏览私有仓库议题正文、附图与一键交互。

## 核心功能

- **多仓库一键快速切换（与自动修改解耦）**：点击顶部仓库名称即可下拉切换查看名下所有 GitHub 仓库或手动输入任意 `owner/repo`；切换查看其他仓库时自动隔离任务匹配，不误关联主项目任务，同时自动巡检与代码修改始终严格锁定在配置的主项目仓库上，不会误改其他仓库。
- **议题与任务状态融合**：自动将 GitHub Issues 与 Orca 任务项、后台助手运行状态关联，统一归类为「待处理 / 处理中 / 待确认 / 等待中 / 已解决」，并在底部状态栏实时提示。
- **直接查看议题正文与私有仓库图片**：点开任意议题默认展示「议题内容」，自动解析 Markdown 图片与 HTML `<img>` 标签；支持私有仓库附件签名拉取、大图分片传输（突破单次 RPC 体积限制）与点击全屏放大预览。
- **修改过程与验证记录回溯**：完整展示执行计划清单、改动文件、验证与构建记录、修改过程时间线与评论讨论；支持「仅看改动与验证」快捷筛选。
- **便捷交互与导航**：
  - 点击顶部状态统计卡片或筛选标签，自动回到对应状态的议题列表；
  - 一键聚焦运行中的后台助手窗口、恢复历史对话或打开对应工作区；
  - 一键触发自动巡检任务；
  - 带二次确认与留言的「标记为已解决」关闭议题操作；
  - 内置纯内存只读「示例预览」模式，不影响真实仓库数据。

## 目录结构

```text
orca-issues-board/
├── orca-plugin.json          # Orca 插件清单与权限/配置声明
├── tsconfig.json             # TypeScript 编译检查配置
├── src/
│   ├── worker.ts             # 插件后台 Worker（GitHub/Orca CLI 同步、图片签名代理与分片缓存）
│   ├── parsers.ts            # GitHub / Orca 输出解析与私有图片签名匹配
│   ├── fusion.ts             # 议题与 Orca 任务融合排序与状态栏摘要
│   ├── cli.ts                # 子进程执行、Windows CLI 路径解析与安全校验
│   ├── demo.ts               # 纯内存只读示例数据
│   └── types.ts              # 共享数据结构与 RPC 类型声明
├── panel/
│   ├── index.html            # 看板面板骨架
│   ├── app.js                # 零 innerHTML 安全 DOM 渲染与大图灯箱
│   └── styles.css            # 适配 Orca 明暗主题的响应式样式
├── tests/                    # 单元测试（orca/testing）
├── docs/releases/            # 版本发布说明（vX.Y.Z.md）
└── .github/workflows/
    └── release.yml           # 推送 vX.Y.Z 标签自动打包并发布 GitHub Release
```

## 本地安装与开发

### 前置条件

- Orca 桌面端 `>= 1.4.259`
- 已安装并登录 GitHub CLI（`gh auth login`）

### 作为开发插件加载

```bash
orca plugin dev load ./orca-issues-board
```

### 运行测试与校验

```bash
node --check panel/app.js
orca plugin test .
orca plugin validate .
```

### 插件配置项

可在 Orca 插件设置中按需修改为任意 GitHub 仓库与 Bot：

| 配置项 | 说明 |
| :--- | :--- |
| `repo` | 监控的目标 GitHub 仓库（`owner/repo` 格式） |
| `botName` | 关联查询任务与执行记录的 Orca 助手名称 |
| `pollIntervalSeconds` | 状态栏自动刷新间隔（15–600 秒） |
| `showClosedByDefault` | 是否在默认列表中包含已解决议题 |

## 版本发布流程

推送符合语义化版本的标签（`vX.Y.Z`）将自动触发 `.github/workflows/release.yml`，完成校验、打包可安装的 `orca-issues-board-vX.Y.Z.zip` / `.tar.gz` 压缩包与 `SHA256SUMS.txt`，并创建对应的 GitHub Release。
