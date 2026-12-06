# 独立宿主粘贴事务核心

记录日期：2026-11-10 UTC。源码：`PasteTransactionCore.cs`。纯测试：`../webview2-paste-transaction-tests/`。

## 范围

这是**未接入产品**的内存模型，命名空间为 `MdDocPrototype.ExperimentalPaste`。没有注册 IPC，没有改 `Program.cs`、菜单、事件拦截或现有粘贴路径。WebView2 工程的默认 C# glob 会编译该文件，但没有产品调用点。

核心不读取剪贴板，不操作 DOM、窗口、网络、用户文件、凭据或恢复文件。测试使用合成字符串，不是原生输入验收。票据只是本地事务标识，不证明用户手势、可信浏览器事件、IPC 来源或文件访问授权。

## 状态和接口

- 宿主通过 `OpenDocument`、`CloseDocument`、`ActivateDocument`、`ChangePath`、`MarkSaved`、`NavigatePage` 和 `InvalidateInteraction` 管理真实模型。文件路径在这里仅是有界的身份字符串，不被读取或验证为可访问文件。
- 文档、版本及候选是不可变 record。文档集合使用 `ReadOnlyDictionary`，每次接受写入创建新集合，再发布新的宿主快照；旧快照仍反映旧值。外部不能用集合强制类型转换修改宿主数据。每份正文携带宿主严格验证后得到的精确 `Utf8Bytes`，会话快照同时保存全部实际文档的精确总量；不是 renderer 传入的估算。
- `CaptureVersion` 返回 store、page、document generation、path、content、session 和 interaction 版本。计数器单调增加并使用 checked 算术。关闭后重用文档 ID 会分配新 generation；原文/路径/标签 A→B→A 不能复活旧事务。
- `ApplyChange(expected, text)` 模型化带版本的 change/flush。接受的相同文本也增加 content/session 版本，以拒绝旧消息重放。失败不写正文、dirty 或 recovery 标记。
- `Prepare(expected, candidate)` 只验证并保留候选，不发布宿主快照。候选包含完整 Markdown、IR 和有界的精确选区序列化字符串。这里**不解析选区，不净化 IR，不证明 IR 与 Markdown 等价**；这些必须由候选模块及未来接入层验证。
- `Commit(token, candidateId)` 不接受替换正文。它仅能提交票据中保存的候选；三段严格 UTF-8 内容用长度前缀做 SHA-256 指纹，无拼接歧义、无 Unicode 归一化。指纹不是秘密或权限凭据，即使调用者伪造参数也没有替换候选的入口。
- prepare、commit、change 和宿主生命周期修改共享一把锁。commit 在锁内重验版本及所有文档预算，构造新状态与固定收据，再发布一次。没有外部回调或异步步骤穿过提交点。
- `Cancel`、`Status` 和重复 `Commit` 返回明确的 prepared / committed / cancelled / expired / rejected / unknown。已提交票据返回原收据，绝不重写当前文档；提交后新输入不会被迟到的重复提交覆盖。错误候选指纹会终止尚未提交的票据，但不能改写已提交的终态。

## 文本、dirty 与 recovery

所有打开文档都必须通过宿主入口验证，核心不接受 renderer 的标签清单、合计字节数或遗漏标签的声明。新正文及候选每次进入模型时使用严格 UTF-8 计数，拒绝孤立 surrogate 和 NUL。最终单文档上限 12 MiB，全会话上限 24 MiB，均按实际完整字符串计算，边界为包含上限。当前内容、未访问标签和最终替换内容都参与预算。

正文不可变，且所有接受写入都在同一锁内同时更新文档字节数和会话总量，因此预算用 `宿主总量 - 目标原字节数 + 已验证替换字节数` 精确计算，无须每次输入重新扫描 24 MiB 的未变正文。Open 加入新文档计数，Close 减去被关闭文档计数，change/commit 更新差额；路径、保存基线、导航和交互变更保留当前正文计数。prepare 保留已验证不可变候选的精确字节数，commit 重新检查版本及当前会话总预算，不重复编码同一候选。指纹仍使用 4 KiB 栈缓冲流式编码，长度前缀复用已验证的字段字节数，不创建全量 UTF-8 数组。

正文不做换行、BOM 或 Unicode 归一化。本模型的预算是当前正文的 UTF-8 大小，不是另存为时添加 BOM 或转换 CRLF 后的磁盘编码预算；磁盘写入仍需 `DocumentEncoding` 的独立规则。

dirty 为精确 `Text != SavedText || ForceDirty`。一次成功提交只产生一个正文/content revision、一个 session revision、一个文档与会话 recovery revision、一个 paste application 计数。即使候选正文不变，提交仍只记一次，dirty 可保持 clean。`MarkSaved` 只模拟宿主认可的保存完成，不执行保存。recovery revision 是**待持久化的模型标记**，不是已写入磁盘的恢复保证；paste application 计数也不是实际编辑器历史或 Undo 项。

## 有界保留

- 文档数最多 20；每份当前正文最多 12 MiB，当前正文总和最多 24 MiB。
- 每份保存基线 `SavedText` 最多 12 MiB。因此核心保留的基线最坏为 20 × 12 = 240 MiB UTF-8 等价文本；通常与当前正文共享字符串。该保守上界不是低内存成绩，接入前仍需评估原产品的基线保留策略。
- 单候选 IR 最多 2 MiB，选区字符串最多 4 KiB，Markdown 最多 12 MiB。最多 4 个 prepared 票据，候选总 payload 最多 24 MiB UTF-8。计数包括三段完整内容，不只 Markdown。
- prepared 有效期 30 秒；终态只保留小型版本/指纹/收据元数据，最多 128 条且最多 120 秒。取消、拒绝、过期或提交时立即释放核心对候选的引用。超出终态数时先删除最早终态。每次事务清理还会将版本已失效的 prepared 票据转为 rejected 并释放 payload，随后才检查新 prepare 的容量；连续废弃候选不会占住四个槽位直到超时。已提交收据不受这种清理影响。
- 使用单调时钟，测试时可注入时钟；回退被钳制，不可复活票据。过期清理由下一次事务调用惰性执行，无后台线程或定时器；没有新调用时内存仍受上述计数/字节上限约束。
- 票据采用每个 store 的独立 ID 与不会复用的递增序号。被清理、被驱逐或跨 store 的票据只返回 unknown，不会变成可执行的新工作。
- UTF-8 配额不是进程峰值内存配额。ASCII 的 .NET UTF-16 字符串可约为上述文本字节上界的两倍；候选生成、外部持有的历史快照、字典和测试运行时另计。核心不长期保留旧宿主快照，调用者仍须及时释放。

## 响应丢失与接入前置条件

测试模拟丢弃 commit 返回值，然后仅查询同一票据的状态来恢复已提交结果；不重播原 paste，不自动新建事务。unknown 表示核心无法在当前保留窗口内确认历史结果，**不等于从未提交**。进程重启、终态到期/驱逐都可能产生 unknown，接入层须进入显式协调/重新同步，不得据此重贴原内容。

这些测试没有实现传输层协调器。宿主内存更新与 renderer DOM 应用不是跨进程原子事务。IR 校验、准确选区定位、DOM 应用抛错、ACK 丢失、浏览器进程退出、真实恢复写入以及一次 Undo/Redo 都仍需单独设计和实测。未来所有 change/flush 路径都必须使用同一版本门禁；仅在新粘贴路径加版本检查不能防住现有无版本写入。模式、焦点、IME、选区及编辑器重建也必须可靠触发 interaction 失效，不能仅依赖最终 DOM 看起来相同。

旧 change 被拒绝不代表可以丢弃用户的新输入：未来接入层还需保留未提交输入并重新同步/提示冲突。本核心只证明锁内状态不会被过时写入覆盖。

## 验证

运行 `../webview2-paste-transaction-tests/run.ps1`。它使用仓库已有 .NET 8 SDK，所有构建和报告写入 `test-output/webview2-paste-transaction-tests/`；无 PackageReference，NuGet 源为空，不安装组件。

测试覆盖实际 12/24 MiB ±1 UTF-8 字节、全部宿主标签、Unicode、准备不修改、候选替换、各版本字段、A→B→A、未访问标签增长、开关标签、路径/导航/交互失效、旧 change、取消/过期/unknown、终态与 payload 保留、丢响应后的状态查询、32 路重复提交、100 次输入竞态和 100 次取消竞态。报告含案例、断言总数及核心/测试/脚本 SHA-256，重跑后以最新报告为准。

资源回归包含四个废弃票据后的立即新 prepare、各生命周期的失效 payload 回收、全生命周期/同文本/ABA/近限字节缓存的独立重算对照，以及满 24 MiB ASCII/CJK 会话中 32 次 64 字符小编辑的确定性严格编码扫描量。报告的 `validationWorkComparisons` 同时记录实际执行的旧全量遍历与优化后核心验证工作；计数是传入严格 UTF-8 验证的 UTF-16 code units，不包括散列编码、NUL 查找，也不是耗时、分配量或进程内存成绩。保存基线的 240 MiB UTF-8 等价上界未由这次优化解决。

这里只能声明该纯核心的测试结果。完整产品构建、Electron/WebView2 回归、真实系统剪贴板和产品发布验收不能由这些结果替代。
