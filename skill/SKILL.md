---
name: qianchuan-material-analytics
description: Use when a user requests QianChuan creative data collection, video script extraction, multi-account exports, date-range analysis, or performance reports
---

# QianChuan Material Analytics

This skill coordinates the local Playwright workflow. The platform UI is the source of truth; screenshots are retained for review and are not used as routine field extraction.

## Inputs and confirmation

Before starting a run, confirm:

- The exact reporting date range in China Standard Time.
- The account scope and collection filter for each account.
- Whether to reuse cached exports and script results or force a refresh.

账户、筛选类型、日期范围必须在批量任务开始前明确。

## Data reuse contract

- Reuse an export only when account, filter, date range, and file hash match.
- Reuse script results by account and material ID, independently of the reporting date.
- Prioritize never-attempted material IDs before retrying historical failures.
- Keep original exports immutable; write enhanced workbooks separately.

## Human intervention

- 登录优先复用持久化 Cookie；必要时使用 Windows Credential Manager；遇到验证码、扫码或安全验证时停下来让用户处理。
- When configured, credentials may be read from Windows Credential Manager. The account's acceptTerms setting must remain false unless the user has explicitly approved the agreement flow.
- 密码、Cookie、Token 不得写入源码、日志、截图、SQLite、JSONL 或导出工作簿。
- 用户可以选择跳过脚本采集，同时保留原始素材数据；必须记录跳过状态。

## Web interaction contract

- Classify the current URL before acting. 巨量引擎登录页是登录入口，巨量引擎工作台是账户入口，巨量千川素材分析页是目标页面。
- When starting from the 巨量引擎 workspace, navigate through the approved account entry and verify the 巨量千川素材分析页直达 URL.
- 每个后续账户都必须在新建标签页中使用其配置的直达 URL；直接进入对应账户页面，不使用页面内账户切换。
- Verify that aavid equals the configured目标账户 ID before exporting or collecting.
- Set and verify the date range and filter after each account change. Wait for the result table to settle before export or collection.
- 纯视频脚本优先从内容详情 DOM 读取；素材名称仅作辅助证据；需要回退时明确标注 DOM回退。
- Do not click the platform's copy-script or copy-formula controls as part of routine extraction.
- When the stable message AI暂未识别出内容公式与脚本 remains visible for 5 秒 and the script DOM is empty, 视频 OCR may be used only if a playable video exists. Confirm that currentTime advances before capturing frames; persist the result with source video_ocr.
- 无可播放视频或 OCR 未识别到有效文字时，记录平台无数据；技术失败应记录 failed/retry。
- Close the detail panel using its左上角蓝色 × control and verify that it has closed before opening the next material.
- Product recognition uses the user-configured product catalog. Prefer the pure video script; use the material title only as supporting evidence. Conflicts and uncertain matches must remain reviewable.

## Resume and partial-run contract

- Append one JSONL result after each material; never overwrite confirmed history.
- Resume by account, filter, date range, and raw-export hash.
- 当前取帧/可读性版本之前的 `video_ocr` 结果，以及旧 `failureType=ai_script_formula_not_identified` 结果，应定向重试一次。
- A stopped run is paused, not failed or complete.
- Do not create a final cross-account workbook while unresolved collection failures remain.

## Full-run contract

- Start the full workflow with npm run run-analysis -- --start YYYY-MM-DD --end YYYY-MM-DD.
- Once the user confirms scope, perform 直接全量采集 through the controller. Do not substitute a small sample run for the requested batch.
- Keep the browser session persistent and process accounts serially. Pause only for a real login, verification, or recovery gate.

## Completion gates

- Preserve every raw workbook and write enhanced workbooks separately.
- Every raw material row must have a corresponding script status: success, platform no data, user skipped, or unresolved failure.
- Include source account and material ID in cross-account reports.
- Generate final Excel and HTML reports only when all configured account/filter units have completed.
- Keep passwords and session secrets out of logs, screenshots, SQLite, JSONL, and exported workbooks.

## Release checks

At the start of a new work session run `npm run update:check` once. If an update is available, show the current and new versions and ask for explicit user approval. Apply only before a new workflow, when no collection/analysis is running, with `npm run update -- vX.Y.Z` using the exact approved tag. The npm update command installs dependencies and rebuilds automatically; if it reports updated_rebuild_required, retry npm ci and npm run build before restarting the CLI/agent. Never reset, force checkout, overwrite local configuration or move collected data. If blocked, continue on the existing version or review in a separate checkout.
