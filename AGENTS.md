# SakuraOS 议题看板插件开发与发布规则

本目录为 Orca 插件 `sakura-issues-board` 的源码仓库，远端地址为私有仓库 `LMLXN/sakura-issues-board`。

## 修改后默认同步 GitHub 与发布 Release 规则

凡对本插件完成实质性代码、样式或功能修改，并在本地校验通过后，**默认执行以下完整发布流程**（除非用户当次明确要求「仅留本地」或「暂不发布」）：

1. **本地校验与热重载**：
   - 执行 `node --check panel/app.js`、`orca plugin test .`、`orca plugin validate .`（如本机有 `tsc` 同时执行 `tsc -p tsconfig.json`），全部通过后再继续。
   - 执行 `orca plugin dev reload .`（如有新权限或新文件需要批准，先核对无意外权限扩张）。
2. **递增版本号与编写脱敏发布说明**：
   - 在 `orca-plugin.json` 中递增 `version`（例如修订优化递增补丁号 `1.0.0 -> 1.0.1`，新增功能递增次版本号 `1.0.0 -> 1.1.0`）。
   - 新增对应的脱敏发布说明文件 `docs/releases/vX.Y.Z.md`，并按需同步更新 `README.md`。
3. **提交、推送并触发自动构建 Release**：
   - 运行 `git status --short` 核对无敏感信息、本地缓存（`.orca/`）、临时压缩包或个人图片。
   - 提交改动并推送至 `origin main`（严禁 `git push --force`）。
   - 创建并推送对应的版本标签 `git tag -a vX.Y.Z -m "vX.Y.Z"` 与 `git push origin vX.Y.Z`，触发 `.github/workflows/release.yml` 自动校验打包并发布 GitHub Release。
4. **安全与隐私红线**：
   - 严禁提交真实邮箱、私人生产域名、Token/密钥、测试截图或私密业务内容。
   - 未经用户明确指示，始终保持 GitHub 仓库为 Private。
