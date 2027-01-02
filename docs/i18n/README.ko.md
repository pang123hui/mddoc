# MdDoc 0.5.2

> [简体中文](../../README.md) | [English](README.en.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | **한국어**

**Windows x64용 조용한 오프라인 단일 파일 포터블 Markdown 및 엔지니어링 문서 스튜디오** (**Rust / Tauri 2 + CodeMirror 6** 기반, 단일 EXE `6.85 MiB` · ZIP `3.70 MiB` · 외부 DLL 없음).
단일 창 실시간 렌더링, Markdown 소스 모드, 무손실 원문 코드 편집 및 오프라인 다중 포맷 내보내기를 하나로 통합했으며, 모든 문서·이미지·WebView2 프로필은 원격 CDN이나 클라우드 없이 로컬에만 보관됩니다.

![MdDoc 라이트 테마: 실시간 렌더링, 개요 탐색, Callout 블록 및 콤팩트 테이블](../assets/screenshots/editor-light.png)

---

## 화면 및 주요 기능

### 1. 라이트 작업 공간: 실시간 렌더링 및 개요 탐색
- **한 화면에서 작성과 읽기**: 제목, 할 일 목록, 코드 블록, 인용문, 콘텐츠 비율 기반 콤팩트 표, `:::callout` 블록(더블 클릭으로 원본 구문 편집)을 지원합니다.
- **편안한 읽기 제어**: 왼쪽 사이드바의 실시간 문서 개요(키워드/수준 빠른 필터 및 `Ctrl+Shift+O` 제목 이동 지원) 및 기본 접힘 방식의 최근 파일 목록(클릭 시 펼침·마우스 이탈 시 자동 접힘, 드래그 너비 조절 최소 180 px·더블 클릭 초기화, 다중 모니터 창 위치 유지, 상단 헤더 접기 지원), 상단 **14–26 px 글꼴 크기 조절**과 **넓게 / 읽기 폭** 전환을 지원합니다.
- **줄 단위 변경 표시줄**: 왼쪽의 얇은 녹색 막대가 저장된 기준선을 표시하며, 수정·추가된 줄은 빨간색으로 표시됩니다.

### 2. 다크 테마, Mermaid 다이어그램 및 KaTeX 수식
![MdDoc 다크 테마: 로컬 Mermaid 순서도, KaTeX 수식, 코드 강조 및 변경 표시줄](../assets/screenshots/editor-dark.png)

- **100% 오프라인 렌더링 및 벡터 확대**: KaTeX(`.woff2` 글꼴 내장) 및 지연 로드되는 Mermaid 13 다이어그램(라이트/다크 테마 및 마우스 오버 시 **25%–300% 벡터 확대 뷰어** 지원)을 내장해 일반 문서 시작 시 불필요한 로드를 줄입니다.
- **테마 연동 초기 배경색**: 창 생성 단계에서 라이트/다크 배경색을 즉시 적용해 다크 테마 실행 시 흰 화면 깜빡임을 완화합니다.

### 3. 소스 보기 및 용량 보호 찾기 / 바꾸기
![MdDoc 소스 보기: 문서 찾기 강조 및 안전 바꾸기](../assets/screenshots/source-search.png)

- **즉시 모드 전환 (`Ctrl+/`)**: 리치/소스 모드 간 제한된 증분 실행 취소/다시 실행 기록을 공유하며, 수정 없이 저장 시 원본 `BOM` 및 `LF`/`CRLF` 줄 바꿈을 그대로 유지합니다.
- **대용량 문서 뷰포트 가상화**: CodeMirror 6 뷰포트 가상화로 1 MiB급 대용량 문서도 실시간 렌더링 모드로 바로 열어 밀리초 단위로 편집할 수 있으며, 하단 상태 표시줄의 줄/열 번호 및 `Ctrl+G` 줄 이동, 선택 텍스트 자동 입력·정규식 및 캡처 그룹 바꾸기·UTF-8 용량 예산 검사를 갖춘 찾기/바꾸기(`Ctrl+F` / `Ctrl+Alt+F`)를 제공합니다.

### 4. 무손실 원문 편집: `.txt` / `.c` / `.h` / `.json`
![MdDoc C 원문 모드: 편집기 내 뷰포트 구문 강조 및 읽기 전용 미리보기](../assets/screenshots/code-preview.png)

- **바이트 충실 원문 채널 및 뷰포트 구문 강조**: `.txt`, `.c`, `.h`, `.json` 파일을 유효한 UTF-8로 열며, `.c` / `.h` / `.json` 편집기 내 가시 영역에 경량 구문 강조를 적용합니다(혼합 줄 바꿈이나 단독 CR 파일은 읽기 전용으로 안전하게 열림).
- **구문 미리보기 및 JSON 오류 이동**: 읽기 전용 미리보기 대화상자와 함께 `.json`은 2초 제한 시간 백그라운드 Worker 구문 검사 및 원클릭 오류 위치 이동을 지원합니다.

---

## 핵심 기능 요약

| 구분 | 지원 기능 및 확인된 한계 |
| :--- | :--- |
| **작성 및 레이아웃** | CodeMirror 6 단일 창 실시간 렌더링 및 소스 전환, `[TOC]`, 내보내기와 공유되는 콘텐츠 기반 표 너비, `:::callout`(내장 다이어그램·수식), 1 MiB급 직접 실시간 렌더링 |
| **다중 탭 및 복구** | 단일 편집기 최대 20개 탭(문서당 12 MiB / 총 48 MiB 제한); 마우스 휠 클릭 탭 닫기·휠 가로 스크롤·「다른 탭 닫기」·탭 마우스 오른쪽 메뉴(닫기/경로 복사/탐색기에서 열기), 파일 끌어놓기, 중복 실행 시 기존 창 재사용, 비동기 초안 저장 및 종료 시 안전 플러시 |
| **로컬 이미지 및 감시** | 저장 후 이미지 붙여넣기/드롭 시 `<문서명>.assets` 폴더에 PNG 저장(장당 24 MiB 제한); 「문서 및 이미지 복사…」로 독립 포터블 사본 생성; 외부 변경 자동 새로고침 또는 유지/다시 불러오기/다른 이름으로 저장 선택 |
| **오프라인 내보내기** | **HTML**(제목 자동 설정 및 로컬 이미지·글꼴 포함), **PDF**(가로 방향·페이지 번호 옵션 지원), **PNG**(최대 높이 16,000 px), 편집 가능한 **Word(`.docx`)**(`:::callout` 블록·콘텐츠 비율 표 너비·할 일 체크박스·안전 외부 링크·동아시아 기본 글꼴 지원); *참고: Word에서는 수식과 Mermaid가 소스 텍스트로 유지됨* |
| **개인정보 및 보안** | 렌더러 샌드박스, 컨텍스트 격리, Node 비활성화; Mermaid strict 모드, 심볼릭 링크/경로 이탈 차단, 외부 링크는 확인 후 시스템 브라우저로 전달 |
| **경량화 및 엔지니어링** | `0.5.x`는 **Rust + Tauri 2 단일 파일 EXE(6.85 MiB, ZIP 3.70 MiB, 포터블 `data/webview2` 및 Edge WebView2 활용; 전체 WebView2 프로세스 트리 메모리는 멀티프로세스 구조상 Electron과 동급, [PERFORMANCE.md](../../PERFORMANCE.md) 참고)**로 동작 |

---

## 빠른 시작

### 포터블 버전 바로 실행 (Node.js 불필요)
1. [GitHub Releases](https://github.com/pang123hui/mddoc/releases/latest)에서 `MdDoc-0.5.2-Windows-x64.zip`을 다운로드한 뒤 쓰기 가능한 로컬 폴더에 해제하고 `MdDoc.exe`를 실행합니다(Windows Edge WebView2 Runtime 필요; WebView2 미설치 환경에서는 `npm run pack:electron`으로 호환 패키지 빌드 가능).
2. `MdDoc.exe`(또는 루트의 `启动 MdDoc.cmd`)를 더블 클릭해 실행합니다.
3. 설정, WebView2 프로필(`data/webview2`) 및 복구 초안은 같은 폴더의 `data/`(암호화되지 않음)에 저장되므로 업데이트 전 백업하세요. 코드 서명이 없으므로 SmartScreen 경고가 뜨면 출처를 확인하세요.

### 소스에서 직접 빌드 (Windows x64)
[Node.js 24 LTS x64](https://nodejs.org/)(최소 ≥ 22.12.0, npm ≥ 10), 공식 [Rust stable MSVC 툴체인](https://rustup.rs/) 및 Git 필요:

```powershell
git clone --depth 1 https://github.com/pang123hui/mddoc.git
cd mddoc
.\build-update.bat --no-pause
```

개별 명령: `npm ci --registry=https://registry.npmjs.org` → `npm run verify` → `npm run pack`.

---

## 주요 단축키

| 단축키 | 기능 | 단축키 | 기능 |
| :--- | :--- | :--- | :--- |
| `Ctrl + N` | 새 문서 | `Ctrl + F` | 소스에서 찾기 |
| `Ctrl + O` | 로컬 파일 열기 | `Ctrl + Alt + F` | 바꾸기(소스 모드) |
| `Ctrl + S` | 저장 | `Ctrl + Shift + P` | 명령 팔레트 |
| `Ctrl + Shift + S` | 다른 이름으로 저장 | `Ctrl + /` | 실시간 / 소스 전환 |
| `Ctrl + P` | PDF 내보내기 | `F8` / `F11` | 집중 모드 / 전체 화면 |
| `Ctrl + Tab` / `Shift+Tab` | 탭 전환 | `Ctrl + Alt + O` | 열린 탭 빠른 이동 |
| `Ctrl + W` | 현재 탭 닫기 | `Ctrl + 클릭` | 작업 공간 내 MD/HTML 또는 웹 링크 열기 |
| `Ctrl + Alt + B` | 사이드바 표시 / 숨기기 | `Ctrl + Alt + H` | 상단 헤더 접기 / 펼치기 |
| `Ctrl + Shift + O` | 제목으로 이동 | `Ctrl + G` | 지정 줄로 이동 (소스 / 원문) |

---

## 문서 및 라이선스

- 변경 이력: [CHANGELOG.md](../../CHANGELOG.md) | 인수인계: [HANDOFF.md](../../HANDOFF.md)
- 성능 기록: [PERFORMANCE.md](../../PERFORMANCE.md) | 검증 보고서: [VALIDATION.md](../../VALIDATION.md)
- 오리지널 코드 및 문서는 **MIT License**([LICENSE](../../LICENSE))를 따르며, 서드파티 고지는 [THIRD-PARTY-NOTICES.txt](../../THIRD-PARTY-NOTICES.txt)에서 확인할 수 있습니다.
