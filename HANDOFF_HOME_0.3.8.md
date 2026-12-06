# MdDoc 0.3.8 Home 接续交接

记录日期：2026-11-11（UTC）；首次交接记录为 2026-11-10。Home工作目录：<工作目录>。

## 已完成

基于干净main/ad1b82e，汇总字符统计可取消分片（9ce4c62）、callout字面指令快速返回（fe3c47c）、超预算保存基准跳过转换（2b9a362）、小历史差分脱离大父串（ad1b82e）。依赖、Electron45.2.3和安全边界不变；没有新增Lute补丁或.NET工作。版本元数据/中文升级记录/README/性能与验证说明已更新，最终发布提交以Git记录为准；ad1b82e为源码基线。

## 最终便携产物

- dist/win-unpacked/MdDoc.exe：Windows x64未签名便携应用，须保留整个目录。
- dist/MdDoc-0.3.8-Windows-x64.zip：159970713字节，SHA-256 84483ad31a7b4dd3aee2348d90a5811a0ae7fbedfc4b7918b34b7807899eb321。
- EXE SHA-256：fa297725a3ba39b731f0111e2222a02d2b7dfadfe10859c8530244b7e861a924。
- app.asar SHA-256：5b947ec34bae35bbd96dce90d4cda0495ceeb2d352b7e4d4a99ce340ee19539d。

Home原包实际为0.3.2，本次通过正常stage/回收流程更新为0.3.8。原77个data文件逐项哈希保留，ZIP不含data；dist只有最新版目录、ZIP及builder-debug.yml，无版本子目录。旧发布条目送回收站，没有永久删除。产物和test-output不在Git中；源码同步不等于包传输，不跨机器复制个人data。

## 验证与限制

最终build及191单测通过。产品字节相同的首包完成10组真实EXE回归：integration、tabs-undo、performance-budget、line-status、search-history、统计功能、引用、保存基准、历史40次输入/undo/redo、help。README遗留源码阶段说明纠正后重新正常pack，最终包又通过integration16项、help及完整性全检。tabs-undo最后恢复启动仍为源码harness，不冒充实包恢复启动；详细报告与导出目检范围见VALIDATION.md的0.3.8节。

最终454个src/离线资源匹配、ZIP76文件全匹配，完整性报告test-output/release-0.3.8-integrity.json；首包完整suite为release-0.3.8-exe-checks.json。原data清单属于本机私有验证材料，勿提交。

截至首次交接，没有重新测量冷启动、自然RAM或可见键盘延迟，不承诺整体加速或稳定内存下降。统计分片使最终计数可能更晚，超预算行状态仍未知，历史强GC可达性诊断不能当自然RAM保证。原大文档全文转换、完整DOM和Electron固定成本仍存在。

## 补充阶段验收（记录日期：2026-11-11，UTC）

本阶段沿用 main/255531a 对应的同一 EXE/ASAR，哈希仍与上文一致，没有改产品或重新打包。详细方法、历史受阻记录和剩余限制见 VALIDATION.md 的同日阶段验收节。

- 真实异常退出后的实包恢复通过：同一 EXE 重启并操作真实原生恢复框，不注入对话框、不换源码入口。切标签前确认活动 B；两份草稿 raw/source/history 全文逐字一致，均 dirty=true、path=null，换行元数据及 B 无末尾换行保留；实际富文本另与 canonical 比较通过。原文件、恢复快照和产品哈希未变，自有进程退出。成功续验发生于 2026-11-10 23:52 UTC，本节补记；此前源码恢复 harness 和几何受阻尝试不改写为通过。
- 官方桌面工具原生按键执行源码单字符 7、Ctrl+Z、Ctrl+Y；R0→R1→R0→R1 四阶段完整 raw/source/history、文档/path、模式及 dirty 精确通过。用户只协助将测试窗口置前，不把这一结果称为物理键盘延迟成绩。之前激活失败的尝试仍保留，根因未定。
- 系统中文 IME 候选未测，完整可见跨模式/标签撤销矩阵未覆盖。六分钟协作期限内未收到输入法切换确认，未发送拼音或选择候选；到期退出，应用、启动器和观察器的全部已记录进程均退出。
- 隐藏实包 12 样本资源基线已完成，但首个启动器清理超时、准确退出时点未知，保留可能早期重叠的限制。只作有限诊断，没有旧版本对照，不宣称整体加速、物理 RAM 降低或长期无泄漏；自然观察、私有提交、CDP 输入等口径不得混同。

证据仅保留本机 test-output：恢复为 real-packaged-recovery-1794351187108/RECOVERY-PASSED.md、resume-verify-continue-1794354720681.json；键盘为 keyboard-ime-assisted-1794358330243/RESULT.md、report.json、final-cleanup.json；有限基线为 packaged-usage-baseline-formal-1794326180566/REPORT.md。原始报告、私有路径清单和包不提交。本次只更新 VALIDATION.md 与本交接文件，执行文档复核和 git diff --check，不重跑完整性能或重新打包。

## 接续

先核对最终提交与工作树，阅读AGENTS.md、CHANGELOG.md、VALIDATION.md、PERFORMANCE.md；不要把ad1b82e当最终版本提交。后续测试继续隐藏窗口与隔离MDDOC_TEST_DATA。运行中EXE会阻止打包替换，不主动关闭用户窗口；保留data和恢复草稿。未新增后续开发授权，不恢复.NET迁移或实验性粘贴；按用户下一步要求继续。
