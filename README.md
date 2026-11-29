# QianChuan Material Analytics

**Collect e-commerce creative data, extract video scripts, and turn material records into performance reports.**

A local-first TypeScript workflow for authorized 巨量千川 accounts. It combines browser-based material export, script extraction, configurable product recognition, resumable processing and Excel / HTML reporting.

[简体中文](README.zh-CN.md) · [![License: MPL-2.0](https://img.shields.io/badge/License-MPL--2.0-blue.svg)](LICENSE) · [v1.1.0 release](https://github.com/rizetngan/qianchuan-material-analytics/releases/tag/v1.1.0) · [Installation](docs/installation.md) · [Architecture](docs/architecture.md) · [Playwright workflow](docs/playwright-workflow.md)

![QianChuan Material Analytics architecture](docs/analytics-architecture.svg)

> Independent community project. Not affiliated with, endorsed by, or operated by 巨量千川, 巨量引擎 or ByteDance.


## Interactive demo

Synthetic material data with real browser-side filtering, weighted ROI and CSV export; no platform login or live collection.

[**Live Demo**](https://rizetngan.github.io/qianchuan-material-analytics/) · [Demo source](demo/index.html) · [Pages deployment status](https://github.com/rizetngan/qianchuan-material-analytics/actions/workflows/demo-pages.yml)

To try locally, download the repository and open `demo/index.html` in a modern browser. The demo is published through GitHub Pages using GitHub Actions.


## What it does

- **Collect material records** — use a persistent Playwright session to access authorized material-analysis pages and export source records.
- **Extract scripts and formulas** — open material details by ID and read available video scripts and content formulas from the page DOM.
- **Recognize products** — match script and material metadata against a configurable local product catalog, with explicit review states for uncertain matches.
- **Resume safely** — keep material-level JSONL checkpoints and SQLite task state for cache reuse, retry and interrupted runs.
- **Generate reports** — produce enriched workbooks, cross-account summaries, script-performance tables and an HTML performance report.
- **Optional local OCR** — use local video OCR only when platform-provided script data is unavailable and the video can be played.

## Processing workflow

1. Open the authorized account in the persistent browser profile.
2. Export the material list and create a queue keyed by material ID.
3. Visit material details and extract the available script, formula and evidence.
4. Match products using the local catalog and flag uncertain records for review.
5. Persist checkpoints and task state locally.
6. Generate Excel and HTML reports for analysis.

The browser workflow and action-to-source mapping are documented in [docs/playwright-workflow.md](docs/playwright-workflow.md).

## Quick start

### Requirements

- Windows 10/11 recommended.
- Node.js 20 or newer.
- Git.
- Chromium installed through Playwright.
- Python 3.9+ only when the optional local OCR fallback is enabled.

### Install

```powershell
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
```

For the full installation notes, see [docs/installation.md](docs/installation.md).

## Configure

Set the entry point and local data directory in `.env`:

```dotenv
QIANCHUAN_BASE_URL=https://your-authorized-engine-entry
QIANCHUAN_HEADLESS=false
QIANCHUAN_DATA_DIR=./data
```

Edit `config/account-urls.json` with accounts you are authorized to access. Each entry includes:

- `alias` — a local display name.
- `accountId` — the target account ID.
- `url` — the direct material-analysis URL; its `aavid` query value must match `accountId`.
- `collectFilters` — `推商品`, `推直播`, or both.

Edit `config/products.json` to define product names, series and aliases. Keep real account details and private catalogs local.

## Login and credentials

The default workflow reuses a persistent Playwright browser profile. Complete platform login, CAPTCHA or QR verification in the visible browser when prompted.

For optional Windows Credential Manager login:

1. Open **Credential Manager → Windows Credentials → Add a generic credential**.
2. Use the exact target key configured in `config/accounts.json`, such as `qianchuan/example/username`.
3. Store username and password as separate generic credentials.
4. Keep `acceptTerms: false` unless you have explicitly reviewed and approved the agreement flow.

Passwords are read at runtime and are not stored in project configuration.

## Run

Check the environment and configuration:

```powershell
npm run dev -- preflight
```

Inspect the page and confirm browser selectors:

```powershell
npm run discover -- --url $env:QIANCHUAN_BASE_URL --account discovery
```

Run analysis for a confirmed date range:

```powershell
npm run run-analysis -- --start YYYY-MM-DD --end YYYY-MM-DD
```

## Agent-assisted setup

Clone the repository, open the folder in an agent with local terminal and file access, and give it this task:

```text
Set up QianChuan Material Analytics in this local repository.

1. Read README.md, docs/installation.md, docs/architecture.md and docs/playwright-workflow.md before changing files.
2. Check Node.js 20+, Git and the current repository state. Preserve existing configuration and data.
3. Install dependencies with npm ci and install Playwright Chromium. Run npm run check and npm run dev -- preflight.
4. Create .env and local config files only when they do not already exist. Copy the example files; never overwrite existing account, URL or product configuration.
5. Ask me to provide the authorized account entry URL and account identifiers. Do not guess account IDs, bypass login, CAPTCHA or QR verification, or automate acceptance of platform terms.
6. Use the persistent browser profile and let me complete login in the visible browser. Do not store passwords in .env or JSON configuration.
7. Run discovery only after I confirm the target account and page. Do not start a full collection or OCR job without my explicit instruction.
8. Keep .env, real account configuration, data/, screenshots and OCR evidence out of Git. Report setup checks and any missing inputs.
```

## Output

Runtime data stays local under `data/`:

| Path | Contents |
|---|---|
| `data/raw/` | Original platform exports |
| `data/enhanced/` | Enriched workbooks with script and recognition fields |
| `data/state/` | SQLite task state and JSONL checkpoints |
| `data/evidence/` | Screenshots and OCR evidence for review |
| `data/outputs/summary/` | Cross-account Excel and HTML reports |

These paths are excluded from Git by default.

## Optional local video OCR

OCR is an optional fallback. The normal workflow reads platform DOM data first.

On Windows, install the CPU OCR runtime:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-ocr.ps1
```

The first OCR run may download model weights. GPU installation should follow the official PaddleOCR and PaddlePaddle compatibility guidance for the local machine.

## Development

```powershell
npm run build
npm test
npm run check
npm run workflow:generate
```

## Scope and limitations

- The current browser adapter targets 巨量千川's material-analysis workflow; it is not a universal multi-platform scraper.
- Platform UI changes may require selector updates. Re-run discovery and tests after significant changes.
- CAPTCHA, QR verification and account security checks remain user-controlled.
- OCR is an optional local fallback, not a replacement for platform-provided script data.
- Product recognition is configurable; no private merchant catalog is bundled.

## License

First-party source code is licensed under [MPL-2.0](LICENSE). Original documentation text and diagrams are licensed under [CC BY 4.0](CONTENT-LICENSE). Platform UI screenshots, logos and third-party materials are excluded. Runtime dependency licenses are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The v1.0.0 release and earlier tags retain their original MIT terms.

## Workflow updates

The CLI checks the latest stable release at startup; notices go to stderr so JSON output is unaffected. Manual check: `npm run update:check`. After explicit user approval and with no analysis running, run `npm run update -- vX.Y.Z` using the exact tag, ; the npm update command rebuilds automatically. If rebuild fails, retry `npm ci && npm run build`. Official Git clones use fast-forward only. Forks, local edits, divergent histories and protected paths are blocked rather than overwritten. Account configuration, browser profiles, SQLite databases, data and outputs are preserved.
