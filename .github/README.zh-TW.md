# Driftmap

[English](README.md) | 繁體中文

> 用架構圖 review 程式碼變更

隨著 agent 越來越普及，程式碼變更得又快又多，逐行讀程式碼已經很難看出「系統變成什麼樣子」。除了請 agent 幫忙讀專案，我們也需要跟上這種變化的工具：用高層次的圖去看專案架構和每一次變更，輕鬆看出 agent 有沒有走偏（drift）。Driftmap 就是為此而做的：它把專案畫成架構圖、類別圖、循序圖、ERD 和資料流圖，能比較兩個 commit、兩個分支，或尚未 commit 的修改，直接在圖上標出哪裡新增、修改或移除。

Driftmap 是
[GitHub Next 的 Projections](https://github.com/githubnext/projections)
的**非官方 fork**，跟 GitHub、GitHub
Next 沒有隸屬或背書關係。Projections 本身是研究原型，Driftmap 也一樣還在早期階段。

## 組成

Driftmap 結合了兩個開源專案：

| 專案                                                                    | 目前版本                        | 授權                       | 在 Driftmap 扮演的角色                                                  |
| ----------------------------------------------------------------------- | ------------------------------- | -------------------------- | ----------------------------------------------------------------------- |
| [Projections](https://github.com/githubnext/projections)（GitHub Next） | v0.3.6（`main` 分支，c8fc7a6d） | MIT                        | 整個工具的骨架：抽取程式碼的執行環境、比較兩個版本的引擎、viewer 與 CLI |
| [Archify](https://github.com/tt-a1i/archify)（tt-a1i）                  | 3.3.5（fb0725d）                | Apache-2.0（部分檔案 MIT） | 畫圖：類別圖、循序圖、架構圖、ERD、資料流圖的版面配置與繪製             |

Projections 負責「從程式碼抽出什麼、兩個版本差在哪」，Archify 負責「怎麼畫成一張看得懂的圖」。兩者原本互不相干，Driftmap 做的是把它們接起來：

- **抽出圖要用的資料**：新增 code-model
  extractor（C#、TypeScript、Java 與 Kotlin、Python、Go），把專案的型別、成員、呼叫與資料存取整理成一份程式模型，並定義這份模型的格式（`code-model/v0`），讓 Projections 能比較兩個版本的模型。
- **轉成 Archify 的輸入**：新增一個 Projections
  renderer，把程式模型和比較結果轉成 Archify 各種圖的輸入，標上新增、修改、移除，並在圖太擠時自動調整（例如縮短過長的標籤、展開欄位太多的資料表）。
- **最小幅度修改 Archify**：只改了 3 個檔案（匯出原本只給命令列用的繪圖函式、移除命令列入口），另外補上型別宣告檔，其餘維持原樣，改動逐一記錄在
  [VENDOR.md](../packages/renderers/archify/VENDOR.md)。
- **補齊 review 流程**：在 viewer 加上比較選單、圖表之間的導覽與返回，讓整個流程能在一個畫面裡完成。

## Driftmap 多了什麼

Projections 提供了抽取、比較、呈現的框架；Driftmap 在上面加了一組以「讀懂架構」為目標的 projection：

- **五種圖表**：同一份程式模型可以切換成架構圖、類別圖、循序圖、ERD 和資料流圖。點圖上的型別或成員可以看它的原始碼和前後差異，也能一路返回上一層。
- **程式模型抽取**：取得型別、成員、呼叫順序、讀寫關係、ORM 寫入、SQL 和對外的 HTTP 請求。C# 和 TypeScript 用編譯器本身的分析結果（Roslyn、TypeScript
  compiler）；Java、Kotlin、Python、Go 用 tree-sitter 直接讀原始碼，不需要安裝對應的工具鏈。多個專案和 DbContext 會串成同一份模型。
- **依框架找出進入點**：Web API 和它完整的路由（ASP.NET
  Core、Spring、FastAPI、Gin、chi、net/http）、背景工作，以及前端的入口（Angular 模板、React 的事件與 effect、Vue 的模板與
  `setup`），循序圖從請求或點擊的地方開始。
- **功能切片**：從一個進入點（API、背景工作）沿著呼叫和資料往下追，看到最後被寫入的資料表欄位。
- **比較選單**：在 viewer 裡直接挑要比較的兩個版本，可以選分支、從時間軸點兩個 commit，也看得到 tag。上面這些圖表排在前面，Projections 原始抽取結果放在「Advanced」。

目前支援：

| 語言         | 認得的框架與套件                                                    |
| ------------ | ------------------------------------------------------------------- |
| C#           | ASP.NET Core、Entity Framework Core、相依性注入                     |
| TypeScript   | Angular、React、Vue（`<script setup>`）、`fetch`、axios、HttpClient |
| Java、Kotlin | Spring（MVC、Data JPA、JDBC、RestTemplate、WebClient、Feign）       |
| Python       | FastAPI、SQLAlchemy、SQLModel、requests、httpx、Celery 工作         |
| Go           | net/http、chi、Gin、database/sql、sqlx、GORM                        |

App 和圖表可以切換繁體中文或英文（**語言**選單）。

## 桌面版

到 [Releases](https://github.com/AaronChuang/driftmap/releases)
下載安裝檔：macOS（Apple Silicon，M1 以後）用 `.dmg`，Windows x64 用
`.exe`。打開後選一個 repository，Driftmap 會自己找出裡面的專案並畫出來。

App 目前還沒有簽章：

- **macOS**：先打開一次，再到「系統設定 → 隱私權與安全性」按「強制打開」（或執行
  `xattr -dr com.apple.quarantine /Applications/Driftmap.app`）。
- **Windows**：SmartScreen 跳出警告時，按「其他資訊 → 仍要執行」。

各語言的專案需要：

- Java、Kotlin、Python、Go：什麼都不用裝。
- C#：.NET 8 SDK。
- TypeScript、Angular、React、Vue：Node.js，而且打開前要先在專案裡裝好套件（`npm install`
  或專案使用的套件管理工具）。TypeScript 需為 5 或 6 版。

## 從原始碼建置

需求：

- Node.js 26.12.1 以上
- Rust 1.97.1（repo 裡的 `rust-toolchain.toml` 會讓 rustup 自動安裝）
- .NET 8 SDK（分析 C# 專案時需要）

```bash
git clone https://github.com/AaronChuang/driftmap.git
cd driftmap
npm install
npm run build
# CLI 會在 packages/cli/dist/projections
cd /path/to/your-repo
/path/to/driftmap/packages/cli/dist/projections view
```

桌面版的建置方式見 [apps/desktop/README.md](../apps/desktop/README.md)。

## 文件

指令名稱仍沿用上游的 `projections`。根目錄的 [README](../README.md) 和
[docs](../docs/README.md)
描述的是上游 Projections 的設計與用法，Driftmap 新增的部分以這份文件為準。

## 同步上游

```bash
git fetch upstream --tags
git checkout main && git merge --ff-only upstream/main && git push origin main
git checkout driftmap && git rebase upstream/main
git push --force-with-lease origin driftmap
```

## 授權

Projections 採 MIT License，Copyright (c) GitHub, Inc.（見
[LICENSE](../LICENSE)）。

`packages/renderers/archify/vendor/archify` 是 vendor 進來的
[Archify](https://github.com/tt-a1i/archify) 3.3.5，採 Apache License
2.0（部分檔案為 MIT），Copyright (c) 2026 tt-a1i (Archify)、(c) 2025 Cocoon
AI。詳見該目錄的
[LICENSE](../packages/renderers/archify/vendor/archify/LICENSE)、[LICENSE-MIT](../packages/renderers/archify/vendor/archify/LICENSE-MIT)
和[NOTICE](../packages/renderers/archify/vendor/archify/NOTICE)，改動記錄在[VENDOR.md](../packages/renderers/archify/VENDOR.md)。
