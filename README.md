# QianChuan Material Analytics

**Automated e-commerce creative data collection, video script extraction, and performance analytics.**

QianChuan Material Analytics is a self-hosted TypeScript workflow for collecting creative performance data from 巨量千川, extracting video scripts, matching materials to a configurable product catalog, and generating Excel and HTML reports.

> This is an independent community project. It is not affiliated with, endorsed by, or operated by 巨量千川, 巨量引擎, or ByteDance.

[中文说明](#项目简介) · [Quick Start](#quick-start) · [Architecture](#architecture) · [Configuration](#configuration)

## 项目简介

这不是一个单纯的 Excel 汇总脚本，而是一套可以本地运行、支持多账户和断点恢复的电商素材数据工作流。

### 能力

- **自动采集**：通过 Playwright 操作巨量千川素材分析页面，导出原始素材数据。
- **脚本提取**：按素材 ID 进入内容详情，优先从 DOM 读取视频脚本与内容公式。
- **本地 OCR**：平台未生成脚本且视频可播放时，可选用本地 OCR 提取视频画面字幕。
- **商品识别**：通过独立 JSON 商品词库匹配商品名称与系列，支持脚本优先、素材名辅助和待复核状态。
- **断点续跑**：JSONL 保存素材级处理结果，SQLite 保存任务状态，支持缓存复用、失败重试和中断恢复。
- **报表生成**：输出原始表、增强表、跨账户汇总、脚本表现 Excel 和可视化 HTML 报告。

### 技术栈

TypeScript · Node.js · Playwright · SQLite · ExcelJS · PaddleOCR

## Architecture

~~~mermaid
flowchart TD
  A[Account URL Registry] --> B[Persistent Playwright Session]
  B --> C[Raw Material Export]
  C --> D[Material ID Queue]
  D --> E[Script and Formula Extraction]
  E --> F[JSONL Checkpoints]
  F --> G[Enhanced Workbook]
  G --> H[Configurable Product Catalog]
  H --> I[Cross-account Summary]
  I --> J[Excel Reports]
  I --> K[HTML Performance Report]
  L[SQLite Task State] <--> F
~~~

The browser workflow and action-to-source mapping are documented in [docs/playwright-workflow.md](docs/playwright-workflow.md).

## Quick Start

### Requirements

- Windows 10/11 recommended for the built-in Windows Credential Manager integration.
- Node.js 20 or newer.
- Git.
- Chromium installed through Playwright.
- Python 3.9+ only if local video OCR is enabled.

### Install

~~~powershell
git clone https://github.com/rizetngan/qianchuan-material-analytics.git
cd qianchuan-material-analytics

npm ci
npx playwright install chromium

Copy-Item .env.example .env
Copy-Item config/accounts.example.json config/accounts.json
Copy-Item config/account-urls.example.json config/account-urls.json
Copy-Item config/products.example.json config/products.json

npm run check
npm run dev -- preflight
~~~

### Configure

Edit .env and set the entry URL:

~~~dotenv
QIANCHUAN_BASE_URL=https://your-authorized-engine-entry
QIANCHUAN_HEADLESS=false
QIANCHUAN_DATA_DIR=./data
~~~

Edit config/account-urls.json with the accounts you are authorized to access. Each entry contains:

- alias: a local display name.
- accountId: the target account ID.
- url: the direct material-analysis URL. Its aavid query value must match accountId.
- collectFilters: 推商品, 推直播, or both.

Edit config/products.json to define your own product names, series, and aliases. The example catalog contains only generic demo products.

### Login and credentials

The default workflow reuses the persistent Playwright browser profile. Complete the platform login, CAPTCHA, or QR verification in the visible browser when prompted.

For optional Windows Credential Manager login:

1. Open **Credential Manager → Windows Credentials → Add a generic credential**.
2. Set the target name to the exact key in config/accounts.json, such as qianchuan/example/username.
3. Store the username and password as separate generic credentials.
4. Keep acceptTerms: false unless you have explicitly reviewed and approved the agreement flow.

Passwords are read at runtime and are not stored in the project configuration.

### Run

Check configuration:

~~~powershell
npm run dev -- preflight
~~~

Inspect the page and confirm the browser selectors:

~~~powershell
npm run discover -- --url $env:QIANCHUAN_BASE_URL --account discovery
~~~

Run the full workflow for a confirmed date range:

~~~powershell
npm run run-analysis -- --start 2026-11-01 --end 2026-11-07
~~~

## Output

All runtime data stays local under data/:

| Path | Contents |
|---|---|
| data/raw/ | Original platform exports |
| data/enhanced/ | Enriched workbooks with script and recognition fields |
| data/state/ | SQLite task state and JSONL checkpoints |
| data/evidence/ | Screenshots and OCR evidence for review |
| data/outputs/summary/ | Cross-account Excel and HTML reports |

These paths are excluded from Git by default.

## Optional local video OCR

OCR is optional. The normal workflow reads the platform DOM first.

On Windows, install the CPU OCR runtime:

~~~powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-ocr.ps1
~~~

The first OCR run may download model weights. You can override the Python executable with QIANCHUAN_OCR_PYTHON.

## Development

~~~powershell
npm run build
npm test
npm run check
npm run workflow:generate
~~~

## Scope and limitations

- The current browser adapter targets 巨量千川's material-analysis workflow; it is not a universal multi-platform scraper.
- Platform UI changes can require selector updates. Re-run discovery and tests after significant UI changes.
- CAPTCHA, QR verification, and account security checks remain user-controlled.
- OCR is an optional local fallback, not a replacement for platform-provided script data.
- Product recognition is intentionally configurable; no private merchant catalog is bundled.

## License

MIT. See [LICENSE](LICENSE).
