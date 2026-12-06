# Markdown 文件拖入：已实施方案与剩余验收

记录日期：2026-11-09；原型0.5.0已实施。本文件下方保留原方案作为设计依据，任何历史“未实现”表述不代表当前状态。

已接入HostDocumentDrop.cs、DropTickets.cs、bridge.js；只接受顶层原生CoreWebView2File能力，JSON路径不授予权限。单次随机令牌限60秒，导航失效；当前输入先同步再开新标签，重复dirty仅激活，混合图片整批拒绝，多文件逐项错误不覆盖当前草稿。SaveAs拒绝另一标签占用的目标。

最终15项拖入回归通过（webview2-drop-1794232142174），TTL真实61005ms过期验证通过（webview2-drop-ttl-1794232196815）；纯令牌15项及真实原生选择器能力通过。核心9项/四导出见webview2-regression-1794232154411。报告均在test-output下。

仍未验收：子frame投递、重解析点恶意并发替换、Explorer跨窗口物理手势、拖入后原生关闭取消。CDP native-backed拖放与真实文件选择器不是Explorer物理手势。图片迁移属于独立后续任务，参阅IMAGE-MIGRATION-PLAN.md。

## 历史设计依据

# Markdown拖入新标签：尚未实现的独立迁移项

此项与图片拖拽分开。0.4.0没有Markdown文件拖入能力；最近文件/图片相关测试不能替代验收。目标：已有未保存文档时拖入第二个MD，新建标签并保留最后输入、原文本和undo/redo；多文件与重复已开文件不得覆盖dirty内容。

## 已确认API与未确认边界

锁定WebView2 SDK1.0.4314.35的本地Core XML提供WebMessageReceivedEventArgs.AdditionalObjects及CoreWebView2File.Path。CoreWebView2.WebMessageReceived为top-level事件，frame有独立事件；仅订阅主Core并校验当前来源。JS可用chrome.webview.postMessageWithAdditionalObjects(message, files)。

官方Path文档仅承诺绝对路径，没有明确说明synthetic File映射后的Path。W3C File构造器只有字节/名称/选项，不能把名称当原生路径；仍必须在当前Runtime隔离验证，不能以推测替代实际安全测试。

- https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/javascript/webview#postmessagewithadditionalobjectsmessage-additionalobjects
- https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2file.path?view=webview2-dotnet-1.0.3537.50
- https://w3c.github.io/FileAPI/#file-constructor

## 建议实现顺序

1. 在Debug隔离测试中证明真实原生File可获得路径，而new File伪造名称/path属性/getter、普通对象/Blob/Proxy、合成DragEvent无法授权读取另一测试文件。绝不用用户真实文件做攻击样例。
2. bridge只接真实drop事件，识别md/markdown/mdown；有MD阻止后续图片插入，纯图片走独立未完成能力。event.isTrusted不是宿主安全边界，renderer可以直接调用chrome.webview。
3. 宿主只接CoreWebView2File能力，JSON不得含可消费任意路径。COM回调返回前复制原生Path，不把event args留到BeginInvoke后。
4. 登记有界随机单次token，60秒TTL、最多20批，每批最多20文件，绑定页面导航代次，导航/关闭清空。登记时不改当前文档。
5. 复用现有renderer onDocumentDrop -> run锁 -> flush -> rememberSession -> openDropped(token) -> loadDocument契约。消费先使token失效，再逐个校验/打开；全失败保留active，部分失败不阻止后续合法文件。
6. 消费时重新验证Fixed本地盘、完整绝对路径、扩展名、NUL/长度、非目录及祖先reparse点。重用OpenPath新标签/已开去重/12MiB单文档/24MiB会话/20标签边界；已开dirty文档只激活，不能重读覆盖。成功才记最近文件。
7. NoLinks后ReadAllBytes仍有同用户并发替换TOCTOU，不能宣称抵抗恶意本地并发替换；如需该保证应使用文件句柄路径验证另行设计。Runtime缺能力时安全拒绝并保留原生Open入口。

## 必须验收

- 真正Explorer拖入，原生Path可信且新标签打开。
- 当前文档最后一字尚未debounce时拖入，切回文本及undo/redo完整，磁盘不被暗写。
- 多文件、非法/失效夹杂、目录、重复已开dirty文档、超过限额、忙时drop、延迟change IPC。
- token伪造/过期/重放/页面代次变化、子frame、非File与空Path、伪造JSON路径全部拒绝。
- 纯图片与MD混合drop明确独立，不把图片插进错误文档。
- 保存/关闭取消、跨标签标记、恢复快照不退化。

研究阶段未启动GUI验证上述File能力，未改正式src/preload或桥接，不得把此计划当已完成功能。
