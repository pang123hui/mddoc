# IR 单段落粘贴候选实验

记录日期：2026-11-10。**独立实验模块，未接入 Electron 或 WebView2 产品。** 不安装事件监听器，不拦截任何现有粘贴路径，不包含 commit、历史或撤销逻辑。

## 文件与 API

- `ir-paste-candidate.js`：浏览器导出 `MdDocIRPasteCandidate`，Node 导出同一对象。
- `prepare(snapshot, text, Lute, document)`：只处理字符串快照，在新建 Lute 实例和无活动浏览上下文的 document 中构造；不调用活动 Selection、execCommand、剪贴板、网络、上传或共享 Lute 配置。
- `budget(snapshot, finalMarkdown)`：对完整最终 Markdown 及全部标签的字符串做精确 UTF-8 校验。
- `bytes(text)`：精确 Unicode UTF-8 字节数，拒绝 NUL 和不成对代理项。

snapshot 字段：

- `formats` 必须严格为 `['text/plain']`，`fileCount` 必须为 0。
- `ir`、`markdown`：同一时刻完整 IR 与其规范化 Markdown；不一致时拒绝。
- `paragraph`：直接根级 P 的整数索引。
- `selection: {anchor, focus}`：目标唯一 Text 节点的 UTF-16 偏移，保留正向/反向原选区；禁止越界或切开代理对，不做 clamp。
- `activeId`、`expectedTabIds`、`tabs: [{id, markdown}]`：包括未访问标签的完整清单。ID 是 1–128 字符字符串；禁止缺失、重复和超过 20 个标签。

成功返回 `status: 'prepared'`、完整 `markdown`、无 wbr 的 `ir`、`caret: {paragraph, nodePath, offset}`、`beforeSelection`、精确 documentBytes/sessionBytes，以及用于实验对照的 spinInput。caret 是最终规范化树内的实际节点路径/偏移，不是按文本位置猜测，元素后边界不会被搬到格式标记内部。拒绝返回 `status: 'unsupported'` 和明确 reason；不返回可提交候选，也不改调用方快照。

## 严格支持子集

整个输入 IR 仅允许直接根级普通 P，每个 P 只有一个 Text 子节点，只允许 data-block 属性。目标不得有代码、链接、格式标记、预览、列表、嵌套或任意其他属性。其余段落保持原样，并对完整输出作对照。

已验证：中文/emoji/组合字符；段首、中间、末尾；正向/反向/整段替换；普通文字、粗体、强调、反斜杠转义；CRLF 行内换行；单段去壳和 innerHTML.trim；空串/全空白跳过插入并收拢到原选区起点；选中文字后粘贴有效 HTTP(S) URL 的链接语义。输出必须保持一次 Spin 后的 Markdown 往返稳定。

新 Lute 仅设置本子集需要的 autoSpace=false、fixTermTypo=false、gfmAutoLink=true 和本地无上传 renderLinkDest。**不是完整复制应用 setLute 配置的通用实现。** 输入包含冒号但不属于已证明的选中 HTTP(S) URL、隐式 email/www 自动链接、其他链接方案均拒绝。带冒号的原目标也拒绝。

最终 Spin 后再次校验元素、data-type、class 及其他属性白名单；代码、数学、图片、HTML、预览和未知属性不能通过原文与粘贴片段的边界拼接进入候选。最终 Text 含 `<` 也保守拒绝，避免 IR 虽为转义文本但序列化成原始 HTML Markdown。段首空串/全空白还单独验证 nextText/0 caret，与元素前边界区分。

## 拒绝矩阵

- `unsupported-clipboard-formats`：HTML/RTF/图片/文件混合或格式清单不精确。
- `document-not-plain-paragraphs` / `selection-not-plain-paragraph`：现有文档或目标超出上述结构、恶意 script/on* 属性。
- `invalid-paragraph-index` / `selection-out-of-range` / `invalid-unicode` / `nul-character`：非法定位或文本。
- `autolink-unproven` / `target-autolink-unproven` / `selected-link-scheme-unproven`：未证明的自动链接、目标含冒号、危险或未支持方案。
- `post-spin-unsupported-markup`：拼接后 Spin 新生成不支持的元素、data-type、属性或含 `<` 的文本。
- `raw-html-unproven`：含 `<` 的输入；不尝试将 HTML 降级后继续。
- `not-single-paragraph-input` / `unsupported-inline-markup`：多段、标题、列表、代码、图片及其他未支持格式。
- `conversion-input-budget` / `conversion-output-budget` / `node-budget`：转换边界。
- `document-budget` / `session-budget` / `existing-document-budget` / `incomplete-tab-manifest` / `invalid-tab-id`：容量或标签清单错误。
- `active-snapshot-mismatch` / `noncanonical-snapshot` / `spin-selection-unproven` / `unstable-roundtrip`：快照、定位或转换不能证明一致。

## 资源和信任边界

- 完整最终 Markdown：每文档 12 MiB；全部标签合计 24 MiB；包含未访问标签。不是只量粘贴字符串。
- 实验转换输入 128 KiB，输入/中间/最终 IR 各 2 MiB，解析后每棵树最多 20,000 节点。
- 输出限额在同步转换返回后检查，节点限额在 detached DOM 解析后检查。因此这些是有界输入和拒绝策略，**不是硬同步超时、可中断执行或硬峰值内存上限**。未测近限实际转换的耗时/峰值内存。
- 2 MiB IR 上限意味着 prepare **不覆盖实际接近 12 MiB 的大纯文本文档**。budget() 的 12 MiB 边界测试不能代替完整 prepare 近限验收。
- 未来调用方必须提供宿主完整、有版本、同一时刻的清单。该实验只能校验给定清单自洽，不能证明调用方没有同时漏掉 expectedTabIds 和 tabs 中的同一标签。
- 快照预期来自应用捕获，但 renderer 仍不可信。结构校验不能替代未来宿主重验、版本/token 校验、格式来源和提交授权。没有 stale/cancel/IME/focus-race/原子提交保证。

## 最终验证

命令（仓库根目录）：

```text
node --check prototypes/webview2/ir-paste-candidate.js
node --check prototypes/webview2/ir-paste-candidate-test.js
node prototypes/webview2/ir-paste-candidate-test.js
```

最终报告：`test-output/ir-paste-candidate-1794291781120/report.json`。

- 19 个 supported 夹具：完整 Markdown、归一化后 caret 节点路径和 offset、caret 左右文本均与**实际稳定 Vditor 合成 paste**独立比较一致。
- 28 个 unsupported 夹具：严格比较明确拒绝理由；不计入语义支持通过数。每个应支持的夹具必须 prepared，不能全部拒绝来获得退出 0。
- 10 个独立 budget/Unicode/清单断言通过：12 MiB 正好及 +1、24 MiB 正好及未访问第三标签 +1、缺 ID/重复 ID/超标签数等。
- prepare 另有真实转换后的会话 24 MiB 正好及 +1 夹具，确保中文/emoji 转换后的完整结果决定预算。
- 输入、活动 IR、完整原文、Selection 不变；共享 Lute SetJSRenderers 调用数为 0；外网请求尝试为 0。
- 输出膨胀、节点上限、NUL、恶意 snapshot、混合格式、原始 HTML、非法/分割代理对选择均有拒绝测试。
- 最终 0 failed，进程退出 0。源码此后未修改。独立测试数据放在自己的 test-output 目录；仅关闭自己创建的隐藏 Electron 实例，未操作用户原窗口或系统剪贴板。

测试 oracle 是稳定产品的 ClipboardEvent 处理器，不是候选算法重算的期望值。对照还记录真实 Spin 输入及实际应用 markdown options。它不是原生剪贴板、原生键盘、WebView2 控件容量、历史/Undo/Redo 或产品接入测试；三项原生容量测试仍未完成。协调线程另行完成 build、164 项单元测试、integration（报告 1794291487125）和 performance-budget（报告 1794291581284）。这些不代替本模块的合成对照，也不表示原生 IR 安全粘贴接入完成。本阶段没有 pack 或 dist 交付。

### 保留的早期失败

早期测试发现并修正序列化合并 Text 节点导致 caret 错位；之后通过真实节点路径/offset严格验收。自动链接存在实际语义差异，**未宣称修复**：在报告 `1794290711075` 中，invalid URL 的 Spin 输入相同，默认专用 Lute 输出却含 `ttps://%E2%80%B8ef`；无选区 URL 也与稳定结果不同。当前明确 unsupported，并保留失败报告。中间扩展测试还发现非法段落 fixture 错取 firstChild 和危险方案拒绝理由不一致，已修测试定位及显式拒绝，再完整复跑。历史报告不删除，不把早期失败改写成通过。

### 审查追加回归

初版遗漏最终 Spin 的结构白名单：原文 `` `x `` 加反引号会形成 code，原文 `![x](` 加 `a)` 或 `//example.com/a)` 会形成图片；`$x` 加 `$` 会形成数学节点。已在最终 Spin 后、提取 caret 前严格拒绝，不扩大产品路径。新增五个边界构造拒绝夹具以及段首空串/全空白两个支持夹具，完整重新运行，19 supported / 28 unsupported / 10 budget，0 failed、0 网络尝试。

中间报告 `1794291693314` 保留：raw HTML 拼接夹具在 IR 中仍为转义文本，但最终 Markdown 为 `<img src=a>`；虽然与稳定版相同，仍超出保守实验范围，现明确拒绝。旧报告 `1794291097092` 仅代表修订前矩阵，不是当前源码验收。

### 最终 SHA-256

- candidate：`d3c2f5b55532e05ad974fef60ef00b77aa0ba590f37550ba34ae1f7586a2994a`
- runner：`ef3908b79abfd921db83f6abd076c5d87e2dba38cffd3912765ad5e86015fe6f`
- 实际 vendor Vditor：`a34bd53a4d98e1424e8da6df8b9c3bed36b6b3c4d8dbf9c5381a9baa0e710d46`
- 实际 vendor Lute：`3a5be2b1470a4cd35c280514d6bf05b7c72762e8484460932f73c8b142696ec2`

只新增实验模块、runner 和本说明。无 node_modules/vendor/产品入口修改，无 commit 或 push。
