# MdDoc 0.4.0

> **简体中文** | [English](docs/i18n/README.en.md) | [繁體中文](docs/i18n/README.zh-TW.md) | [日本語](docs/i18n/README.ja.md) | [한국어](docs/i18n/README.ko.md)

**安静、离线、免安装的 Windows x64 便携式 Markdown 与工程文档工作台**（基于 Electron 45 与 CodeMirror 6）。
单栏即时渲染、Markdown 源码模式与多标签编排一体融合；所有内容留在本地，不依赖云端、图床或远程 CDN。

![MdDoc 浅色主界面：单栏即时渲染、左侧大纲、Callout 提示框与紧凑表格](docs/assets/screenshots/editor-light.png)

---

## 界面与功能导览

### 1. 浅色工作台：单栏即时渲染与大纲导航
- **写读同页**：支持标题、任务列表、代码块、引用、紧凑内容采样表格，以及 `:::callout` 提示框（双击展开原始语法，不修改原有内容结构）。
- **直观阅读控制**：左侧常驻实时标题大纲（紧凑顶距以最大化可视高度，支持关键词/层级快速过滤与 `Ctrl+Shift+O` 跳转到标题）与默认折叠的最近文件入口（点击展开、鼠标移开自动折叠，支持一键清空及失效记录自动清理），支持鼠标拖拽调整侧边栏宽度（最小 180 px，双击恢复默认）、侧边栏显隐状态持久化，并支持折叠顶部标题栏以扩大编辑视区；顶部工具栏支持 **14–26 px 字号调节**、**宽幅 / 舒适阅读宽度**切换，偏好与窗口布局自动保存。
- **逐行改动状态条**：编辑区左侧绿色细条表示与磁盘基准一致，修改或新增段落实时标红，撤销还原后恢复绿色。

### 2. 深色主题与工程图表 / 数学公式
![MdDoc 深色主题：本地 Mermaid 流程图、KaTeX 公式、代码高亮与改动标记](docs/assets/screenshots/editor-dark.png)

- **完全离线渲染**：内置 KaTeX 公式（`.woff2` 字体本地随包打包）与按需加载的 Mermaid 流程图，普通文档启动时不预加载图表引擎，打开更轻快。
- **启动即匹配底色**：支持浅色 / 深色主题一键切换，窗口创建阶段直接匹配主题底色，减少深色模式启动闪白。

### 3. 源码视图与容量安全的查找替换
![MdDoc 源码视图：文档查找高亮与安全替换](docs/assets/screenshots/source-search.png)

- **一键切换源码（`Ctrl+/`）**：跨模式共享有上限的文本增量撤销/重做历史，普通保存保留原始 `BOM` 与 `LF`/`CRLF` 换行。
- **大文档原生虚拟化**：基于 CodeMirror 6 视口虚拟化内核，1 MiB 级长文档可直接以即时渲染打开并保持毫秒级响应（不再强制退回源码模式）；底栏实时显示源码/原文光标行列号并支持 `Ctrl+G` 跳转行；查找替换（`Ctrl+F` / `Ctrl+Alt+F`）支持选中即搜、可选正则查找与捕获组替换，在修改正文前先校验编码、单文档及会话容量预算，超限安全取消并中文提示。

### 4. 原文安全编辑：`.txt` / `.c` / `.h` / `.json`
![MdDoc C 语言原文模式与只读语法着色预览](docs/assets/screenshots/code-preview.png)

- **无损原文通道**：原生打开 `.txt`、`.c`、`.h`、`.json`，严格以有效 UTF-8 解码并保留原有换行；混合换行或独立 CR 自动只读防损坏。
- **按需辅助预览与后台校验**：`.c` / `.h` / `.json` 提供可随时销毁的只读「语法着色预览」（仅文本节点着色，不执行代码）；`.json` 后台 Worker 提供 2 秒超时限的非阻断语法检查，报错时支持一键「定位错误」跳转到出错行列。

---

## 核心特性一览

| 维度 | 核心能力与真实边界 |
| :--- | :--- |
| **写作与排版** | 基于 CodeMirror 6 的单栏即时渲染与 Markdown 源码无缝切换、`[TOC]`、表格列宽按内容比例紧凑排布（与导出共用规则）、`:::callout` 提示框（含内嵌图表与公式），1 MiB 级长文档直接即时渲染 |
| **多标签与恢复** | 共享单编辑器内核最多 20 标签（单文件上限 12 MiB，打开总量上限 48 MiB）；支持中键关闭标签、滚轮横向滚动标签栏、“关闭其他标签”、标签右键菜单（关闭/复制路径/定位文件）、本地拖入打开、Windows 二次启动复用同目录窗口、异常退出恢复未保存草稿 |
| **本地图片与外部监控** | 先保存文档再粘贴或拖入图片（统一归档至 `文档名.assets` PNG，单图上限 24 MiB）；“复制文档和图片…”生成独立可迁移副本；外部改动自动刷新干净标签、脏标签提示保留/重载/另存 |
| **多格式离线导出** | 支持 **HTML**（自动设置标题并尽力内嵌本地图片与所需字体）、**PDF**（支持可选横向页面与页码）、**PNG**（高度上限 16,000 px）及可编辑 **Word (`.docx`)**（支持任务列表复选框与中文字体）；*注：Word 导出保留段落/表格/本地图片，公式与 Mermaid 保留源码* |
| **隐私与安全边界** | 禁止文档脚本执行，Mermaid 严格模式，启用渲染沙箱、上下文隔离并禁用 Node 集成；本地图片与工作区链接严格拦截越界与符号链接，外链弹窗确认后才交系统浏览器 |
| **本地性能与工程** | 便携包仅保留 `zh-CN` / `en-US` 语言资源；`0.4.0` 完成 CodeMirror 6 编辑器内核换代，彻底消除 GopherJS Lute 整篇 HTML 重解析与全量 DOM 爆炸，1 MiB 编辑响应提速 456×、前端离线载荷缩减 75.7%（实测数据见 [PERFORMANCE.md](PERFORMANCE.md)） |

> 定位说明：MdDoc 专注于 Windows x64 离线便携与工程文档可靠性，不承诺完整复刻 Typora 的全部外观或云端能力。

---

## 快速开始

### 方式一：直接运行便携版（无需 Node.js）
1. 下载或构建完整便携压缩包 `MdDoc-0.4.0-Windows-x64.zip` 并解压至有写入权限的本地目录。
2. 双击 `MdDoc.exe`（或仓库根目录 `启动 MdDoc.cmd`）即可使用。
3. **重要**：请保留完整解压目录，不要只复制单个 `MdDoc.exe`；用户偏好、会话与未保存草稿保存在同目录 `data` 中（未加密），升级或移动前请提前备份。程序目前未做代码签名，若出现 Windows SmartScreen 提示请核实来源后放行。

### 方式二：从源码拉取并本地编译
仓库仅托管源码、锁文件与构建脚本（不包含 `dist/` 二进制产物），支持 Windows x64 环境本地编译（需 [Node.js 24 LTS x64](https://nodejs.org/)，最低 Node.js ≥ 22.12.0、npm ≥ 10）：

```powershell
# 1. 拉取最新源码（只需最新状态可加 --depth 1）
git clone --depth 1 https://github.com/pang123hui/mddoc.git
cd mddoc

# 2. 关闭正在运行的 MdDoc 后，一键安装依赖、自检并生成 dist 便携包
.\build-update.bat --no-pause
```

也可按阶段手动执行开发与验收命令：

```powershell
npm ci --registry=https://registry.npmjs.org   # 按锁文件安装官方依赖
npm run verify                                 # 发布检查 + 构建 + 单元测试 + 集成与性能预算
npm run pack                                   # 安全打包至 dist\win-unpacked 与 MdDoc-0.4.0-Windows-x64.zip
```

> 跨机更新提醒：再次 `git pull --ff-only` 或执行 `build-update.bat` 前，请先关闭当前 MdDoc 并把既有 `dist\win-unpacked\data` 备份至仓库之外；打包工具会自动保留原有 `data` 并把旧版运行时送入回收站。切勿对工作区运行 `git clean -fdx`。

---

## 常用快捷键

| 快捷键 | 功能 | 快捷键 | 功能 |
| :--- | :--- | :--- | :--- |
| `Ctrl + N` | 新建文档 | `Ctrl + F` | 查找文档源码 |
| `Ctrl + O` | 打开本地文件 | `Ctrl + Alt + F` | 替换（源码模式） |
| `Ctrl + S` | 保存文档 | `Ctrl + Shift + P` | 打开命令面板 |
| `Ctrl + Shift + S` | 另存为 | `Ctrl + /` | 切换即时渲染 / 源码模式 |
| `Ctrl + P` | 导出 PDF | `F8` | 切换专注模式 |
| `Ctrl + Tab` / `Shift+Tab` | 切换前后标签 | `Ctrl + Alt + O` | 快速切换已打开文档 |
| `Ctrl + W` | 关闭当前标签 | `Ctrl + 单击`（链接） | 打开同工作区相对文档 / 报告 / 网页 |
| `Ctrl + Alt + B` | 显示 / 隐藏侧边栏 | `Ctrl + Alt + H` | 折叠 / 展开顶部标题栏 |
| `Ctrl + Shift + O` | 跳转到标题 | `Ctrl + G` | 跳转到指定行（源码 / 原文） |

---

## 相关文档与历史版本

- 完整版本变更记录：[CHANGELOG.md](CHANGELOG.md)（含 `0.3.15`–`0.4.0` 逐版详情）
- 跨电脑拉取与交付接续：[HANDOFF.md](HANDOFF.md)（早期记录归档于 [docs/archive/HANDOFF_HISTORY.md](docs/archive/HANDOFF_HISTORY.md)）
- 性能实测与方法边界：[PERFORMANCE.md](PERFORMANCE.md)（早期诊断归档于 [docs/archive/PERFORMANCE_HISTORY.md](docs/archive/PERFORMANCE_HISTORY.md)）
- 自动化验证与限制说明：[VALIDATION.md](VALIDATION.md)（早期验证归档于 [docs/archive/VALIDATION_HISTORY.md](docs/archive/VALIDATION_HISTORY.md)）

---

## 许可证

原创源码与文档基于 **MIT License** 开源（见 [LICENSE](LICENSE)）；随包分发的 Electron、CodeMirror 6、KaTeX、Mermaid、highlight.js、DOMPurify、htmlparser2、markdown-it、docx 等第三方组件分别遵循各自许可协议（见 [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt)）。
