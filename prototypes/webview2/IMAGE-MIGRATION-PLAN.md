## 0.8 implemented update
JPEG EXIF orientations 1-8 are now normalized under unchanged input/output and pixel budgets. Protocol/import all eight and four exports for 6/8 passed independent tests (see VALIDATION.md). This supersedes historical non-1-orientation rejection below. PNG eXIf, ICC color fidelity, animation and other formats are still outside this stage. Paste focus protection is implemented; system clipboard and native clipboard menu parity are not claimed.

# 图片迁移实施状态（原型0.6.0）

记录日期2026-11-09。下方保留历史设计建议，实际限额/API以代码、README和本节为准，不把原计划当验收证明。

A受限协议已通过9项回归：文档id/pathGeneration授权、逐段解码、祖先reparse+最终读取句柄、no-store/nosniff、静态PNG/JPEG清洗。32个不同1MP图全成功，队列1.184s、bootstrap4.1ms，仅此合成样本。后台单GDI工作、64个待请求、30秒超时，无无界缓存。

B真实原生选择器取消/PNG导入/保存引用已验收；跨目录SaveAs告警默认No，取消后目标不存在。目录test-output/webview2/image-native/native-report.json。

C字节base64有界导入、原生File图片token、mixed整批拒绝及编辑undo保护9组回归通过（webview2-image-input-1794234297140）。OS真实剪贴板/Explorer物理手势不算已验收。

D最终四格式双图通过，Word百分号文件名缺图已修复并真实DOCX验证2个media/关系/drawing。详细最终证据与未验收边界见下方及VALIDATION。

限制：静态PNG/RGB灰度JPEG，单输入/输出4MiB、边4096/16MP，导入20张/16MiB/32MP；EXIF非默认方向拒、ICC剥离不保证色彩保真、无动画/CMYK/其他格式。解码执行中的native GDI不可强杀，取消后禁止落盘。恶意本机并发目录替换仍非完全防护。跨目录不复制附件，孤立附件不自动删除。

## 历史设计依据

# WebView2 图片迁移计划

记录日期：2026-11-09。本文件为源码研究形成的计划，不代表功能或测试已完成。行号基于研究时源码，后续请结合符号定位。

## 现状证据

- 稳定版 `src/main.js:68` 的 `setupProtocol()` 以 `mddoc://doc/{documentId}/relative` 绑定文档目录；`src/file-utils.js:15–25` 的 `imagePath()` 检查相对路径、真实路径边界、格式扩展名及24 MiB大小。检查与读取之间存在TOCTOU窗口。
- `src/main.js:57–64` 的 `writeImage()` 解码转PNG，归档到 `<文档名>.assets`，随机名称、wx防覆盖；尚无像素、输出大小及批次累计预算。
- `src/main.js:87–88` 导入/选择接口绑定活动文档，未保存禁用；`src/ui/renderer.js:89,111,118–119` 为字节导入、选择、粘贴和拖拽入口。
- 原型 `Program.cs:42` 只放行静态资源清单；`Safe():54` 虽给出doc图片URL，图片读取尚未实现，不能只接drop导致断图。
- 原型 `bridge.js:17–19` 使用JSON，不能直接搬Electron的Uint8Array IPC；`Program.cs:67` 超过40 MiB消息直接返回，需前置预算及明确错误/超时，不能单纯扩大上限。
- 稳定版 `src/main.js:47–49` 有跨目录Save As附件告警，原型 `Program.cs:94` 的 `Save()` 尚无对应保护。
- `HostPersistence.cs` 的 `InitializePersistence()` 恢复为无路径Untitled，恢复文本不得隐式恢复目录权限。

## 分阶段范围

### A：受限读取与Save As保护

先支持已授权保存文档的相对PNG/JPEG读取，暂不启用导入；其他格式逐个验证后开放。禁止SVG、HTML及远程读取。关闭文档撤销能力，跨目录Save As明确告警/允许取消或安全阻断，不承诺自动搬附件。

### B：原生选择图片

原生选择器授权源文件，宿主有界读取、验证、转PNG、安全归档，返回相对Markdown并支持撤销。不开放renderer任意路径IPC。这是首个端到端闭环。

### C：拖拽和粘贴

复用B的验证与归档。粘贴传有界图像字节，文件拖拽使用经验证的原生File能力。Markdown与图片混合拖入保持Markdown优先，不把图片插入新活动标签。处理忙碌、切标签及Save As竞态。

### D：导出

逐项验证HTML/PDF/PNG/Word。`src/ui/renderer.js:91–94` 转换data URL；`ExportContent.cs:17,51–61` 限制PNG与整体导出预算；`word-build.js:15–16` 仍将图片替换为alt文字，需要独立实现。编辑器能显示不等于导出支持。

## 最小安全闭环

### 文档授权与路径

- 宿主持有 `docId → 授权路径/目录 + pathGeneration`，renderer只提供相对引用或字节。docId不是秘密，不能替代路径验证。
- 只接受GET、准确doc authority、合法且仍打开的docId，拒绝用户名、端口及不支持的query。URL只在一个明确位置解码，处理双编码/编码分隔符歧义。
- 拒绝absolute、盘符、UNC/device、ADS冒号、NUL、目录逃逸。GetFullPath后按路径组件边界比较，不用字符串前缀。正常Unicode、空格、#、%必须回归。
- 沿用固定本地盘限制，检查root、父目录、目标的reparse point并拒绝目录目标。打开后最终句柄路径校验可减少TOCTOU；仅NoLinks后File.OpenRead不能宣称抗本地并发替换。
- 关闭撤销，Save As成功更换目录/代次，旧异步请求失效。响应采用准确MIME、nosniff和Cache-Control: no-store。

### 格式和预算建议，尚未实现

- 不信任扩展名/MIME，解码前有界读取头部并检查尺寸，随后真实解码；拒绝伪装、截断、主动内容。
- 可从单图4 MiB、每边4096、单图16 MP、每批32 MP、最多20张起步。这些是候选值，不是已实现导入限制。参考ExportContent现有PNG预算，但其输出未单独限额，抽取时必须补齐。
- 另限累计输入、累计输出、单图编码输出、JSON长度及帧数；逐张串行释放bitmap。动画初期拒绝或明确仅首帧，不能静默丢动画。
- 粘贴采用显式有界base64或明确二进制通道，编码前后双重校验；避免数值数组/typed-array对象膨胀。选定解码器后验证格式支持及异常/资源行为。

### 归档与一致性

- 目录由宿主根据文档名生成，源名称仅用于转义alt，不作为路径。随机PNG名称，同目录唯一temp、完整写入flush、无覆盖rename；撞名重试，不能覆盖附件。
- 建目录前后、提交前复验；失败只清理本次temp。先验证整批再落盘，或明确返回成功项和逐项错误，避免部分落盘后仅抛异常。
- 捕获docId和pathGeneration，锁编辑/切换，flush最后输入并记录历史边界；对话框/异步读取后重验文档存在、活动及代次。
- 未保存及恢复Untitled在宿主/UI禁用，拒绝前不建目录。取消不写入、不改dirty。undo只撤销引用，不删除磁盘附件。

### Save As

跨目录存在本地相对引用时告警并允许取消，或安全阻断；不能只匹配 `![` 漏掉引用式/HTML图片。同目录改名可保留旧assets引用。自动迁移另设阶段：仅复制实际引用且通过验证的文件，不覆盖，改写引用后最后提交Markdown；不递归搬目录。导入与Save As不能交叉写旧目录。

### 输入权限区别

- 选择：原生对话框授权所选源文件，由宿主直接读取，拒绝renderer路径替代。
- 文件拖拽：使用postMessageWithAdditionalObjects / CoreWebView2File.Path；验证当前Runtime的synthetic File、伪造name/path/getter和普通对象不能产生任意路径能力。isTrusted仅是UI过滤，不是宿主安全边界。
- 粘贴：图像字节通常无磁盘路径，不猜路径，不申请长期剪贴板权限；写入受doc目录与配额约束。

## 测试矩阵

1. 路径：Unicode/空格/#/%；编码穿越、UNC/device、ADS、absolute、目录、各层reparse及检查后替换。
2. 能力：错误/关闭docId、跨标签、导航、无路径恢复、Save As代次、旧token和缓存。
3. 图像：正常PNG/JPEG、伪格式、SVG伪装、损坏/截断、零尺寸、超边长/像素、多帧、输出膨胀及所有预算边界。
4. 写入：只读、磁盘不足、目录被文件占用、撞名、temp残留、部分失败、保留已有文件。
5. 编辑：rich/source最后输入、独立undo/redo、dirty、取消、导入期间切换/关闭/另存、恢复后先保存再导入。
6. 分流：纯图片、纯Markdown、混合拖入、合成事件、不支持格式、忙碌和连续拖入。
7. 展示：保存重开、整体移动MD与assets、同目录/跨目录Save As、缺图不联网。
8. 导出：HTML/PDF/PNG/Word实际内容和视觉检查；明确整体8 MiB及现有PNG预算。
9. 性能：隔离数据目录比较启动、空闲CPU/内存、连续导入、峰值解码及关闭释放；不得引入无界缓存。

## 未完成项

未执行运行时、GUI或图像解码测试。预算与格式待选定，原生File转换需安全回归。TOCTOU风险必须按实际句柄验证或其他措施如实说明，不能以多次路径检查宣称完全解决。
## 0.6.0 最终验收（2026-11-09）

PNG/JPEG实验闭环已通过，不代表稳定版全部图片格式迁移完成。最终Debug/Profile/Release锁定构建成功，主逻辑随后冻结。

- D实际双图HTML/PDF/PNG/Word：test-output/webview2-image-export-1794234673157/report.json。中文空格#100%文件名Word缺图已修，最终DOCX有2个media、2个image关系、2个drawing；四格式实际内容与视觉核验通过。
- A协议9组：test-output/webview2-image-1794234689515/report.json。32个不同1MP文件全200，队列1.210s、bootstrap4.5ms，仅该合成样本，不是一般性能保证。
- C输入10组：test-output/webview2-image-input-1794234698690/report.json。部分成功引用保留、失败告警不被覆盖，8种raw负测含16MiB批预算；编辑/undo及Markdown混合拒绝通过。
- 核心9项与四导出：test-output/webview2-regression-1794234714110/report.json。
- 原生选择PNG/取消/保存/跨目录SaveAs默认No取消：test-output/webview2/image-native/native-report.json。
- 纯ImageCodec28项、HTML55项、Word25恶意包及有效图片包/清洗、前端适配回归通过。

当前只支持静态PNG与RGB/灰度JPEG。单图输入/输出4MiB、4096边/16MP，批20张/16MiB/32MP；拒绝APNG/GIF/SVG/CMYK/多图JPEG、PNG eXIf、JPEG非1 EXIF方向，需先归正。ICC等元数据剥离不保证色彩管理保真。JPEG结构校验+GDI绘制并非独立完整熵码校验器；progressive正向fixture尚未验收。

仍未验收：真实OS剪贴板粘贴、Explorer物理拖动、原生多选部分失败、解码执行中关闭的原生竞态、跨目录SaveAs选择Yes、恶意本机目录并发替换。合成ClipboardEvent/CDP native File不等同物理动作。跨目录不复制附件；撤销不删附件，可能留下孤立PNG。Word桌面程序视觉排版仍未验收。

原型0.6.0不是稳定版完全替代。后续按FEATURE-PARITY继续其余图片格式/方向与色彩策略、原生边界验收及受支持.NET LTS迁移。正式Home dist0.3.2保留，旧原型包/证书不动；阶段提交/push由父线程统一执行。
