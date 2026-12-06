# IR 纯文本 / Markdown 安全粘贴事务设计草案

当前阶段（记录日期 2026-11-10）：已实现并验证未接入产品的单段落 IR 粘贴候选构造器与稳定版差分测试。当前产品仍仅在 source/search 采用已实现的纯文本预检；任何候选模块的通过结果都不表示 IR 粘贴事务已经上线或全部原生输入验收完成。

用户已认可单文档 12 MiB、会话 24 MiB 的现有限额并要求继续后续工作。这不等于三个最终原生剪贴板容量场景已通过；准确的未完成、真实 12 MiB 拒绝观察、观测器失败与历史超时保留在 VALIDATION.md。不能再把旧“必须先完成 0.11 才能设计下一项”的排期当作当前阻碍。

安全限制继续有效：先前 SetClipboardData 拒绝未解决，不重试、清空或换 API 绕过。后来用户允许只读核对剪贴板，但本阶段独立模块与合成差分测试不需要系统剪贴板。进程查询 Get-CimInstance 也曾拒绝，不能用别的路径绕过该拒绝。中文化阶段 ab29a26f7dbd8db0b12782d7b7789eba7f076aab 已在用户明确批准后推送，并核实远端 main 哈希一致；本阶段独立实验代码未混入该提交。

## 目标与非目标

在不先修改正文再回滚的前提下，保留稳定版 IR 对纯文本 / Markdown 的语义，粘贴前验证完整候选 Markdown 的 12 MiB 文档和 24 MiB 会话 UTF-8 预算，成功产生一次应用自有 Undo。拒绝操作不得改变正文、历史或 dirty 状态。

本草案不实现 HTML、图片、RTF/VML 或外部文件粘贴，不把混合格式静默降为纯文本，不新增 renderer 任意剪贴板读取、通用 CDP 或无手势 ClipboardRead 权限。普通键盘与显式原生“粘贴文本”菜单的范围必须分别说明。

## 当前源码依据

以下行号是撰写时源码定位，后续修改应重新核对函数与条件，不只依赖行号。

- `src/main.js:151`：稳定 Electron 菜单采用 `role:'paste'`；普通 CtrlV/ShiftInsert 由浏览器产生 paste 事件。
- `src/ui/renderer.js:118`：capture 监听优先接管含 image/* 文件的粘贴。不能以 Vditor 内部 HTML 优先分支概括应用整体格式顺序。
- `prototypes/webview2/menu-selection.js` 的普通 `paste` capture 分支：仅精确 text/plain、无文件且目标为 source/search 时接管。现有 `commitPaste` 验证目标、文档与会话预算，不支持 rich Range。
- `node_modules/vditor/src/ts/ir/index.ts:79–98`：复制选区经 VditorIRDOM2Md 输出 Markdown，清空 HTML；不能用 Range.toString 替代。
- `node_modules/vditor/src/ts/util/fixBrowserBehavior.ts:1391+`：paste 依赖当前编辑器和全局选区；读取 HTML/plain/files，执行上下文分支。
- 同文件 `1510`：Lute.Sanitize；`1520–1548`：代码上下文 / 代码检测分支。
- 同文件 `1553,1565`：异步 processVMLImage 后插入 HTML，入口校验不足以保护异步提交。
- 同文件 `1603–1620`：纯文本非空分支；选中文字后粘合法 URL 会生成 Markdown 链接；IR 经 Md2VditorIRDOM 与 Sanitize，不是字面替换。普通纯空白分支可能不插入，不能套用 source 文本框语义。
- 同文件 `1630+`：SpinVditorIRDOM 重写当前块，再恢复光标、处理预览。
- `node_modules/vditor/src/ts/util/selection.ts:242+` 的 insertHTML：单 P 去壳并 trim；先 execCommand(delete) 删除选区；块元素可能插在当前块后，列表有特殊拼接；不是一般 Range 替换。
- `src/ui/renderer.js:6,10–13,21–23`：setRichValue、选区捕获/恢复、captureEdit、historyStep/installHistory。恢复选区包含容错截断，不能直接充当严格事务定位验证。
- `src/ui/renderer.js:66–67`：run 会锁编辑器；insert 使用当前选区，不应由迟到事务无条件调用。
- `src/ui/document-history.js:21`：部分短插入可合并；粘贴必须显式前后 boundary。
- `prototypes/webview2/Program.cs:22,89`：host 的单文档 12 MiB / 会话 24 MiB UTF-8 限额。DOM 修改后才被 host 拒收不是预提交保障。

不得直接编辑 node_modules 或生成的 vendor 包。若需要适配固定 Vditor 实现，应通过可审核、版本/哈希校验且失败关闭的构建适配器，并保留差分回归。

## 建议分阶段范围

### 阶段 A：受限 IR 行内上下文

先仅支持顶层普通段落内、非代码/表格/列表/预览/语法标记区域的准确选区，并要求转换产物仍属于已实现的行内集合。保留纯 Markdown 转换、清理与选中 URL 形成链接的语义。纯空白明确按稳定 IR 对照结果处理。

代码、表格、跨块、多块 Markdown、列表和无法证明映射正确的情况，在取得事件所有权前完全保留既有产品路径，不新增拦截或暂不支持弹窗。不得自动改成字面插入或移动光标至段尾。若发现即使该子集也无法准确复刻，继续保持 IR 安全粘贴未开放，而不是缩减验证。

### 阶段 B：上下文逐类扩展

按代码块/行内代码、表格、列表、跨段落分别实现及对照稳定版。每类必须证明转换、拼接、规范化、光标与应用 Undo 语义。不能用普通段落样本通过替代这些回归。

### 阶段 C：其他格式

HTML 清理、图片归档、图文混合及 Word RTF/VML 另立事务范围与验收。格式优先级和不支持提示必须显式，不静默丢弃丰富内容。

## 可实现的事务结构

### 1. capture：不可变快照

真实 paste 事件必须先同步判定路由：未覆盖格式、上下文及实验资源范围为 passThrough，完全不干预原事件；只有完整确认支持并取得事件所有权后才阻止默认编辑。已接管后的完整预算失败、非法 Unicode、陈旧快照或宿主拒绝为 reject，不能重新播放旧 Vditor 路径。不得 preventDefault 后等待异步结果再声称回退。保存一次性 token、文档对象/ID、revision、模式、目标元素、选区方向、原 Markdown 及必要 IR 树快照。先限制输入字节、树节点数、序列化大小再复制/解析。

快照与 host 预算应绑定版本。用户输入、选区移动、切标签、切模式、关闭、失焦、导航、IME 状态变化或超时使事务失效。不得在失效后重新定位“最接近”选区。

普通浏览器 paste 的 clipboardData 是事件提供的快照，不需要新增任意读取接口。CDP 返回不代表 paste 完成；ClipboardEvent 不包含菜单 nonce，不能靠下一次 isTrusted 事件证明属于特定菜单操作。

### 2. prepare：纯候选计算

封装纯 prepare 适配器：输入快照和有界文本，返回完整候选 Markdown、受限候选 IR、明确的前后光标/选区以及预算信息。使用相同 Lute 配置、Sanitize、合法 URL 判断和经过证明的插入规则。

候选树与活动编辑器分离，禁止访问活动全局 Selection、调用活动 document.execCommand、修改编辑器实例/共享 Lute renderer 状态或触发上传。不能先在活动 DOM 插入再取 Markdown 检查。

不能简单把现有 paste 放进隐藏 div：它依赖全局 document、Selection、编辑器状态、定时器和异步转换。若选择完整复用旧流程，需要独立 document realm 的暂存编辑器，隔离焦点、全局选区、网络、定时器、历史及预览副作用。这是另一种较重的实现路线，不是现成能力。

### 3. validate：最终结果与定位

- 计算完整替换后的 Markdown UTF-8 字节数，而非只计算输入长度或 UTF-16 length。
- 文档不超过 12 MiB，会话总量不超过 24 MiB。其他文档预算和候选结果使用一致版本；提交前 host 独立重验，避免其他事务抢占预算。
- HTML/Markdown 转换可能膨胀。候选 IR 重新序列化必须与批准的候选 Markdown 一致；转换循环不稳定则拒绝，不重复转换直到碰巧通过。
- 不限制或截断选区来“修复”越界。树路径仅可定位严格同构快照；重渲染、Spin、预览或标记节点变化后路径不是可靠的文本映射。
- 候选光标/方向无法准确定位即拒绝，不使用现有 restoreSelection 的 clamp/catch fallback 作为验收依据。
- 限制转换输入、节点、深度、输出和时间。同步 Lute 调用不能靠 Promise 超时中止；需要独立可终止执行上下文才能声称硬计算时限。具体预算参数须测量后确定，不把建议数值写成已实现保障。

### 4. commit：一次原子应用

最后核验原文、文档/revision、模式、目标、选区及 token。全部通过后才消费一次 token、提交已准备的内容；不要重新运行另一遍可能产生不同结果的粘贴逻辑。

禁止重复输入回调造成多次历史记录。显式 history.boundary，记录前后内容/选区一次，更新 renderedText、dirty、缓存、outline 和视图，然后再结束 boundary。一次 Undo 恢复前态，一次 Redo 恢复后态。

活动 DOM 更新可能抛错，必须在设计中明确提交原语及异常处理；“预先计算完成”本身不能证明 DOM 替换永不失败。至少避免删除旧正文后再进行可能失败的转换或异步步骤。不采用“先改后回滚”作为正常超限/取消处理。

## 必要回归矩阵

1. 内容：中文、emoji、组合字符、CRLF/LF、纯空白、空字符串、合法/非法 URL、Markdown 字符、代码围栏。
2. 选区：折叠/正向/反向，段首/中间/尾，格式边界、标记、代码、表格、列表、跨块；每类与稳定 Electron 的独立合成夹具对比。
3. 预算：输入上限、转换膨胀、最终文档与会话上限各 ±1 UTF-8 字节，多标签总量，转换输出不稳定。
4. 并发：prepare 延迟期间输入、移动选区、切标签、切模式、关闭、重复粘贴、菜单/CtrlV/ShiftInsert 交错、IME，全部迟到结果不得修改新目标。
5. 状态：成功只有一条自有历史；Undo/Redo 恢复内容与选择。拒绝时正文、历史、dirty、焦点不变；不得靠撤销掩盖中间改动。
6. 资源：大但合法输入耗时/峰值内存，超时是否真的停止计算，候选树与事件监听释放，无网络/上传/用户路径读取。
7. 格式：混合 HTML/图片不走纯文本路径；显式纯文本菜单与普通粘贴的差别可见，不宣称尚未支持的对等能力。

## 当前限制和接续要求

本草案只提出实现路线，没有编写或验证 IR 事务，也没有证明完整选区映射可行。普通键盘路径保留旧行为不等于取得同等安全保护。现有纯文本菜单/source/search结果不能外推到 IR。

跨电脑接续先确认当前 commit、锁定依赖与实际源码，再选择阶段 A 子集或独立暂存编辑器路线。按用户最新要求独立推进 IR 合成对照，同时继续保留 0.11 三项最终原生容量验收未完成的事实。使用独立测试文档/数据目录，本阶段不操作系统剪贴板；未来真实输入验收必须单独取得所需授权并准确记录，不能把合成差分结果冒充原生输入。不要因窗口工具挂起而改变系统安全设置。


## 本轮独立模块交付边界

- 只交付候选准备与独立合成对照，不新增事件拦截器、不改现有 IR/HTML/图片粘贴路由，也不扩展原生粘贴菜单。
- 只有证明与锁定稳定 Vditor 语义相同的单普通段落子集才能标为支持；其余情况返回明确未支持，实际产品仍走原有路径。
- 对照覆盖原文、候选 Markdown、精确选区、Unicode、最终文档/全标签预算以及失败不改输入。测试不能调用候选算法自身生成预期值。
- 未接入模块无法证明实际产品的一次 Undo/Redo、生命周期竞态或原生键盘行为；这些属于后续接入阶段，须另行验收。


## 独立候选模块首轮交付（记录日期 2026-11-10 UTC）

已实现 ir-paste-candidate.js 与 ir-paste-candidate-test.js，尚未接入应用。审查修正后冻结源码最终报告：test-output/ir-paste-candidate-1794291781120/report.json。19 个受支持夹具与稳定 Vditor 的完整 Markdown、规范化 DOM 后精确光标节点路径/偏移和光标前后文本一致；28 项明确拒绝；10 项 UTF-8、预算及标签清单断言通过，0 失败、0 外网请求。协调者另核对报告中的四份源码/依赖 SHA256 均与当前文件一致。

受支持范围比阶段 A 的远期目标更窄：快照须为严格普通纯文本段落组成的文档，选区仅在其中一个段落的单 Text 节点内；输入可构造已验证行内 Markdown，以及选中文字后粘贴 HTTP(S) URL。自动链接等差异未解决，返回明确未支持；早先失败报告保留。产品并未拦截这些未支持场景，仍保留原路径，因此不以拒绝现有功能换取测试通过。

输入 128 KiB、完整 IR 2 MiB、解析后节点 20,000 上限是实验范围。独立 budget() 的 12/24 MiB 精确边界通过不等于大文档完整 prepare 的端到端近限验收；2 MiB IR 上限继续适用。转换后的检查也不是同步计算硬超时或峰值内存保证。实际产品提交、Undo/Redo、revision/失焦竞态、WebView2 和真实系统剪贴板未由此矩阵验证。详细 API、差异和重跑命令见 IR-PASTE-CANDIDATE.md。

## 下一阶段接入前置条件

下一步先实现不注册 IPC、不触及产品的宿主事务核心和协调器故障测试。现有 Doc 仅有 PathGeneration，缺内容 revision 与会话 revision；bridge sequence 仅是关联 ID，不是一次性事务票据。旧在途 change/flush 与候选提交必须有版本序，否则会覆盖较新内容。

宿主应从真实 docs 独立重验全部标签预算，并将 token 绑定页面、文档、路径、内容和会话版本。prepare 不改正文，commit 在同一锁内重验并只执行一次；cancel/status 明确 prepared、committed、cancelled、expired。响应丢失进入 commit-unknown，仅查询同 token，不重放原 paste，也不自动新建事务。token 不代表浏览器用户手势。宿主写入和 DOM 更新跨进程并非原子，必须单独处理应用失败和 ACK 丢失，不能把候选通过当作完整提交安全。

故障矩阵至少覆盖 A→B→A、未访问标签增长、开关标签、SaveAs、导航、IME/失焦、双 commit、过期、候选替换、乱序/丢失响应、旧 change 在途和提交期间新输入。所有未提交状态不改正文/dirty/recovery；已提交状态恰好一次。真实 DOM 和一次 Undo/Redo 仍为之后独立验收范围。

审查修正：拼接后的最终 Spin 再做元素/data-type/属性白名单，拒绝边界新形成的代码、图片、数学和原始 HTML；段首空白/空串粘贴的光标改为与稳定版相同的 nextText/0。历史失败报告保留。独立审查复核后无此实验检查点剩余阻塞。

本阶段完整基础回归：npm run build；npm test 164/164；integration-1794291487125 的 16 项；performance-budget-1794291581284 的 12 项，全部通过。无产品入口改动、无 pack、无 dist 覆盖，不声称完成产品接入或原生容量验收。

## 独立事务核心与协调器检查点（2026-11-10 UTC）

已实现未注册 IPC 的 PasteTransactionCore.cs 和未接入产品的 paste-transaction-coordinator.js。核心43组/4,659断言，协调器27组，独立复跑与复审均通过。核心报告 test-output/paste-core-final-review/report.json；源码哈希匹配。协调器最终日志 test-output/transaction-coordinator-final.log。

修复过时 prepared 票据占满名额；所有正文变更维护宿主自身严格 UTF-8 字节缓存，完整会话预算不信任调用方。24 MiB会话32次小编辑，验证扫描量ASCII从805,308,416降至2,048，CJK从268,438,912降至2,048个UTF-16 code units，仅为确定性工作量，不是耗时/峰值内存成绩。保存基线最坏240 MiB UTF-8等价文本仍保留。

协调器覆盖迟到/乱序/丢响应、取消、重复提交结果、旧版本回执、同回执字段顺序变化、提交后本地新输入、apply失败不重试。commit-unknown仅查询同票据；needs-resync不得重贴或覆盖当前输入。真实跨语言传输、DOM应用、一次Undo/Redo及冲突重同步仍未实现，不能直接接入。

最终基础回归：npm run build、npm test 164/164、integration-1794294031877的16项全部通过；隔离Debug/Release输出test-output/webview2-transaction-stage-final。菜单/焦点/bridge/中文消息合成回归通过。临时环境不可用后通过已有报告核实最终成功，未盲目重跑。没有pack或dist替换；三个原生容量验收仍未完成。

下一步先做真实C#核心与JS协调器的跨语言序列化/故障联测，再设计真实DOM与历史应用层；不改现有格式路径来换取局部通过。

## 跨语言事务联测检查点（2026-11-10 UTC）

新增独立 prototypes/webview2-paste-wire-tests：真实C#核心进程连接既有JS协调器。20组/305断言通过，编译0警告/错误，20个自有子进程正常退出；独立复跑及复审通过。报告 test-output/paste-wire-final-review/report.json 的10份源码哈希与恢复后的工作区一致。既有核心43组/4,659断言及协调器27组再次通过。

故障注入只延迟、丢弃或重排真实核心响应，不伪造成功。覆盖prepare/commit/status/cancel、丢响应同票据查询、真实响应乱序、版本和本地输入变化、过期/Unknown及一次应用。已修复测试宿主超长Kind错误回显、LF精确帧边界、零RequestId错误响应及独立Unicode负测，包含65,536字节输入输出边界。

仅新增测试目录；原核心、协调器与产品入口均未改。本轮未重复产品build/integration/pack，上一阶段产品回归单独保留。没有覆盖dist或操作剪贴板。JS响应解析依赖自有C#序列化器，不检测恶意重复键，不能称产品IPC安全验收。真实DOM/选区/Undo及冲突重同步仍未实现；三个原生容量验收仍未完成。下一步在隔离编辑器验证候选应用及Undo/Redo，不直接改真实粘贴路由。

## 隔离候选应用检查点与性能决策优先级（2026-11-10 UTC）

新增未接入产品的ir-paste-application适配器、runner及说明。真实C#核心→协调器→实际Vditor DOM→应用自有Undo/Redo，32组通过；独立复跑报告test-output/ir-paste-application-1794306605971/report.json。此前冻结报告1794306409253的9份源码与程序集哈希已核对，独立复审通过；wire前置20组/305断言通过。没有网络尝试、renderer错误，所有自有测试实例已退出。

八个正文变更案例验证精确Markdown/光标及一次Undo/Redo。反向选区、无文本变化和可能触发历史裁剪的情况在取得事件所有权前明确不接管；预算和Unicode等安全失败拒绝，不回退。部分DOM失败不回滚或重试。当前应用Undo只同步Electron宿主，不同步独立C#模型；真实生命周期epoch、跨宿主历史/冲突协调仍未接入，不能称正式迁移完成。

用户最新优先级是速度、响应与内存，而非安装包体积。暂停进一步迁移接入，下一关键里程碑是同机同文档的现有Release对照，结果用于决定是否继续迁移。旧Profile/CDP成绩不代表当前Release。最新受测WebView2产物应为test-output/webview2-transaction-stage-final/Release，不能误用旧默认Release。先取得不干扰用户的可见试测时段，做进程覆盖/观测精度pilot，再决定三次对照；不安装或改变运行时、不清缓存、不碰用户文档/剪贴板/其他窗口。

本阶段未改产品源码、没有pack/dist替换；三个原生容量验收仍未完成。本轮未重复整套产品回归，上一事务阶段证据单独保留。
