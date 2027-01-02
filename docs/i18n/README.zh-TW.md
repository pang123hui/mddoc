# MdDoc 0.5.2

> [简体中文](../../README.md) | [English](README.en.md) | **繁體中文** | [日本語](README.ja.md) | [한국어](README.ko.md)

**安靜、離線、免安裝的 Windows x64 單檔可攜式 Markdown 與工程文件工作台**（基於 **Rust / Tauri 2** 與 **CodeMirror 6**，單檔 EXE `6.85 MiB`、壓縮包僅 `3.70 MiB`、零外部 DLL）。
單欄即時渲染、Markdown 原始碼模式、原文無損編輯與離線多格式匯出一體整合；所有內容與 WebView2 資料均留在本地可攜目錄，不依賴雲端、圖床或遠端 CDN。

![MdDoc 淺色主介面：單欄即時渲染、左側大綱、Callout 提示框與緊湊表格](../assets/screenshots/editor-light.png)

---

## 介面與功能導覽

### 1. 淺色工作台：單欄即時渲染與大綱導覽
- **寫讀同頁**：支援標題、工作清單、程式碼區塊、引用、依內容採樣排版的緊湊表格，以及 `:::callout` 提示框（雙擊展開原始指令語法編輯）。
- **直覺閱讀控制**：左側常駐即時標題大綱（支援關鍵字／層級快速過濾與 `Ctrl+Shift+O` 跳轉至標題）與預設摺疊的最近開啟入口（點擊展開、滑鼠移開自動摺疊，支援一鍵清空及自動移除失效記錄），支援滑鼠拖曳調整側邊欄寬度（最小 180 px，雙擊還原預設）、記憶側邊欄顯示狀態與多螢幕視窗座標，並支援摺疊頂部標題列；頂部支援 **14–26 px 字級調整**與**寬幅 / 舒適閱讀寬度**切換。
- **逐行變更狀態條**：編輯區左側綠色細條表示與磁碟基準一致，修改或新增段落即時標紅，復原後回到綠色。

### 2. 深色主題與工程圖表 / 數學公式
![MdDoc 深色主題：本地 Mermaid 流程圖、KaTeX 公式、程式碼高亮與變更標記](../assets/screenshots/editor-dark.png)

- **完全離線渲染與向量放大**：內建 KaTeX（僅內嵌 `.woff2` 字型）與按需載入的 Mermaid 13 流程圖（支援淺色／深色雙主題與 **25%–300% 懸停向量放大檢視器**），一般文件啟動時不預先載入圖表引擎。
- **啟動即匹配底色**：支援淺色 / 深色主題一鍵切換，建立視窗時直接套用對應底色，降低深色模式啟動閃白。

### 3. 原始碼視圖與容量安全的尋找取代
![MdDoc 原始碼視圖：文件尋找醒目提示與安全取代](../assets/screenshots/source-search.png)

- **一鍵切換原始碼（`Ctrl+/`）**：跨模式共用有上限的增量復原／重做歷史，未變動存檔保留原始 `BOM` 與 `LF`/`CRLF` 換行格式。
- **大文件原生虛擬化**：基於 CodeMirror 6 視埠虛擬化核心，1 MiB 級長文件可直接以即時渲染開啟並維持毫秒級輸入回應；底欄即時顯示原始碼／原文游標行列號並支援 `Ctrl+G` 跳行；尋找與取代（`Ctrl+F` / `Ctrl+Alt+F`）支援選取帶入、正規表示式與擷取群組取代，並在寫入前檢查編碼與工作階段容量預算。

### 4. 原文無損編輯：`.txt` / `.c` / `.h` / `.json`
![MdDoc C 語言原文模式：編輯區視埠級離線語法著色與唯讀預覽](../assets/screenshots/code-preview.png)

- **原位元組通道與視埠即時著色**：原生開啟 `.txt`、`.c`、`.h`、`.json`，以有效 UTF-8 解碼並保留原有換行；`.c` / `.h` / `.json` 編輯區內建視埠級輕量語法著色，混合換行或獨立 CR 自動唯讀保護。
- **按需著色預覽與背景檢查**：`.c` / `.h` / `.json` 亦提供唯讀「語法著色預覽」；`.json` 背景 Worker 提供 2 秒逾時上限的非阻斷語法檢查與一鍵「定位錯誤」跳轉。

---

## 核心特性一覽

| 面向 | 核心能力與實測邊界 |
| :--- | :--- |
| **寫作與排版** | CodeMirror 6 單欄即時渲染與原始碼無縫切換、`[TOC]`、內容比例緊湊表格（與匯出共用規則）、`:::callout` 提示框（含內嵌圖表與公式），支援 1 MiB 級直接即時渲染 |
| **多分頁與復原** | 單編輯器核心最多 20 分頁（單檔上限 12 MiB，開啟總量上限 48 MiB）；支援中鍵關閉分頁、滾輪橫向捲動分頁列、「關閉其他分頁」、分頁右鍵選單（關閉／複製路徑／在檔案總管中顯示）、拖曳開啟、Windows 二次啟動複用視窗、非同步防抖草稿寫盤與關閉前兜底復原 |
| **本地圖片與監控** | 存檔後可貼上或拖入圖片（統一轉存 `檔名.assets` PNG，單圖上限 24 MiB）；「複製文件與圖片…」產生獨立可攜副本；外部修改自動重載或提示選擇 |
| **多格式離線匯出** | **HTML**（自動設定標題並盡力內嵌本地圖片與所需字型）、**PDF**（支援可選橫向頁面與頁碼）、**PNG**（高度上限 16,000 px）與可編輯 **Word (`.docx`)**（支援 `:::callout` 提示框、依內容比例欄寬、工作清單核取方塊、安全外部連結與中文字型）；*註：Word 匯出保留公式與 Mermaid 原文* |
| **隱私與安全** | 渲染端沙箱、環境隔離並停用 Node 整合；Mermaid 嚴格模式與 DOMPurify 清理；拒絕路徑越界與符號連結，外網連結須確認後才交系統瀏覽器 |
| **可攜效能** | `0.5.x` 桌面殼全面採用 **Rust + Tauri 2 單檔可攜 EXE（6.85 MiB、ZIP 3.70 MiB，零外部 DLL，可攜 `data/webview2` 複用系統 Edge WebView2；WebView2 完整行程樹私有記憶體與 Electron 同量級，詳見 [PERFORMANCE.md](../../PERFORMANCE.md)）** |

---

## 快速開始

### 直接執行可攜版（無需 Node.js）
1. 從 [GitHub Releases](https://github.com/pang123hui/mddoc/releases/latest) 下載並解壓 `MdDoc-0.5.2-Windows-x64.zip` 至具寫入權限的本地資料夾即可直接執行單檔 `MdDoc.exe`（需 Windows 系統內建 Edge WebView2 Runtime；無 WebView2 環境可用 `npm run pack:electron` 建置相容包）。
2. 雙擊 `MdDoc.exe`（或專案根目錄 `启动 MdDoc.cmd`）啟動。
3. 使用者設定、WebView2 資料（`data/webview2`）與未儲存草稿皆存於同層 `data/` 目錄（未加密），更新或搬移前請先備份；程式未經程式碼簽章，遇 SmartScreen 請核實來源。

### 從原始碼本地建置（Windows x64）
需 [Node.js 24 LTS x64](https://nodejs.org/)（最低 ≥ 22.12.0、npm ≥ 10）、官方 [Rust stable MSVC 工具鏈](https://rustup.rs/) 與 Git：

```powershell
git clone --depth 1 https://github.com/pang123hui/mddoc.git
cd mddoc
.\build-update.bat --no-pause
```

或分步執行：`npm ci --registry=https://registry.npmjs.org` → `npm run verify` → `npm run pack`。

---

## 常用快捷鍵

| 快捷鍵 | 功能 | 快捷鍵 | 功能 |
| :--- | :--- | :--- | :--- |
| `Ctrl + N` | 新增文件 | `Ctrl + F` | 尋找原文 |
| `Ctrl + O` | 開啟本地檔案 | `Ctrl + Alt + F` | 取代（原始碼模式） |
| `Ctrl + S` | 儲存 | `Ctrl + Shift + P` | 命令面板 |
| `Ctrl + Shift + S` | 另存新檔 | `Ctrl + /` | 切換即時渲染 / 原始碼 |
| `Ctrl + P` | 匯出 PDF | `F8` / `F11` | 專注模式 / 全螢幕 |
| `Ctrl + Tab` / `Shift+Tab` | 切換分頁 | `Ctrl + Alt + O` | 快速切換已開啟分頁 |
| `Ctrl + W` | 關閉目前分頁 | `Ctrl + 按一下` | 開啟工作區相對文件 / 報告 / 網頁 |
| `Ctrl + Alt + B` | 顯示 / 隱藏側邊欄 | `Ctrl + Alt + H` | 摺疊 / 展開頂部標題列 |
| `Ctrl + Shift + O` | 跳轉至標題 | `Ctrl + G` | 跳轉至指定行（原始碼 / 原文） |

---

## 文件與授權

- 版本紀錄：[CHANGELOG.md](../../CHANGELOG.md) ｜ 跨機交接：[HANDOFF.md](../../HANDOFF.md)
- 效能實測：[PERFORMANCE.md](../../PERFORMANCE.md) ｜ 驗證報告：[VALIDATION.md](../../VALIDATION.md)
- 原創程式與文件採用 **MIT License**（[LICENSE](../../LICENSE)），第三方元件授權見 [THIRD-PARTY-NOTICES.txt](../../THIRD-PARTY-NOTICES.txt)。
