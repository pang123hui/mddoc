# MdDoc 开发协作指南

当前跨电脑接续入口为 `HANDOFF.md`；`0.3.39` 及更早的历史交接已归档至 `docs/archive/HANDOFF_HISTORY.md`（早先的 `HANDOFF_HOME_0.3.7.md`/`0.3.8.md` 已移除，需要时从 Git 历史查阅），历史记录不能替代当前版本及验收边界。

## 目标与范围

保持 Windows x64、便携、离线、单栏即时渲染、源码切换及本地文档/图片的产品方向。不要宣称完整 Typora 兼容。新增限制同步到 README。构建请求不授权提交、推送、发布、安装系统软件或变更签名证书，未经明确要求不要执行这些操作。

## 长期性能目标

低资源占用、轻量、打开快是用户明确的持续产品目标。新增功能及维护已有功能都要遵守，不能只增加能力而忽略启动、内存、空闲 CPU、安装包体积及长文响应。先记录可复现基线，再按证据优化，并以相同场景前后对比和功能回归防退化。保持离线、安全边界及数据完整性，不为性能移除已有能力。区分新进程/新数据目录启动与真正冷磁盘缓存；区分聚合工作集和私有提交内存，明确 Electron 固定成本及未解决限制。

## 架构

- `src/main.js`：Electron 窗口、菜单、IPC、文档状态、文件对话框、恢复/偏好、本地协议、图片归档、HTML/PDF/PNG 导出。
- `src/preload.js`：以 `contextBridge` 暴露精简 `desktop` API。
- `src/ui/renderer.js`：Vditor IR、源码 textarea、编辑状态同步、大纲、主题、图片交互、DOMPurify 清理、导出内容准备。
- `src/ui/index.html`、`style.css`：界面、CSP 与样式。
- `src/ui/code-copy.js`：通过 Vditor 官方 renderMenu 回调为编辑器与提示块生成的复制控件绑定可信事件；临时选区放在编辑器外，复制后恢复焦点与方向选区。不放宽 CSP、不添加剪贴板 IPC；`npm run test:code-copy` 和 `npm run test:code-copy-dense` 在写入边界隔离，不能冒充系统剪贴板验收。
- `src/ui/document-history.js`：每标签有容量限制的 Markdown 增量历史。多标签复用单编辑器，不保留每标签 DOM；切换/关闭/保存必须同步最后输入并防止异步串写，源码与富文本共用逻辑文本。
- `src/ui/document-search.js`：UI使用分页Uint32起止偏移索引，保留精确总数与UTF-16定位；公开findMatches兼容接口仍返回对象数组，不能误用于大文档UI。关闭/切换时解除旧索引引用。替换先流式预算、再走`src/edit-capacity.js`只读编码/会话预检及renderer状态复核，最终change/save守卫不可移除，不称跨进程事务。改动运行`node test/search-dense.electron.js`、`node test/replace-capacity.electron.js`及搜索历史回归；索引微基准`node test/search-index-benchmark.js`必须计入ArrayBuffer，不能当整应用内存或系统输入成绩。
- `src/ui/viewport-layout.js`：仅大文档延后已知屏外块的布局，保留完整DOM。数字CSS局部邻域不修改编辑内容；全局导航、选区、标签阅读锚点与撤销视图必须真实键盘/几何对照。活动锚点缓存仅一项、重建释放，历史只存有界纯数据；输入快照不得新增同步几何读取。不得把延后屏外布局称为全部布局完成，也不得把单次诊断当正式三次性能成绩。
- `src/ui/serialization-cache.js`：每个活动 Lute 实例只保留完全相同 HTML 的一次转换结果，输入+输出总字符数有限额；Set/Put 配置修改及文档重建必须失效，不可用有碰撞哈希或忽略真实编辑来换性能。
- `src/ui/table-layout.js`、`table.css`：有上限的内容采样与列宽；编辑器和 HTML/PDF/PNG、Word 导出共享比例规则，边界列数须保留全部内容。
- `src/ui/help.js`、`help.css`：纯文本离线帮助与版本分组，不插入上游 HTML；升级记录与大体积许可数据按需分别读取。
- `src/copy-document.js`：有界文档与本地图片快照，仅写主进程目录选择框指定父目录下的新副本；禁止覆盖/合并，失败仅回收验证为自建且未被改动的内容。回归 `npm run test:copy-document`。
- 提示块图片预览只在独立 DOMPurify 实例中允许当前文档的 IMG/src 能力，原始 authority、URL 及路径均须验证，不得放宽全局 URI 策略或 CSP；回归 `npm run test:callout-images`。
- `src/file-utils.js`：UTF-8/BOM/换行、大小限制、哈希、目录边界、图片路径、原子写入与备份。
- `src/export-docx.js`：Markdown 到可编辑 Word。仅通过 `resolveImage` 能力取得图片，不自行读文件或联网。
- `src/welcome.md`：初始示例。
- `scripts/build.js`：从锁定 npm 依赖生成 `src/ui/vendor`。
- `test/*.test.js`：单元测试；`scripts/integration.js`：真实 Electron 集成测试；`scripts/smoke.js`：冒烟检查。
- `package.json`、`package-lock.json`：依赖、脚本和打包配置；`dist`、`test-output`、`data` 为构建/测试/运行数据。

## 安全边界

1. 渲染进程和文档内容不可信。保留沙箱、上下文隔离、禁用 Node、Web 安全和严格 CSP；禁止以放宽安全设置修复渲染问题。
2. 主进程 IPC 必须验证发送者、主 frame、来源和参数。不得暴露通用 IPC、Node、shell、命令执行或任意路径读写能力。文件目标由主进程对话框决定，不能直接信任渲染端路径。
3. 保持 `mddoc://app` 静态资源边界及 `mddoc://doc/<document-id>/` 图片能力边界。路径校验覆盖 URL 解码、Windows 分隔符/盘符、UNC、绝对路径、目录穿越、真实路径和符号链接逃逸。
4. 不新增遥测、CDN、远程字体、远程图片获取、云上传或云图床。开发安装依赖联网与运行时离线分开处理。外链须确认后交给系统浏览器。
5. 清理不可信 HTML，保持 Mermaid 严格模式。导出窗口同样隔离，禁止脚本和外部网络。保留文件、图片和 PNG 高度限制。
6. 私人文档、恢复草稿及用户路径不得作为仓库样例、远程日志或公开测试报告内容。

## 开发与验证

- 阅读实际源码和相关测试后做最小修改。保持 UTF-8，防止 PowerShell 默认编码损坏中文。
- 不直接编辑 `node_modules`、`src/ui/vendor`、`dist` 内生成或第三方文件；通过依赖、构建脚本或自有源码修复。保留第三方许可证。
- `scripts/lute-performance-patch.js` 是经 CPU 证据定位的固定哈希构建适配，消除重复兄弟遍历，保留无冒号守卫，并在已验证区间缓存普通含冒号文本的首次匹配位置。查询回退到区间外或跨过匹配位置必须重搜；进入可能改写底层切片的URL主体前必须失效，不能假定切片全局不变。www和scheme规则保持原语义；最多32字节的ASCII预检只在本次真实读到非法字节时提前否决，until/last只是扫描进度提示，空区间、过期提示不得替代原完整ASCII或Contains判断。URL主体入口须同时清提示，不合并www失效放宽或无界预检。URL密集失效、极长合法协议和晚非法字符仍可能平方增长；新增预检也可能带来小幅额外成本。不得绕过哈希保护；升级上游须重新审查并运行语义等价、确定性扫描计数、长段导出及真实编辑回归，不宣称所有长文路径均为线性。
- `scripts/vditor-loader-patch.js` 对固定哈希的 Vditor 构建去重正在加载的脚本，按 (ID, URL) 共享 Promise、成功后可用、失败可重试；不得只提前设置 ID，也不能合并上游共用 ID 的不同 URL。升级依赖须重新审查并运行并发/失败/混合资源回归。
- `scripts/vditor-code-boundary-patch.js` 只接受相同固定哈希的原始Vditor字节，内部组合loader补丁。限定Ctrl/Meta+End的代码预览光标修复不写文本；代码复制仅在IR预览中改用非布局文本。升级时须复核按键释放顺序、原选区、取消/重建、空行/超屏代码、原文与undo/redo、屏外重建后的复制内容，不能用视觉通过代替内容安全。
- 依赖变更同步锁文件，只用官方来源，不全局安装、不使用未知镜像、不禁用 TLS 校验。
- 保存相关变更必须验证：未改动保存、BOM、CRLF/LF、撤销、脏状态、最后输入刷新、取消关闭、外部修改冲突、备份、恢复。编辑器渲染后的 Markdown 不等于磁盘原始文本，不可据此误判修改。
- 输入法组合必须保持每次提交为原子历史、取消无历史、最终输入与紧随普通输入的边界，以及先前已提交文本的恢复快照；不要用capture微任务假定Vditor已处理compositionend。相关修改运行 npm run test:composition，仍须把CDP机制回归与真实系统候选、数字选词、Escape验证区分。未结束的富文本候选不能被强制blur或通过重写contenteditable清除。 系统可能在DOM指针事件前已发送compositionend；不得用拼音内容或时间阈值猜取消并回滚已提交文本，要单独记录真实时序和平台/自动化边界。
- 应用 Ctrl+O 与 Vditor ordered-list 默认快捷键冲突，工具栏只用官方 hotkey 空字符串定点关闭该重复绑定，保留按钮功能与原生菜单命令。相关修改运行 npm run test:open-shortcut，明确机制测试与实际系统输入的区别；不要用全局吞键或顺手重排其他未经复现的快捷键。
- 多标签/历史变更运行 npm run test:tabs-undo，覆盖跨模式撤销、原始文本、延迟 IPC、独立保存/关闭取消、多个草稿恢复及异常恢复文件保留；新增功能同时运行 npm run test:performance-budget；大纲相关变更另运行 npm run test:outline-navigation，文件拖入变更运行 npm run test:document-drop。
- 图片/导出变更验证：中文、空格和 `#` 文件名，相对路径、另存目录、越界和符号链接拒绝、缺失图片、公式、Mermaid、所有导出格式。Word 图表/公式目前保留源码，不得声称原生转换。
- 功能与安全变更至少执行 `npm run build`、`npm test`、`npm run test:integration`；脚本尚未登记时用 `node scripts/integration.js`。测试使用隔离的 `MDDOC_TEST_DATA`，不得覆盖真实数据；`MDDOC_TEST_HIDDEN=1` 隐藏测试窗口。
- 发布文档一致性用 `npm run test:release` 检查 README 首行、当前 ZIP 名和 CHANGELOG 版本标题；本地完整验证用 `npm run verify`（build、单元、集成、性能预算），它不能与 `pack`/`build-update` 并发，也不替代便携包和导出内容验收。
- `electronLanguages` 变更必须同步 `scripts/pack-stage-manifest.js` 的 locale 过滤和 `test/pack-stage-manifest.test.js`；裁剪后至少执行一次 stage-only 实包和候选集成，不能只跑合成 fixture。
- `pack-preservation` 必须把新构建中已不存在的旧 `locales/*.pak` 视为运行时载荷，而不是用户额外文件；locale 裁剪后的激活必须核对安装目录 locale 数量，不能只验证 ZIP。
- 交付前执行 `npm run pack`，检查 `dist\win-unpacked\MdDoc.exe` 便携启动和 ZIP 内容。实际检查代表性界面及 PDF、PNG、HTML、Word，文件存在或签名头正确不等于内容正确。
- 如实报告执行命令、结果及剩余限制。未执行/失败不能标为通过，不得删测试或放宽断言来隐藏回归。

## 升级记录维护

- 每个版本标题必须包含 YYYY-MM-DD 日期并注明含义（如“记录日期”）。没有可靠发布依据时，使用可核实的 Git 记录日期，在首个版本标题下说明来源与时区，避免形成额外分组；不把提交、验证或推送日期当作发布日期，历史汇总须说明日期适用范围。如果连记录日期也无法核实，明确标注“日期待考”，不得猜填日期。
- CHANGELOG.md 每个变更条目必须以“- 新增：”“- 修复：”或“- 优化：”开头，分别用于新能力、缺陷修复和已有体验或实现的改进。
- 使用清晰、简短的句子，每条尽量只写一个用户能理解的变化；无关变化拆分，不堆叠实现细节。
- 忠实保留版本层次与历史事实，不虚构版本、发布日期、已实现功能或性能效果。历史汇总须注明并非逐次发布记录，分类不代表首次发布版本。
- 未解决问题、适用边界和验证限制用独立简短说明保留，必要时指向 PERFORMANCE.md 或 VALIDATION.md；不得将限制或计划写成已实现变更，也不得把局部验证写成完整功能通过。

## 便携更新与显示回归

- dist 只保留最新版本，不使用版本化子目录。先在 test-output 下构建完成，再替换旧构建；保留现有 data 和恢复草稿，旧构建送入回收站，检测到运行中的 EXE 时停止替换。
- 显示相关修改执行 npm run test:layout，覆盖大窗口、笔记本和较窄窗口，检查正文宽度、字号控制和偏好持久化。

- Git 只同步源码与构建脚本，禁止提交 dist 生成文件。跨电脑先在 pull 前完整备份旧 dist，再运行 build-update.bat。Node 最低 22.12、npm 最低10；旧 portable-manifest/verify-portable 仅对应历史0.3.10，不用于新版构建验收。
