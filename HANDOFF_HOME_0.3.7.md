# MdDoc 0.3.7 Home 接续交接

记录日期：2026-11-10。Office 工作目录：<工作目录>。

## 已完成范围

完成 Electron 0.3.7 补丁版本：无变化草稿同步减少重复恢复写入/标题刷新，修复切换后的活动草稿恢复记录，并纳入中文错误提示。容量校验、恢复 pending 时机和失败重试保留；未升级依赖或运行时，未新增产品大功能。

优化源码基线为 main 的 6ac6d0d2e4f306d2cc0cee1543b69739d5c0fa3f；本次版本元数据与验收文档的最终提交由提交者完成后确认。Home 端接续时先拉取并核对最新 main，不把此基线误认为最终发布提交。

## 本机产物

- dist/win-unpacked/MdDoc.exe（Windows x64 未签名便携目录，需保留整个目录）。
- dist/MdDoc-0.3.7-Windows-x64.zip：159968546 字节，SHA-256 f1b9a058508ee301c0b82f336eac7060c046d7931c0aced7cad5bc054fe9c390。
- EXE SHA-256：434b00bb22ccf3898d64055798a9d0186b4c1ecafbc32075811d3ec718a148c3。
- app.asar SHA-256：4b9644adab98ed2e5c781278c869cbe89db71df586a168138592acf11ffd6e62。

原 data 的73个文件逐项校验保留；ZIP不含data。产物和test-output不在Git中，push仅交接源码/文档，不复制Office用户data到Home。旧包已按既有脚本送入回收站。

## 验证与限制

源码build、173单测、集成、25项tabs/undo和12项确定性性能预算通过；真实EXE的集成、tabs/undo、性能预算及离线帮助通过。详细报告、导出目检范围和恢复harness边界见 VALIDATION.md 的0.3.7节。未进行可见窗口/系统剪贴板测试，也未重新测量冷启动或内存，不能承诺这些指标有新增改善。

## Home 接续

1. 拉取最终 main，核对package.json为0.3.7，再阅读AGENTS.md、CHANGELOG.md、VALIDATION.md、PERFORMANCE.md。
2. 源码开发/打包需要Windows x64、Node.js/npm、锁定依赖（Electron45.2.3、electron-builder26.18.0、Playwright1.57.0）；缺依赖按package-lock执行npm ci，只使用官方来源，不改变版本。便携EXE本身不需要另装Node.js。
3. Home运行环境尚未验证。需测试时继续隐藏窗口和隔离MDDOC_TEST_DATA；保持原有数据，运行中EXE阻止替换，不主动关闭用户窗口。
4. .NET迁移继续暂停，不扩展实验性粘贴功能。未跟踪scripts/release-benchmark-owned-process/是无关本机实验，不修改、不提交。
5. 当前发布后没有自动新增开发任务；按用户下一条要求继续。
